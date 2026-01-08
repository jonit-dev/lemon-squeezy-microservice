import { Queue } from 'bullmq';
import { getRedisConnectionOptions } from './connection.js';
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
 * BullMQ queue for webhook delivery
 * Handles retry logic with exponential backoff
 */
let webhookQueue: Queue<WebhookDeliveryJobData> | null = null;

export function getWebhookQueue(): Queue<WebhookDeliveryJobData> {
  if (!webhookQueue) {
    const { connection } = getRedisConnectionOptions();

    webhookQueue = new Queue<WebhookDeliveryJobData>(WEBHOOK_QUEUE_NAME, {
      connection,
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
    webhookQueue.on('error', (error) => {
      logger.error('Webhook queue error:', error);
    });

    webhookQueue.on('waiting', (jobId) => {
      logger.debug('Webhook job ' + jobId + ' is waiting');
    });

    webhookQueue.on('active', (job) => {
      logger.info('Webhook job ' + job.id + ' is now active (attempt ' + (job.attemptsMade + 1) + ')');
    });

    webhookQueue.on('completed', (job) => {
      logger.info('Webhook job ' + job.id + ' completed successfully after ' + job.attemptsMade + ' attempts');
    });

    webhookQueue.on('failed', (job, error) => {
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
