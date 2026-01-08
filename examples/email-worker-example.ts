/**
 * Email Worker Example
 * Demonstrates how to start and use the email notification system
 */

import { startEmailWorker } from '../src/queue/email.worker.js';
import { setupEmailQueueEventHandlers } from '../src/queue/email.queue.js';
import { logger } from '../src/utils/logger.js';

/**
 * Start the email worker
 */
async function main() {
  try {
    logger.info('Starting LemonPay Email Worker...');

    // Setup queue event handlers for monitoring
    setupEmailQueueEventHandlers();

    // Start the email worker
    const worker = startEmailWorker();

    logger.info('Email worker started successfully');
    logger.info('Processing email jobs from Redis queue...');

    // Graceful shutdown handling
    process.on('SIGINT', async () => {
      logger.info('Shutting down email worker...');
      await worker.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Shutting down email worker...');
      await worker.close();
      process.exit(0);
    });

  } catch (error) {
    logger.error('Failed to start email worker', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    process.exit(1);
  }
}

// Start the worker if this file is run directly
if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  main();
}
