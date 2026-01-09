/**
 * Credits Queue - Batch processing for credit expiry and cleanup
 *
 * Runs daily to:
 * - Process expired credits
 * - Send expiry warning emails (7 days before)
 */

import { Queue, QueueEvents } from 'bullmq';
import { getRedisConnection } from './connection.js';
import { isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Credit expiry job data
 */
export interface CreditExpiryJobData {
  projectId?: string; // Optional: process specific project only
  triggeredBy?: 'scheduler' | 'manual';
  jobType: 'process_expired' | 'send_warnings';
}

/**
 * Mock Queue for testing
 */
class MockCreditsQueue {
  private jobs: Map<string, CreditExpiryJobData> = new Map();

  async add(name: string, data: CreditExpiryJobData, _options?: any): Promise<{ id: string }> {
    const jobId = `credits_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    this.jobs.set(jobId, data);
    logger.debug({ jobId, name, data }, 'Mock: Credits job added');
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
let creditsQueue: Queue<CreditExpiryJobData> | MockCreditsQueue | null = null;
let queueEvents: QueueEvents | null = null;

/**
 * Initialize the credits queue
 */
export function getCreditsQueue(): Queue<CreditExpiryJobData> | MockCreditsQueue {
  if (!creditsQueue) {
    if (isMockMode()) {
      creditsQueue = new MockCreditsQueue();
      logger.info('Mock credits queue initialized');
    } else {
      const connection = getRedisConnection() as any;
      creditsQueue = new Queue<CreditExpiryJobData>('credits-expiry', {
        connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 60000, // 1 minute base delay
          },
          removeOnComplete: {
            age: 86400, // Keep completed jobs for 24 hours
            count: 100,
          },
          removeOnFail: {
            age: 604800, // Keep failed jobs for 7 days
          },
        },
      });

      // Initialize queue events for monitoring
      queueEvents = new QueueEvents('credits-expiry', { connection });

      queueEvents.on('completed', ({ jobId }) => {
        logger.debug({ jobId }, 'Credits expiry job completed');
      });

      queueEvents.on('failed', ({ jobId, failedReason }) => {
        logger.error({ jobId, error: failedReason }, 'Credits expiry job failed');
      });

      logger.info('Credits queue initialized');
    }
  }

  return creditsQueue;
}

/**
 * Schedule the recurring credit expiry jobs
 * Runs daily at midnight UTC
 */
export async function scheduleCreditExpiryJobs(): Promise<void> {
  const queue = getCreditsQueue();

  if (isMockMode()) {
    logger.debug('Mock: Credit expiry scheduler registered');
    return;
  }

  const realQueue = queue as Queue<CreditExpiryJobData>;

  // Schedule daily expired credits processing at 00:00 UTC
  await realQueue.add(
    'process-expired-credits',
    {
      triggeredBy: 'scheduler',
      jobType: 'process_expired',
    },
    {
      repeat: {
        pattern: '0 0 * * *', // Every day at midnight UTC
      },
      jobId: 'credits-expiry-scheduler',
    }
  );

  // Schedule daily expiry warning emails at 09:00 UTC
  await realQueue.add(
    'send-expiry-warnings',
    {
      triggeredBy: 'scheduler',
      jobType: 'send_warnings',
    },
    {
      repeat: {
        pattern: '0 9 * * *', // Every day at 9 AM UTC
      },
      jobId: 'credits-warning-scheduler',
    }
  );

  logger.info('Credit expiry schedulers registered (daily)');
}

/**
 * Trigger a manual credit expiry processing
 */
export async function triggerCreditExpiry(projectId?: string): Promise<{ jobId: string }> {
  const queue = getCreditsQueue();
  const job = await queue.add('manual-expiry', {
    projectId,
    triggeredBy: 'manual',
    jobType: 'process_expired',
  });
  return { jobId: job.id || `manual_${Date.now()}` };
}

/**
 * Trigger manual expiry warning emails
 */
export async function triggerExpiryWarnings(projectId?: string): Promise<{ jobId: string }> {
  const queue = getCreditsQueue();
  const job = await queue.add('manual-warnings', {
    projectId,
    triggeredBy: 'manual',
    jobType: 'send_warnings',
  });
  return { jobId: job.id || `manual_${Date.now()}` };
}

/**
 * Close the credits queue
 */
export async function closeCreditsQueue(): Promise<void> {
  if (queueEvents) {
    await queueEvents.close();
    queueEvents = null;
  }
  if (creditsQueue) {
    await creditsQueue.close();
    creditsQueue = null;
  }
  logger.info('Credits queue closed');
}
