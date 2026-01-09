/**
 * Queue initialization and management
 * Initializes BullMQ queues and workers for the application
 */

import { isMockMode } from '../config/env.js';
import { getWebhookQueue, closeWebhookQueue } from './webhook.queue.js';
import { getWebhookWorker, closeWebhookWorker } from './webhook.worker.js';
import { getUsageQueue, closeUsageQueue, scheduleUsageSyncJob } from './usage.queue.js';
import { initializeUsageWorker, closeUsageWorker } from './usage.worker.js';
import { getCreditsQueue, closeCreditsQueue, scheduleCreditExpiryJobs } from './credits.queue.js';
import { initializeCreditsWorker, closeCreditsWorker } from './credits.worker.js';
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

    // Initialize usage queue
    getUsageQueue();
    logger.info('Usage queue initialized');

    // Initialize usage worker
    initializeUsageWorker();
    logger.info('Usage worker initialized');

    // Schedule usage sync job (every 5 minutes)
    await scheduleUsageSyncJob();
    logger.info('Usage sync scheduler registered');

    // Initialize credits queue
    getCreditsQueue();
    logger.info('Credits queue initialized');

    // Initialize credits worker
    initializeCreditsWorker();
    logger.info('Credits worker initialized');

    // Schedule credit expiry jobs (daily)
    await scheduleCreditExpiryJobs();
    logger.info('Credit expiry schedulers registered');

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

    // Close usage worker
    await closeUsageWorker();

    // Close usage queue
    await closeUsageQueue();

    // Close credits worker
    await closeCreditsWorker();

    // Close credits queue
    await closeCreditsQueue();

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
      usage: {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
      },
      credits: {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
      },
    };
  }

  const webhookQueue = getWebhookQueue();
  const usageQueue = getUsageQueue();
  const creditsQueue = getCreditsQueue();

  const [
    webhookWaiting,
    webhookActive,
    webhookCompleted,
    webhookFailed,
    webhookDelayed,
  ] = await Promise.all([
    webhookQueue.getWaitingCount(),
    webhookQueue.getActiveCount(),
    webhookQueue.getCompletedCount(),
    webhookQueue.getFailedCount(),
    webhookQueue.getDelayedCount(),
  ]);

  // Usage queue stats (only if it's a real BullMQ queue)
  let usageStats = {
    waiting: 0,
    active: 0,
    completed: 0,
    failed: 0,
    delayed: 0,
  };

  if ('getWaitingCount' in usageQueue) {
    const [uWaiting, uActive, uCompleted, uFailed, uDelayed] = await Promise.all([
      (usageQueue as any).getWaitingCount(),
      (usageQueue as any).getActiveCount(),
      (usageQueue as any).getCompletedCount(),
      (usageQueue as any).getFailedCount(),
      (usageQueue as any).getDelayedCount(),
    ]);
    usageStats = {
      waiting: uWaiting,
      active: uActive,
      completed: uCompleted,
      failed: uFailed,
      delayed: uDelayed,
    };
  }

  // Credits queue stats (only if it's a real BullMQ queue)
  let creditsStats = {
    waiting: 0,
    active: 0,
    completed: 0,
    failed: 0,
    delayed: 0,
  };

  if ('getWaitingCount' in creditsQueue) {
    const [cWaiting, cActive, cCompleted, cFailed, cDelayed] = await Promise.all([
      (creditsQueue as any).getWaitingCount(),
      (creditsQueue as any).getActiveCount(),
      (creditsQueue as any).getCompletedCount(),
      (creditsQueue as any).getFailedCount(),
      (creditsQueue as any).getDelayedCount(),
    ]);
    creditsStats = {
      waiting: cWaiting,
      active: cActive,
      completed: cCompleted,
      failed: cFailed,
      delayed: cDelayed,
    };
  }

  return {
    webhook: {
      waiting: webhookWaiting,
      active: webhookActive,
      completed: webhookCompleted,
      failed: webhookFailed,
      delayed: webhookDelayed,
    },
    usage: usageStats,
    credits: creditsStats,
  };
}

// Export queue functions for use in other modules
export { getWebhookQueue, queueWebhookDelivery } from './webhook.queue.js';
export { getUsageQueue, triggerUsageSync } from './usage.queue.js';
export { getCreditsQueue, triggerCreditExpiry, triggerExpiryWarnings } from './credits.queue.js';
export { getRedisConnection, closeRedisConnection } from './connection.js';
