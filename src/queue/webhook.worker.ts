import { Worker, Job } from 'bullmq';
import { getRedisConnectionOptions } from './connection.js';
import { WEBHOOK_QUEUE_NAME, WebhookDeliveryJobData } from './webhook.queue.js';
import { deliverWebhook, handleDeliverySuccess, handleDeliveryFailure, moveToDeadLetter } from '../services/webhook-delivery.js';
import { logger } from '../utils/logger.js';

/**
 * Webhook delivery worker
 * Processes webhook delivery jobs from the queue
 * Handles HTTP delivery with retry logic
 */
let webhookWorker: Worker<WebhookDeliveryJobData> | null = null;

/**
 * Process a single webhook delivery job
 */
async function processWebhookDelivery(job: Job<WebhookDeliveryJobData>) {
  const { projectId, eventType, payload, webhookUrl, webhookSecret, idempotencyKey } = job.data;

  logger.info('Processing webhook delivery for project ' + projectId + ', event: ' + eventType);

  try {
    // Attempt to deliver the webhook
    const result = await deliverWebhook(
      projectId,
      webhookUrl,
      webhookSecret,
      eventType,
      payload
    );

    // Handle successful delivery
    if (result.success) {
      await handleDeliverySuccess(idempotencyKey, result.statusCode!);
      logger.info('Webhook delivered successfully to ' + webhookUrl);
      return result;
    }

    // Handle failed delivery
    if (result.shouldRetry) {
      await handleDeliveryFailure(
        idempotencyKey,
        result.error || 'Unknown error',
        result.statusCode || 0
      );
      logger.warn('Webhook delivery failed (will retry): ' + result.error);
      // Throw to trigger BullMQ retry mechanism
      throw new Error(result.error || 'Webhook delivery failed');
    } else {
      // Non-retryable failure (4xx errors)
      await moveToDeadLetter(idempotencyKey, result.error || 'Client error');
      logger.error('Webhook delivery failed permanently: ' + result.error);
      return result; // Return without throwing to prevent retries
    }
  } catch (error) {
    // Handle unexpected errors (network errors, etc.)
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    await handleDeliveryFailure(idempotencyKey, errorMessage, 0);
    logger.error('Unexpected error during webhook delivery:', error);
    throw error; // Re-throw to trigger retry
  }
}

/**
 * Get or create the webhook worker
 */
export function getWebhookWorker(): Worker<WebhookDeliveryJobData> {
  if (!webhookWorker) {
    const connection = getRedisConnectionOptions();

    webhookWorker = new Worker<WebhookDeliveryJobData>(
      WEBHOOK_QUEUE_NAME,
      processWebhookDelivery,
      {
        connection: connection as any,
        concurrency: 10, // Process up to 10 webhooks concurrently
        limiter: {
          max: 100, // Max 100 jobs per duration
          duration: 60000, // Per minute (rate limiting)
        },
      }
    );

    // Handle worker events
    webhookWorker.on('ready', () => {
      logger.info('Webhook worker ready');
    });

    webhookWorker.on('active', (job) => {
      logger.info('Worker processing job ' + job.id);
    });

    webhookWorker.on('completed', (job) => {
      logger.info('Worker completed job ' + job.id);
    });

    webhookWorker.on('failed', (job, error) => {
      if (job) {
        logger.error('Worker failed job ' + job.id + ': ' + error.message);
      } else {
        logger.error('Worker failed job: ' + error.message);
      }
    });

    webhookWorker.on('error', (error) => {
      logger.error('Webhook worker error:', error);
    });

    webhookWorker.on('stalled', (jobId) => {
      logger.warn('Webhook job ' + jobId + ' stalled');
    });

    logger.info('Webhook delivery worker initialized');
  }

  return webhookWorker;
}

/**
 * Close webhook worker gracefully
 */
export async function closeWebhookWorker(): Promise<void> {
  if (webhookWorker) {
    await webhookWorker.close();
    webhookWorker = null;
    logger.info('Webhook delivery worker closed');
  }
}
