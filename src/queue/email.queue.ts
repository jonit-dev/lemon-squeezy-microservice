import { Queue, QueueOptions } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Email job queue configuration
 * Separate queue from webhooks for better isolation and independent retry logic
 */

export interface EmailJobData {
  template: string;
  to: string;
  variables: Record<string, unknown>;
  projectId?: string;
  customerId?: string;
  metadata?: Record<string, unknown>;
}

export type EmailJobName = 'send-email';

/**
 * BullMQ queue options for email jobs
 */
const queueOptions: QueueOptions = {
  connection: env.REDIS_URL
    ? {
        url: env.REDIS_URL,
      }
    : undefined,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000, // Start with 2 seconds
    },
    removeOnComplete: {
      age: 24 * 3600, // Keep completed jobs for 24 hours
      count: 1000, // Keep max 1000 completed jobs
    },
    removeOnFail: {
      age: 7 * 24 * 3600, // Keep failed jobs for 7 days
      count: 5000, // Keep max 5000 failed jobs
    },
  },
};

/**
 * Create email queue
 */
export const emailQueue = new Queue<EmailJobData>('emails', queueOptions);

/**
 * Add an email job to the queue
 */
export async function addEmailJob(
  data: EmailJobData,
  options?: {
    delay?: number;
    jobId?: string;
  }
): Promise<void> {
  try {
    await emailQueue.add('send-email', data, {
      jobId: options?.jobId,
      delay: options?.delay,
    });

    logger.info('Email job queued', {
      template: data.template,
      to: data.to,
      projectId: data.projectId,
    });
  } catch (error) {
    logger.error('Failed to queue email job', {
      error: error instanceof Error ? error.message : 'Unknown error',
      template: data.template,
      to: data.to,
    });
    throw error;
  }
}

/**
 * Add delayed email job (e.g., for subscription expiry warnings)
 */
export async function addDelayedEmailJob(
  data: EmailJobData,
  delayInMs: number
): Promise<void> {
  await addEmailJob(data, { delay: delayInMs });
}

/**
 * Get queue statistics
 */
export async function getEmailQueueStats(): Promise<{
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}> {
  const [waiting, active, completed, failed, delayed] = await Promise.all([
    emailQueue.getWaitingCount(),
    emailQueue.getActiveCount(),
    emailQueue.getCompletedCount(),
    emailQueue.getFailedCount(),
    emailQueue.getDelayedCount(),
  ]);

  return {
    waiting,
    active,
    completed,
    failed,
    delayed,
  };
}

/**
 * Clean up the queue
 */
export async function cleanEmailQueue(): Promise<void> {
  await emailQueue.clean(24 * 3600 * 1000, 1000, 'completed'); // 24 hours
  await emailQueue.clean(7 * 24 * 3600 * 1000, 5000, 'failed'); // 7 days
  logger.info('Email queue cleaned');
}

/**
 * Pause the email queue
 */
export async function pauseEmailQueue(): Promise<void> {
  await emailQueue.pause();
  logger.info('Email queue paused');
}

/**
 * Resume the email queue
 */
export async function resumeEmailQueue(): Promise<void> {
  await emailQueue.resume();
  logger.info('Email queue resumed');
}

/**
 * Close the queue connection
 */
export async function closeEmailQueue(): Promise<void> {
  await emailQueue.close();
  logger.info('Email queue connection closed');
}

/**
 * Observe queue events for monitoring
 */
export function setupEmailQueueEventHandlers(): void {
  emailQueue.on('waiting', (job) => {
    logger.debug('Email job waiting', { jobId: job.id });
  });

  emailQueue.on('active', (job) => {
    logger.debug('Email job processing', { jobId: job.id });
  });

  emailQueue.on('completed', (job) => {
    logger.info('Email job completed', { jobId: job.id });
  });

  emailQueue.on('failed', (job, err) => {
    logger.error('Email job failed', {
      jobId: job?.id,
      error: err.message,
    });
  });

  emailQueue.on('stalled', (job) => {
    logger.warn('Email job stalled', { jobId: job?.id });
  });
}
