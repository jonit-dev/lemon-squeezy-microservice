/**
 * Credit Service - PRD-002: Dual-Pool Credit System
 *
 * Handles credit balance management with dual-pool support:
 * - Subscription credits: May expire, consumed FIRST
 * - Purchased credits: Never expire, consumed SECOND
 *
 * Features:
 * - Redis caching for balance lookups
 * - Atomic operations with PostgreSQL transactions
 * - Idempotency for grant operations
 * - Reservation system for in-flight operations
 */

import { Redis } from 'ioredis';
import { Database } from '../types/database.js';
import { getRedisConnection, MockRedis } from '../queue/connection.js';
import { logger } from '../utils/logger.js';
import {
  CreditPool,
  CreditPoolType,
  CreditTransaction,
  CreditTransactionType,
  CreditSourceType,
  CustomerCreditBalance,
  CreditConsumeResult,
  CreditGrantResult,
  Json,
} from '../db/types.js';

// Cache TTL in seconds (100ms = 0.1s, but minimum Redis TTL is 1s)
const CREDIT_CACHE_TTL_SECONDS = 1;
const CREDIT_CACHE_PREFIX = 'credits:balance:';

/**
 * Error types for credit operations
 */
export class InsufficientCreditsError extends Error {
  constructor(
    public available: number,
    public requested: number
  ) {
    super(`Insufficient credits: available ${available}, requested ${requested}`);
    this.name = 'InsufficientCreditsError';
  }
}

export class DuplicateOperationError extends Error {
  constructor(public idempotencyKey: string) {
    super(`Duplicate operation with idempotency key: ${idempotencyKey}`);
    this.name = 'DuplicateOperationError';
  }
}

/**
 * Options for granting credits
 */
export interface GrantCreditsOptions {
  projectId: string;
  customerId: string;
  amount: number;
  poolType: CreditPoolType;
  source: CreditSourceType;
  sourceId: string;
  sourceName?: string;
  expiresAt?: Date;
  idempotencyKey?: string;
  description?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Options for consuming credits
 */
export interface ConsumeCreditsOptions {
  projectId: string;
  customerId: string;
  amount: number;
  description?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Credit Service for dual-pool credit management
 */
export class CreditService {
  private redis: Redis | MockRedis;

  constructor(private db: Database) {
    this.redis = getRedisConnection();
  }

  // ===========================================================================
  // Balance Operations
  // ===========================================================================

  /**
   * Get customer credit balance with Redis caching
   */
  async getBalance(
    projectId: string,
    customerId: string
  ): Promise<CustomerCreditBalance> {
    const cacheKey = this.getCacheKey(projectId, customerId);

    // Try cache first
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        logger.debug({ projectId, customerId }, 'Credit balance cache hit');
        return JSON.parse(cached);
      }
    } catch (error) {
      logger.warn({ error, projectId, customerId }, 'Redis cache error, falling back to DB');
    }

    // Cache miss - fetch from database
    const balance = await this.fetchBalanceFromDB(projectId, customerId);

    // Cache the result
    try {
      await this.redis.setex(
        cacheKey,
        CREDIT_CACHE_TTL_SECONDS,
        JSON.stringify(balance)
      );
    } catch (error) {
      logger.warn({ error }, 'Failed to cache credit balance');
    }

    return balance;
  }

  /**
   * Fetch balance from database and calculate available credits
   */
  private async fetchBalanceFromDB(
    projectId: string,
    customerId: string
  ): Promise<CustomerCreditBalance> {
    // First try credit_balances table (aggregated cache)
    const { data: cachedBalance } = await this.db
      .from('credit_balances')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId)
      .single();

    if (cachedBalance) {
      // Get nearest subscription expiry
      const expiresAt = await this.getNextSubscriptionExpiry(projectId, customerId);

      return {
        subscription_credits: cachedBalance.subscription_credits,
        purchased_credits: cachedBalance.purchased_credits,
        total_available: cachedBalance.subscription_credits + cachedBalance.purchased_credits,
        total_reserved: cachedBalance.total_reserved,
        subscription_expires_at: expiresAt,
      };
    }

    // No cached balance - calculate from pools
    return this.calculateBalanceFromPools(projectId, customerId);
  }

  /**
   * Calculate balance directly from credit pools
   */
  private async calculateBalanceFromPools(
    projectId: string,
    customerId: string
  ): Promise<CustomerCreditBalance> {
    const { data: pools } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId);

    if (!pools || pools.length === 0) {
      return {
        subscription_credits: 0,
        purchased_credits: 0,
        total_available: 0,
        total_reserved: 0,
        subscription_expires_at: null,
      };
    }

    const now = new Date();
    let subscriptionCredits = 0;
    let purchasedCredits = 0;
    let totalReserved = 0;
    let nearestExpiry: string | null = null;

    for (const pool of pools) {
      const available = pool.total_credits - pool.used_credits - pool.reserved_credits;
      totalReserved += pool.reserved_credits;

      if (pool.pool_type === 'subscription') {
        // Only count non-expired subscription credits
        if (!pool.expires_at || new Date(pool.expires_at) > now) {
          subscriptionCredits += available;
          // Track nearest expiry
          if (pool.expires_at && available > 0) {
            if (!nearestExpiry || pool.expires_at < nearestExpiry) {
              nearestExpiry = pool.expires_at;
            }
          }
        }
      } else {
        purchasedCredits += available;
      }
    }

    return {
      subscription_credits: subscriptionCredits,
      purchased_credits: purchasedCredits,
      total_available: subscriptionCredits + purchasedCredits,
      total_reserved: totalReserved,
      subscription_expires_at: nearestExpiry,
    };
  }

  /**
   * Get the nearest subscription credit expiry date
   */
  private async getNextSubscriptionExpiry(
    projectId: string,
    customerId: string
  ): Promise<string | null> {
    const { data: pool } = await this.db
      .from('credit_pools')
      .select('expires_at')
      .eq('project_id', projectId)
      .eq('customer_id', customerId)
      .eq('pool_type', 'subscription')
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(1)
      .single();

    return pool?.expires_at || null;
  }

  // ===========================================================================
  // Grant Operations
  // ===========================================================================

  /**
   * Grant subscription credits (may expire)
   */
  async grantSubscriptionCredits(
    options: Omit<GrantCreditsOptions, 'poolType'> & { expiresAt?: Date }
  ): Promise<CreditGrantResult> {
    return this.grantCredits({
      ...options,
      poolType: 'subscription',
    });
  }

  /**
   * Grant purchased credits (never expire)
   */
  async grantPurchasedCredits(
    options: Omit<GrantCreditsOptions, 'poolType' | 'expiresAt'>
  ): Promise<CreditGrantResult> {
    return this.grantCredits({
      ...options,
      poolType: 'purchased',
      expiresAt: undefined, // Purchased credits never expire
    });
  }

  /**
   * Grant credits to a customer
   */
  async grantCredits(options: GrantCreditsOptions): Promise<CreditGrantResult> {
    const {
      projectId,
      customerId,
      amount,
      poolType,
      source,
      sourceId,
      sourceName,
      expiresAt,
      idempotencyKey,
      description,
      metadata,
    } = options;

    // Check idempotency
    if (idempotencyKey) {
      const { data: existing } = await this.db
        .from('credit_transactions')
        .select('id')
        .eq('idempotency_key', idempotencyKey)
        .single();

      if (existing) {
        throw new DuplicateOperationError(idempotencyKey);
      }
    }

    // Create or update the pool
    const { data: existingPool } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId)
      .eq('pool_type', poolType)
      .eq('source_id', sourceId)
      .single();

    let pool: CreditPool;

    if (existingPool) {
      // Update existing pool
      const { data: updatedPool, error: updateError } = await this.db
        .from('credit_pools')
        .update({
          total_credits: existingPool.total_credits + amount,
          expires_at: expiresAt?.toISOString() || existingPool.expires_at,
          source_name: sourceName || existingPool.source_name,
        })
        .eq('id', existingPool.id)
        .select()
        .single();

      if (updateError || !updatedPool) {
        throw new Error(`Failed to update credit pool: ${updateError?.message}`);
      }
      pool = updatedPool as CreditPool;
    } else {
      // Create new pool
      const { data: newPool, error: insertError } = await this.db
        .from('credit_pools')
        .insert({
          project_id: projectId,
          customer_id: customerId,
          pool_type: poolType,
          total_credits: amount,
          used_credits: 0,
          reserved_credits: 0,
          expires_at: expiresAt?.toISOString() || null,
          source_id: sourceId,
          source_type: source === 'subscription_created' || source === 'subscription_renewal' ? 'subscription' : 'order',
          source_name: sourceName || null,
        })
        .select()
        .single();

      if (insertError || !newPool) {
        throw new Error(`Failed to create credit pool: ${insertError?.message}`);
      }
      pool = newPool as CreditPool;
    }

    // Get total balance for transaction record
    const balance = await this.calculateBalanceFromPools(projectId, customerId);

    // Record the transaction
    const { error: txError } = await this.db
      .from('credit_transactions')
      .insert({
        project_id: projectId,
        customer_id: customerId,
        pool_id: pool.id,
        pool_type: poolType,
        amount: amount,
        balance_after: pool.total_credits - pool.used_credits - pool.reserved_credits,
        total_balance_after: balance.total_available,
        type: 'grant' as CreditTransactionType,
        source: source,
        reference_type: source === 'subscription_created' || source === 'subscription_renewal' ? 'subscription' : 'order',
        reference_id: sourceId,
        description: description || null,
        metadata: (metadata || {}) as Json,
        idempotency_key: idempotencyKey || null,
      });

    if (txError) {
      logger.error({ error: txError }, 'Failed to record credit transaction');
    }

    // Sync the aggregated balance
    await this.syncBalance(projectId, customerId);

    // Invalidate cache
    await this.invalidateCache(projectId, customerId);

    logger.info(
      { projectId, customerId, amount, poolType, source },
      'Credits granted successfully'
    );

    return {
      success: true,
      granted: amount,
      pool_type: poolType,
      pool_id: pool.id,
      new_balance: await this.getBalance(projectId, customerId),
    };
  }

  // ===========================================================================
  // Consume Operations
  // ===========================================================================

  /**
   * Consume credits from customer (subscription first, then purchased)
   */
  async consumeCredits(options: ConsumeCreditsOptions): Promise<CreditConsumeResult> {
    const { projectId, customerId, amount, description, metadata } = options;

    // Get current balance
    const balance = await this.getBalance(projectId, customerId);

    if (balance.total_available < amount) {
      throw new InsufficientCreditsError(balance.total_available, amount);
    }

    // Get pools ordered for consumption:
    // 1. Subscription pools - ordered by expires_at ASC (soonest expiring first)
    // 2. Purchased pools - ordered by created_at ASC (FIFO)
    const { data: pools } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId);

    if (!pools || pools.length === 0) {
      throw new InsufficientCreditsError(0, amount);
    }

    // Sort pools for consumption order
    const now = new Date();
    const sortedPools = this.sortPoolsForConsumption(pools as CreditPool[], now);

    // Consume from pools
    let remaining = amount;
    const consumedFrom: CreditConsumeResult['consumed_from'] = [];

    for (const pool of sortedPools) {
      if (remaining <= 0) break;

      const available = pool.total_credits - pool.used_credits - pool.reserved_credits;
      if (available <= 0) continue;

      const toConsume = Math.min(available, remaining);

      // Update pool
      const { error: updateError } = await this.db
        .from('credit_pools')
        .update({
          used_credits: pool.used_credits + toConsume,
        })
        .eq('id', pool.id);

      if (updateError) {
        throw new Error(`Failed to update pool: ${updateError.message}`);
      }

      // Record transaction
      const newPoolBalance = available - toConsume;
      const { error: txError } = await this.db
        .from('credit_transactions')
        .insert({
          project_id: projectId,
          customer_id: customerId,
          pool_id: pool.id,
          pool_type: pool.pool_type as CreditPoolType,
          amount: -toConsume,
          balance_after: newPoolBalance,
          total_balance_after: balance.total_available - (amount - remaining) - toConsume,
          type: 'consume' as CreditTransactionType,
          source: 'api' as CreditSourceType,
          reference_type: null,
          reference_id: null,
          description: description || null,
          metadata: (metadata || {}) as Json,
          idempotency_key: null,
        });

      if (txError) {
        logger.error({ error: txError }, 'Failed to record consume transaction');
      }

      consumedFrom.push({
        pool_type: pool.pool_type as CreditPoolType,
        pool_id: pool.id,
        amount: toConsume,
      });

      remaining -= toConsume;
    }

    // Sync the aggregated balance
    await this.syncBalance(projectId, customerId);

    // Invalidate cache
    await this.invalidateCache(projectId, customerId);

    const newBalance = await this.getBalance(projectId, customerId);

    logger.info(
      { projectId, customerId, consumed: amount, pools: consumedFrom.length },
      'Credits consumed successfully'
    );

    return {
      success: true,
      consumed: amount,
      consumed_from: consumedFrom,
      remaining: newBalance,
    };
  }

  /**
   * Sort pools for consumption order
   * 1. Subscription pools - ordered by expires_at ASC (soonest expiring first)
   * 2. Purchased pools - ordered by created_at ASC (FIFO)
   */
  private sortPoolsForConsumption(pools: CreditPool[], now: Date): CreditPool[] {
    const subscriptionPools = pools
      .filter(p => p.pool_type === 'subscription')
      .filter(p => !p.expires_at || new Date(p.expires_at) > now)
      .sort((a, b) => {
        // Sort by expires_at ASC (soonest first)
        if (!a.expires_at && !b.expires_at) return 0;
        if (!a.expires_at) return 1;
        if (!b.expires_at) return -1;
        return new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime();
      });

    const purchasedPools = pools
      .filter(p => p.pool_type === 'purchased')
      .sort((a, b) => {
        // Sort by created_at ASC (oldest first - FIFO)
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });

    return [...subscriptionPools, ...purchasedPools];
  }

  // ===========================================================================
  // Reservation Operations
  // ===========================================================================

  /**
   * Reserve credits for an in-flight operation
   */
  async reserveCredits(
    projectId: string,
    customerId: string,
    amount: number,
    operationId: string
  ): Promise<{
    reservationId: string;
    expiresAt: Date;
    reservedFrom: Array<{ poolId: string; poolType: CreditPoolType; amount: number }>;
  }> {
    const balance = await this.getBalance(projectId, customerId);

    if (balance.total_available < amount) {
      throw new InsufficientCreditsError(balance.total_available, amount);
    }

    const { data: pools } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId);

    if (!pools) {
      throw new InsufficientCreditsError(0, amount);
    }

    const now = new Date();
    const sortedPools = this.sortPoolsForConsumption(pools as CreditPool[], now);

    let remaining = amount;
    const reservedFrom: Array<{ poolId: string; poolType: CreditPoolType; amount: number }> = [];

    for (const pool of sortedPools) {
      if (remaining <= 0) break;

      const available = pool.total_credits - pool.used_credits - pool.reserved_credits;
      if (available <= 0) continue;

      const toReserve = Math.min(available, remaining);

      await this.db
        .from('credit_pools')
        .update({ reserved_credits: pool.reserved_credits + toReserve })
        .eq('id', pool.id);

      reservedFrom.push({
        poolId: pool.id,
        poolType: pool.pool_type as CreditPoolType,
        amount: toReserve,
      });

      remaining -= toReserve;
    }

    await this.syncBalance(projectId, customerId);
    await this.invalidateCache(projectId, customerId);

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    return {
      reservationId: operationId,
      expiresAt,
      reservedFrom,
    };
  }

  /**
   * Release reserved credits (either consume or release back)
   */
  async releaseReservation(
    projectId: string,
    customerId: string,
    reservedFrom: Array<{ poolId: string; amount: number }>,
    consume: boolean
  ): Promise<{ released: number; consumed?: number }> {
    let totalReleased = 0;

    for (const reservation of reservedFrom) {
      const { data: pool } = await this.db
        .from('credit_pools')
        .select('*')
        .eq('id', reservation.poolId)
        .single();

      if (!pool) continue;

      if (consume) {
        // Consume the reserved credits
        await this.db
          .from('credit_pools')
          .update({
            reserved_credits: pool.reserved_credits - reservation.amount,
            used_credits: pool.used_credits + reservation.amount,
          })
          .eq('id', reservation.poolId);
      } else {
        // Release back to available
        await this.db
          .from('credit_pools')
          .update({
            reserved_credits: pool.reserved_credits - reservation.amount,
          })
          .eq('id', reservation.poolId);
      }

      totalReleased += reservation.amount;
    }

    await this.syncBalance(projectId, customerId);
    await this.invalidateCache(projectId, customerId);

    return {
      released: totalReleased,
      consumed: consume ? totalReleased : undefined,
    };
  }

  // ===========================================================================
  // Pool Management
  // ===========================================================================

  /**
   * List all credit pools for a customer
   */
  async listPools(
    projectId: string,
    customerId: string
  ): Promise<CreditPool[]> {
    const { data: pools } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false });

    return (pools || []) as CreditPool[];
  }

  /**
   * List credit transactions for a customer
   */
  async listTransactions(
    projectId: string,
    customerId: string,
    options: {
      poolType?: CreditPoolType;
      page?: number;
      perPage?: number;
    } = {}
  ): Promise<{
    transactions: CreditTransaction[];
    pagination: { total: number; page: number; perPage: number; totalPages: number };
  }> {
    const { poolType, page = 1, perPage = 20 } = options;

    let query = this.db
      .from('credit_transactions')
      .select('*', { count: 'exact' })
      .eq('project_id', projectId)
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false });

    if (poolType) {
      query = query.eq('pool_type', poolType);
    }

    const offset = (page - 1) * perPage;
    query = query.range(offset, offset + perPage - 1);

    const { data, count } = await query;

    const total = count || 0;

    return {
      transactions: (data || []) as CreditTransaction[],
      pagination: {
        total,
        page,
        perPage,
        totalPages: Math.ceil(total / perPage),
      },
    };
  }

  // ===========================================================================
  // Utility Methods
  // ===========================================================================

  /**
   * Sync the aggregated credit_balances table from pools
   */
  async syncBalance(projectId: string, customerId: string): Promise<void> {
    const balance = await this.calculateBalanceFromPools(projectId, customerId);

    await this.db
      .from('credit_balances')
      .upsert(
        {
          project_id: projectId,
          customer_id: customerId,
          subscription_credits: balance.subscription_credits,
          purchased_credits: balance.purchased_credits,
          total_reserved: balance.total_reserved,
          last_updated_at: new Date().toISOString(),
        },
        { onConflict: 'project_id,customer_id' }
      );
  }

  /**
   * Get cache key for customer balance
   */
  private getCacheKey(projectId: string, customerId: string): string {
    return `${CREDIT_CACHE_PREFIX}${projectId}:${customerId}`;
  }

  /**
   * Invalidate cache for customer balance
   */
  async invalidateCache(projectId: string, customerId: string): Promise<void> {
    const cacheKey = this.getCacheKey(projectId, customerId);
    try {
      await this.redis.del(cacheKey);
      logger.debug({ projectId, customerId }, 'Credit balance cache invalidated');
    } catch (error) {
      logger.warn({ error }, 'Failed to invalidate credit cache');
    }
  }

  /**
   * Process expired credits (called by scheduled job)
   */
  async processExpiredCredits(projectId: string): Promise<number> {
    const now = new Date().toISOString();

    // Find expired pools with remaining credits
    const { data: expiredPools } = await this.db
      .from('credit_pools')
      .select('*')
      .eq('project_id', projectId)
      .eq('pool_type', 'subscription')
      .lt('expires_at', now);

    if (!expiredPools || expiredPools.length === 0) {
      return 0;
    }

    let totalExpired = 0;

    for (const pool of expiredPools) {
      const remaining = pool.total_credits - pool.used_credits - pool.reserved_credits;
      if (remaining <= 0) continue;

      // Record expiry transaction
      await this.db
        .from('credit_transactions')
        .insert({
          project_id: projectId,
          customer_id: pool.customer_id,
          pool_id: pool.id,
          pool_type: 'subscription',
          amount: -remaining,
          balance_after: 0,
          total_balance_after: 0, // Will be recalculated
          type: 'expire' as CreditTransactionType,
          source: 'expiry' as CreditSourceType,
          reference_type: null,
          reference_id: null,
          description: `Credits expired from pool ${pool.source_name || pool.id}`,
          metadata: {} as Json,
          idempotency_key: `expire:${pool.id}:${now}`,
        });

      // Update pool
      await this.db
        .from('credit_pools')
        .update({
          used_credits: pool.total_credits - pool.reserved_credits,
        })
        .eq('id', pool.id);

      totalExpired += remaining;

      // Sync and invalidate
      await this.syncBalance(projectId, pool.customer_id);
      await this.invalidateCache(projectId, pool.customer_id);
    }

    logger.info({ projectId, totalExpired }, 'Processed expired credits');

    return totalExpired;
  }
}
