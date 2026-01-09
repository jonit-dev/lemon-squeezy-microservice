import { Queue } from 'bullmq';
import { getRedisConnectionOptions } from './connection.js';
import { isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Webhook delivery job data structure
 */
export interface WebhookDeliveryJobData {
  projectId: string;
  eventType: string;
  payload: Record<string, unknown>;
  webhookUrl: string;
  webhookSecret: string;
  idempotencyKey: string;
}

/**
 * Webhook delivery queue name
 */
export const WEBHOOK_QUEUE_NAME = 'webhook-delivery';

/**
 * Mock BullMQ Queue for development/testing
 */
class MockQueue<T> {
  async add(_name: string, _data: T, _options?: any) {
    return { id: 'mock-job-' + Date.now() } as any;
  }

  async getWaitingCount() { return 0; }
  async getActiveCount() { return 0; }
  async getCompletedCount() { return 0; }
  async getFailedCount() { return 0; }
  async getDelayedCount() { return 0; }

  async getJobCounts() {
    return {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
    };
  }

  on(_event: string, _callback: any) {
    return this;
  }

  async close() {
    // Do nothing in mock mode
  }
}

/**
 * BullMQ queue for webhook delivery
 * Handles retry logic with exponential backoff
 */
let webhookQueue: Queue<WebhookDeliveryJobData> | MockQueue<WebhookDeliveryJobData> | null = null;

export function getWebhookQueue(): Queue<WebhookDeliveryJobData> | MockQueue<WebhookDeliveryJobData> {
  if (!webhookQueue) {
    if (isMockMode()) {
      webhookQueue = new MockQueue<WebhookDeliveryJobData>();
      logger.info('Mock webhook queue initialized (no actual queueing in mock mode)');
      return webhookQueue;
    }

    const { connection } = getRedisConnectionOptions();

    webhookQueue = new Queue<WebhookDeliveryJobData>(WEBHOOK_QUEUE_NAME, {
      connection: connection as any, // Cast to any to support both Redis and MockRedis
      defaultJobOptions: {
        attempts: 5, // Maximum 5 delivery attempts
        backoff: {
          type: 'exponential',
          delay: 60000, // Start with 1 minute (60,000ms)
        },
        removeOnComplete: {
          count: 1000, // Keep last 1000 completed jobs for debugging
          age: 7 * 24 * 3600, // 7 days
        },
        removeOnFail: {
          count: 5000, // Keep last 5000 failed jobs for debugging
          age: 30 * 24 * 3600, // 30 days
        },
      },
    });

    // Handle queue events
    webhookQueue.on('error', (error: Error) => {
      logger.error('Webhook queue error:', error);
    });

    (webhookQueue as any).on('waiting', (job: any) => {
      logger.debug('Webhook job ' + (job?.id || 'unknown') + ' is waiting');
    });

    (webhookQueue as any).on('active', (job: any) => {
      logger.info('Webhook job ' + (job?.id || 'unknown') + ' is now active (attempt ' + ((job?.attemptsMade ?? 0) + 1) + ')');
    });

    (webhookQueue as any).on('completed', (job: any) => {
      logger.info('Webhook job ' + (job?.id || 'unknown') + ' completed successfully after ' + (job?.attemptsMade ?? 0) + ' attempts');
    });

    (webhookQueue as any).on('failed', (job: any, error: Error) => {
      if (job) {
        logger.error('Webhook job ' + job.id + ' failed after ' + job.attemptsMade + ' attempts:', error.message);
      }
    });

    logger.info('Webhook delivery queue initialized');
  }

  return webhookQueue;
}

/**
 * Add a webhook delivery job to the queue
 * @param jobData - Webhook delivery job data
 * @param options - Optional job options
 * @returns The created job
 */
export async function queueWebhookDelivery(
  jobData: WebhookDeliveryJobData,
  options?: { delay?: number }
) {
  const queue = getWebhookQueue();

  const job = await queue.add(
    WEBHOOK_QUEUE_NAME,
    jobData,
    {
      jobId: jobData.idempotencyKey, // Use idempotency key as job ID for deduplication
      ...options,
    }
  );

  logger.info('Webhook delivery job ' + job.id + ' queued for project ' + jobData.projectId);
  return job;
}

/**
 * Close webhook queue gracefully
 */
export async function closeWebhookQueue(): Promise<void> {
  if (webhookQueue) {
    await webhookQueue.close();
    webhookQueue = null;
    logger.info('Webhook delivery queue closed');
  }
}

/**
 * Reset webhook queue singleton (for testing purposes)
 * This allows tests to re-initialize the queue with different settings
 */
export function resetWebhookQueue(): void {
  webhookQueue = null;
}
