/**
 * Usage Queue - Batch processing for usage reporting to Lemon Squeezy
 *
 * Runs every 5 minutes to sync unreported usage records
 */

import { Queue, QueueEvents } from 'bullmq';
import { getRedisConnection } from './connection.js';
import { isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Usage sync job data
 */
export interface UsageSyncJobData {
  projectId?: string; // Optional: sync specific project only
  triggeredBy?: 'scheduler' | 'manual' | 'threshold';
}

/**
 * Mock Queue for testing
 */
class MockUsageQueue {
  private jobs: Map<string, UsageSyncJobData> = new Map();

  async add(name: string, data: UsageSyncJobData, _options?: any): Promise<{ id: string }> {
    const jobId = `usage_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    this.jobs.set(jobId, data);
    logger.debug({ jobId, name, data }, 'Mock: Usage sync job added');
    return { id: jobId };
  }

  async getWaitingCount(): Promise<number> { return 0; }
  async getActiveCount(): Promise<number> { return 0; }
  async getCompletedCount(): Promise<number> { return 0; }
  async getFailedCount(): Promise<number> { return 0; }
  async getDelayedCount(): Promise<number> { return 0; }

  async getRepeatableJobs(): Promise<Array<{ key: string; name: string }>> {
    return [];
  }

  async removeRepeatableByKey(_key: string): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.jobs.clear();
  }
}

// Queue instance
let usageQueue: Queue<UsageSyncJobData> | MockUsageQueue | null = null;
let queueEvents: QueueEvents | null = null;

/**
 * Initialize the usage queue
 */
export function getUsageQueue(): Queue<UsageSyncJobData> | MockUsageQueue {
  if (!usageQueue) {
    if (isMockMode()) {
      usageQueue = new MockUsageQueue();
      logger.info('Mock usage queue initialized');
    } else {
      const connection = getRedisConnection() as any;
      usageQueue = new Queue<UsageSyncJobData>('usage-sync', {
        connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 60000, // 1 minute base delay
          },
          removeOnComplete: {
            age: 86400, // Keep completed jobs for 24 hours
            count: 1000,
          },
          removeOnFail: {
            age: 604800, // Keep failed jobs for 7 days
          },
        },
      });

      // Initialize queue events for monitoring
      queueEvents = new QueueEvents('usage-sync', { connection });

      queueEvents.on('completed', ({ jobId }) => {
        logger.debug({ jobId }, 'Usage sync job completed');
      });

      queueEvents.on('failed', ({ jobId, failedReason }) => {
        logger.error({ jobId, error: failedReason }, 'Usage sync job failed');
      });

      logger.info('Usage queue initialized');
    }
  }

  return usageQueue;
}

/**
 * Schedule the recurring usage sync job
 * Runs every 5 minutes using BullMQ repeatable jobs
 */
export async function scheduleUsageSyncJob(): Promise<void> {
  const queue = getUsageQueue();

  if (isMockMode()) {
    logger.debug('Mock: Usage sync scheduler registered (every 5 minutes)');
    return;
  }

  // Add a repeatable job using the repeat option
  // BullMQ will handle deduplication automatically
  await (queue as Queue<UsageSyncJobData>).add(
    'usage-sync-scheduled',
    { triggeredBy: 'scheduler' },
    {
      repeat: {
        every: 5 * 60 * 1000, // 5 minutes in milliseconds
      },
      jobId: 'usage-sync-scheduler', // Use a fixed jobId to prevent duplicates
    }
  );

  logger.info('Usage sync scheduler registered (every 5 minutes)');
}

/**
 * Trigger a manual usage sync
 */
export async function triggerUsageSync(projectId?: string): Promise<{ jobId: string }> {
  const queue = getUsageQueue();
  const job = await queue.add('manual-sync', {
    projectId,
    triggeredBy: 'manual',
  });
  return { jobId: job.id || `manual_${Date.now()}` };
}

/**
 * Close the usage queue
 */
export async function closeUsageQueue(): Promise<void> {
  if (queueEvents) {
    await queueEvents.close();
    queueEvents = null;
  }
  if (usageQueue) {
    await usageQueue.close();
    usageQueue = null;
  }
  logger.info('Usage queue closed');
}
