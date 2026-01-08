/**
 * Queue initialization and management
 * Initializes BullMQ queues and workers for the application
 */

import { isMockMode } from '../config/env.js';
import { getWebhookQueue, closeWebhookQueue } from './webhook.queue.js';
import { getWebhookWorker, closeWebhookWorker } from './webhook.worker.js';
import { logger } from '../utils/logger.js';

/**
 * Initialize all queues and workers
 * Should be called on application startup
 * Skips initialization in mock mode
 */
export async function initializeQueues(): Promise<void> {
  if (isMockMode()) {
    logger.info('Mock mode: Skipping queue initialization');
    return;
  }

  try {
    logger.info('Initializing queues...');

    // Initialize webhook queue
    getWebhookQueue();
    logger.info('Webhook queue initialized');

    // Initialize webhook worker
    getWebhookWorker();
    logger.info('Webhook worker initialized');

    logger.info('All queues and workers initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize queues:', error);
    throw error;
  }
}

/**
 * Close all queues and workers gracefully
 * Should be called on application shutdown
 */
export async function closeQueues(): Promise<void> {
  if (isMockMode()) {
    logger.info('Mock mode: Skipping queue shutdown');
    return;
  }

  try {
    logger.info('Closing queues and workers...');

    // Close webhook worker first (stop processing)
    await closeWebhookWorker();

    // Close webhook queue
    await closeWebhookQueue();

    logger.info('All queues and workers closed');
  } catch (error) {
    logger.error('Error closing queues:', error);
    throw error;
  }
}

/**
 * Get queue statistics
 * Useful for monitoring and health checks
 * Returns empty stats in mock mode
 */
export async function getQueueStats() {
  if (isMockMode()) {
    return {
      webhook: {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
      },
    };
  }

  const webhookQueue = getWebhookQueue();

  const [waiting, active, completed, failed, delayed] = await Promise.all([
    webhookQueue.getWaitingCount(),
    webhookQueue.getActiveCount(),
    webhookQueue.getCompletedCount(),
    webhookQueue.getFailedCount(),
    webhookQueue.getDelayedCount(),
  ]);

  return {
    webhook: {
      waiting,
      active,
      completed,
      failed,
      delayed,
    },
  };
}

// Export queue functions for use in other modules
export { getWebhookQueue, queueWebhookDelivery } from './webhook.queue.js';
export { getRedisConnection, closeRedisConnection } from './connection.js';
