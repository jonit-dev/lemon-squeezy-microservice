import { Database } from '../types/database';
import { getSupabaseClient } from '../db/client.js';
import { logger } from '../utils/logger.js';

/**
 * Idempotency service to prevent duplicate webhook processing
 */
export class IdempotencyService {
  constructor(private db: Database) {}

  /**
   * Check if an event has already been processed
   * @param eventId - Lemon Squeezy event ID (or custom idempotency key)
   * @returns Cached result if exists, null otherwise
   */
  async checkProcessed(
    eventId: string
  ): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db
      .from('idempotency_keys')
      .select('*')
      .eq('key', eventId)
      .gte('expires_at', new Date().toISOString())
      .single();

    if (error || !data) {
      return null;
    }

    return data;
  }

  /**
   * Mark an event as processed with result
   * @param eventId - Event ID or idempotency key
   * @param eventType - Type of event
   * @param result - Processing result to cache
   * @param ttlSeconds - Time to live in seconds (default: 24 hours)
   * @returns Created record
   */
  async markProcessed(
    eventId: string,
    eventType: string,
    result: Record<string, unknown>,
    ttlSeconds: number = 86400 // 24 hours
  ): Promise<Record<string, unknown>> {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + ttlSeconds);

    const { data, error } = await this.db
      .from('idempotency_keys')
      .insert({
        key: eventId,
        event_type: eventType,
        result,
        created_at: new Date().toISOString(),
        expires_at: expiresAt.toISOString(),
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to mark event as processed: ${error.message}`);
    }

    return data;
  }

  /**
   * Clean up expired idempotency keys
   * Should be run periodically (e.g., via cron job)
   * @returns Number of records deleted
   */
  async cleanupExpired(): Promise<number> {
    const { data, error } = await this.db
      .from('idempotency_keys')
      .delete()
      .lt('expires_at', new Date().toISOString())
      .select();

    if (error) {
      throw new Error(`Failed to cleanup expired keys: ${error.message}`);
    }

    return (data?.length || 0);
  }

  /**
   * Get statistics about idempotency keys
   * @returns Stats object
   */
  async getStats(): Promise<{
    total: number;
    active: number;
    expired: number;
  }> {
    const now = new Date().toISOString();

    const [{ count: total }, { count: active }] = await Promise.all([
      this.db
        .from('idempotency_keys')
        .select('*', { count: 'exact', head: true }),
      this.db
        .from('idempotency_keys')
        .select('*', { count: 'exact', head: true })
        .gte('expires_at', now),
    ]);

    return {
      total: total || 0,
      active: active || 0,
      expired: (total || 0) - (active || 0),
    };
  }
}

/**
 * Get a singleton instance of the idempotency service
 */
let idempotencyServiceInstance: IdempotencyService | null = null;

export function getIdempotencyService(): IdempotencyService {
  if (!idempotencyServiceInstance) {
    const db = getSupabaseClient();
    idempotencyServiceInstance = new IdempotencyService(db as Database);
  }
  return idempotencyServiceInstance;
}

/**
 * Helper function to check if an idempotency key exists and is valid
 * @param key - Idempotency key to check (can be scoped with projectId)
 * @returns Cached result if exists and valid, null otherwise
 */
export async function getIdempotencyKey(
  key: string
): Promise<Record<string, unknown> | null> {
  try {
    const service = getIdempotencyService();
    return await service.checkProcessed(key);
  } catch (error) {
    logger.error({ error, key }, 'Failed to get idempotency key');
    return null;
  }
}

/**
 * Helper function to cache a result for an idempotency key
 * @param key - Idempotency key (can be scoped with projectId)
 * @param eventType - Type of event or operation
 * @param result - Result to cache
 * @param ttlSeconds - Time to live in seconds (default: 86400 = 24 hours)
 * @returns Created record or null on error
 */
export async function cacheResult(
  key: string,
  eventType: string,
  result: Record<string, unknown>,
  ttlSeconds: number = 86400 // 24 hours
): Promise<Record<string, unknown> | null> {
  try {
    const service = getIdempotencyService();
    const record = await service.markProcessed(key, eventType, result, ttlSeconds);
    logger.debug({
      key,
      eventType,
      ttlSeconds,
      recordId: (record as any).id,
    }, 'Cached idempotency result');
    return record;
  } catch (error) {
    logger.error({ error, key, eventType }, 'Failed to cache idempotency result');
    return null;
  }
}

/**
 * Helper function to clean up expired idempotency keys
 * Should be run periodically (e.g., via cron job)
 * @returns Number of records deleted
 */
export async function cleanupExpiredIdempotencyKeys(): Promise<number> {
  try {
    const service = getIdempotencyService();
    return await service.cleanupExpired();
  } catch (error) {
    logger.error({ error }, 'Failed to cleanup expired idempotency keys');
    return 0;
  }
}

/**
 * Helper function to get idempotency statistics
 * @returns Stats object with total, active, and expired counts
 */
export async function getIdempotencyStats(): Promise<{
  total: number;
  active: number;
  expired: number;
}> {
  try {
    const service = getIdempotencyService();
    return await service.getStats();
  } catch (error) {
    logger.error({ error }, 'Failed to get idempotency stats');
    return { total: 0, active: 0, expired: 0 };
  }
}
