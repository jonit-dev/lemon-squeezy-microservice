/**
 * Usage Service - PRD-002: Usage Reporting to Lemon Squeezy
 *
 * Handles:
 * - Recording usage locally (with credit consumption)
 * - Syncing usage records to Lemon Squeezy for metered billing
 * - Batch processing unreported usage records
 */

import { Database } from '../types/database.js';
import { getLemonSqueezyClient, LemonSqueezyError } from './lemonsqueezy.js';
import { CreditService } from './credits.js';
import { logger } from '../utils/logger.js';

/**
 * Usage record action types
 */
export type UsageAction =
  | 'api_call'
  | 'ai_tokens'
  | 'storage'
  | 'compute'
  | 'bandwidth'
  | 'custom';

/**
 * Record usage input
 */
export interface RecordUsageInput {
  projectId: string;
  customerId: string;
  subscriptionId?: string;
  quantity: number;
  action: UsageAction;
  description?: string;
  metadata?: Record<string, unknown>;
  consumeCredits?: boolean; // If true, will consume credits equal to quantity
}

/**
 * Record usage result
 */
export interface RecordUsageResult {
  usageRecordId: string;
  quantity: number;
  action: UsageAction;
  creditsConsumed?: number;
  remainingCredits?: number;
}

/**
 * Usage sync result
 */
export interface UsageSyncResult {
  synced: number;
  failed: number;
  errors: Array<{ recordId: string; error: string }>;
}

/**
 * Usage Service
 */
export class UsageService {
  private lsClient = getLemonSqueezyClient();
  private creditService: CreditService;

  constructor(private db: Database) {
    this.creditService = new CreditService(db);
  }

  /**
   * Record usage locally
   * Optionally consumes credits for the usage
   */
  async recordUsage(input: RecordUsageInput): Promise<RecordUsageResult> {
    const {
      projectId,
      customerId,
      subscriptionId,
      quantity,
      action,
      description,
      metadata,
      consumeCredits = true,
    } = input;

    let creditsConsumed: number | undefined;
    let remainingCredits: number | undefined;

    // Consume credits if requested
    if (consumeCredits) {
      try {
        const consumeResult = await this.creditService.consumeCredits({
          projectId,
          customerId,
          amount: quantity,
          description: description || `Usage: ${action}`,
          metadata: { action, ...metadata },
        });
        creditsConsumed = consumeResult.consumed;
        remainingCredits = consumeResult.remaining.total_available;
      } catch (error) {
        // Re-throw insufficient credits error
        throw error;
      }
    }

    // Create usage record in database
    const { data: usageRecord, error } = await this.db
      .from('usage_records')
      .insert({
        project_id: projectId,
        customer_id: customerId,
        subscription_id: subscriptionId || null,
        quantity,
        action,
        description,
        metadata: metadata || {},
        reported_to_ls: false,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      logger.error({ error, projectId, customerId, action }, 'Failed to record usage');
      throw new Error(`Failed to record usage: ${error.message}`);
    }

    logger.info(
      { projectId, customerId, quantity, action, creditsConsumed },
      'Usage recorded'
    );

    return {
      usageRecordId: usageRecord.id,
      quantity,
      action,
      creditsConsumed,
      remainingCredits,
    };
  }

  /**
   * Sync unreported usage records to Lemon Squeezy
   * Called periodically by a BullMQ job
   */
  async syncUsageToLS(projectId?: string): Promise<UsageSyncResult> {
    // Get unreported usage records
    let query = this.db
      .from('usage_records')
      .select('*')
      .eq('reported_to_ls', false)
      .not('subscription_id', 'is', null)
      .order('created_at', { ascending: true })
      .limit(100); // Process in batches of 100

    if (projectId) {
      query = query.eq('project_id', projectId);
    }

    const { data: records, error } = await query;

    if (error) {
      logger.error({ error }, 'Failed to fetch unreported usage records');
      throw new Error(`Failed to fetch usage records: ${error.message}`);
    }

    if (!records || records.length === 0) {
      return { synced: 0, failed: 0, errors: [] };
    }

    let synced = 0;
    let failed = 0;
    const errors: Array<{ recordId: string; error: string }> = [];

    // Group records by subscription for batch processing
    const recordsBySubscription = new Map<string, typeof records>();
    for (const record of records) {
      const subId = record.subscription_id;
      if (!recordsBySubscription.has(subId)) {
        recordsBySubscription.set(subId, []);
      }
      recordsBySubscription.get(subId)!.push(record);
    }

    // Process each subscription's records
    for (const [subscriptionId, subRecords] of recordsBySubscription) {
      try {
        // Get subscription item ID for usage reporting
        const subscriptionItemId = await this.getSubscriptionItemId(subscriptionId);

        if (!subscriptionItemId) {
          // Skip if no subscription item found (might not be usage-based)
          for (const record of subRecords) {
            // Mark as reported anyway to avoid infinite retries
            await this.markAsReported(record.id, null, 'No usage-based subscription item found');
            synced++;
          }
          continue;
        }

        // Calculate total quantity for this batch
        const totalQuantity = subRecords.reduce((sum: number, r: any) => sum + (r.quantity as number), 0);

        // Report usage to Lemon Squeezy
        const lsResponse = await this.lsClient.createUsageRecord(
          subscriptionItemId,
          totalQuantity,
          'increment'
        );

        // Mark all records as reported
        for (const record of subRecords) {
          await this.markAsReported(record.id, lsResponse.data.id);
          synced++;
        }

        logger.info(
          { subscriptionId, quantity: totalQuantity, recordCount: subRecords.length },
          'Usage synced to Lemon Squeezy'
        );
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Check if it's a retryable error
        const isRetryable = error instanceof LemonSqueezyError && error.statusCode >= 500;

        for (const record of subRecords) {
          if (!isRetryable) {
            // Mark as reported with error to avoid infinite retries
            await this.markAsReported(record.id, null, errorMessage);
          }
          errors.push({ recordId: record.id, error: errorMessage });
          failed++;
        }

        logger.error(
          { error, subscriptionId, recordCount: subRecords.length },
          'Failed to sync usage to Lemon Squeezy'
        );
      }
    }

    return { synced, failed, errors };
  }

  /**
   * Get the subscription item ID for a subscription
   * Caches the result for performance
   */
  private async getSubscriptionItemId(subscriptionId: string): Promise<string | null> {
    try {
      // First check if we have it cached in the subscription record
      const { data: subscription } = await this.db
        .from('subscriptions')
        .select('ls_subscription_id, metadata')
        .eq('id', subscriptionId)
        .single();

      if (!subscription) {
        return null;
      }

      // Check if cached in metadata
      const cachedItemId = (subscription.metadata as any)?.ls_subscription_item_id;
      if (cachedItemId) {
        return cachedItemId;
      }

      // Fetch from Lemon Squeezy
      const itemsResponse = await this.lsClient.getSubscriptionItems(
        subscription.ls_subscription_id
      );

      // Find usage-based item
      const usageBasedItem = itemsResponse.data.find(
        (item) => item.attributes.is_usage_based
      );

      if (!usageBasedItem) {
        return null;
      }

      // Cache it in the subscription metadata
      const currentMetadata = (subscription.metadata as Record<string, unknown>) || {};
      await this.db
        .from('subscriptions')
        .update({
          metadata: {
            ...currentMetadata,
            ls_subscription_item_id: usageBasedItem.id,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscriptionId);

      return usageBasedItem.id;
    } catch (error) {
      logger.error({ error, subscriptionId }, 'Failed to get subscription item ID');
      return null;
    }
  }

  /**
   * Mark a usage record as reported
   */
  private async markAsReported(
    recordId: string,
    lsUsageRecordId: string | null,
    errorMessage?: string
  ): Promise<void> {
    await this.db
      .from('usage_records')
      .update({
        reported_to_ls: true,
        ls_usage_record_id: lsUsageRecordId,
        reported_at: new Date().toISOString(),
        report_error: errorMessage || null,
      })
      .eq('id', recordId);
  }

  /**
   * Get usage statistics for a customer
   */
  async getUsageStats(
    projectId: string,
    customerId: string,
    options?: {
      startDate?: Date;
      endDate?: Date;
      action?: UsageAction;
    }
  ): Promise<{
    totalQuantity: number;
    recordCount: number;
    byAction: Record<UsageAction, number>;
  }> {
    let query = this.db
      .from('usage_records')
      .select('quantity, action')
      .eq('project_id', projectId)
      .eq('customer_id', customerId);

    if (options?.startDate) {
      query = query.gte('created_at', options.startDate.toISOString());
    }
    if (options?.endDate) {
      query = query.lte('created_at', options.endDate.toISOString());
    }
    if (options?.action) {
      query = query.eq('action', options.action);
    }

    const { data: records, error } = await query;

    if (error) {
      throw new Error(`Failed to get usage stats: ${error.message}`);
    }

    const byAction: Record<string, number> = {};
    let totalQuantity = 0;

    for (const record of records || []) {
      totalQuantity += record.quantity as number;
      const actionKey = record.action as string;
      byAction[actionKey] = (byAction[actionKey] || 0) + (record.quantity as number);
    }

    return {
      totalQuantity,
      recordCount: records?.length || 0,
      byAction: byAction as Record<UsageAction, number>,
    };
  }
}
