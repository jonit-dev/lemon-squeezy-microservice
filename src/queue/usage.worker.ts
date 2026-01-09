/**
 * Usage Worker - Processes usage sync jobs
 *
 * Handles:
 * - Syncing unreported usage records to Lemon Squeezy
 * - Batch processing for efficiency
 * - Error handling with retries
 */

import { Worker, Job } from 'bullmq';
import { getRedisConnection } from './connection.js';
import { isMockMode } from '../config/env.js';
import { UsageSyncJobData } from './usage.queue.js';
import { UsageService } from '../services/usage.js';
import { getSupabaseClient } from '../db/client.js';
import { logger } from '../utils/logger.js';

// Worker instance
let usageWorker: Worker<UsageSyncJobData> | null = null;

/**
 * Process a usage sync job
 */
async function processUsageSyncJob(
  job: Job<UsageSyncJobData>
): Promise<{ synced: number; failed: number }> {
  const { projectId, triggeredBy } = job.data;

  logger.info(
    { jobId: job.id, projectId, triggeredBy },
    'Processing usage sync job'
  );

  const db = getSupabaseClient();
  const usageService = new UsageService(db as any);

  try {
    const result = await usageService.syncUsageToLS(projectId);

    logger.info(
      {
        jobId: job.id,
        synced: result.synced,
        failed: result.failed,
        errors: result.errors.length,
      },
      'Usage sync job completed'
    );

    // If there were failures, throw to trigger retry for retryable errors
    if (result.failed > 0 && result.synced === 0) {
      throw new Error(`All ${result.failed} records failed to sync`);
    }

    return { synced: result.synced, failed: result.failed };
  } catch (error) {
    logger.error(
      { error, jobId: job.id, projectId },
      'Usage sync job failed'
    );
    throw error;
  }
}

/**
 * Initialize the usage worker
 */
export function initializeUsageWorker(): Worker<UsageSyncJobData> | null {
  if (usageWorker) {
    return usageWorker;
  }

  if (isMockMode()) {
    logger.info('Skipping usage worker initialization in mock mode');
    return null;
  }

  const connection = getRedisConnection() as any;

  usageWorker = new Worker<UsageSyncJobData>(
    'usage-sync',
    processUsageSyncJob,
    {
      connection,
      concurrency: 1, // Process one at a time to avoid race conditions
      limiter: {
        max: 10, // Max 10 jobs per minute
        duration: 60000,
      },
    }
  );

  usageWorker.on('completed', (job) => {
    logger.debug({ jobId: job.id }, 'Usage worker: Job completed');
  });

  usageWorker.on('failed', (job, error) => {
    logger.error(
      { jobId: job?.id, error: error.message },
      'Usage worker: Job failed'
    );
  });

  usageWorker.on('error', (error) => {
    logger.error({ error: error.message }, 'Usage worker error');
  });

  logger.info('Usage worker initialized');

  return usageWorker;
}

/**
 * Close the usage worker
 */
export async function closeUsageWorker(): Promise<void> {
  if (usageWorker) {
    await usageWorker.close();
    usageWorker = null;
    logger.info('Usage worker closed');
  }
}

/**
 * Get the worker instance
 */
export function getUsageWorker(): Worker<UsageSyncJobData> | null {
  return usageWorker;
}
