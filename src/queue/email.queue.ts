import { Queue, QueueOptions, Job } from 'bullmq';
import { isMockMode } from '../config/env.js';
import { getRedisConnectionOptions } from './connection.js';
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
 * Mock BullMQ Queue for development/testing
 */
class MockQueue<T> {
  async add(_name: string, _data: T, _options?: any) {
    return { id: 'mock-email-job-' + Date.now() } as any;
  }

  async getWaitingCount() { return 0; }
  async getActiveCount() { return 0; }
  async getCompletedCount() { return 0; }
  async getFailedCount() { return 0; }
  async getDelayedCount() { return 0; }

  on(_event: string, _callback: any) {
    return this;
  }

  async close() {
    // Do nothing in mock mode
  }

  async pause() {
    // Do nothing in mock mode
  }

  async resume() {
    // Do nothing in mock mode
  }

  async clean(_age: number, _limit: number, _type: string) {
    // Do nothing in mock mode
    return [];
  }
}

/**
 * BullMQ queue options for email jobs
 */
function getQueueOptions(): QueueOptions {
  if (isMockMode()) {
    return {};
  }

  const connection = getRedisConnectionOptions();

  return {
    connection: connection as any,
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
}

/**
 * Email queue singleton
 */
let emailQueue: Queue<EmailJobData> | MockQueue<EmailJobData> | null = null;

/**
 * Get or create email queue
 */
export function getEmailQueue(): Queue<EmailJobData> | MockQueue<EmailJobData> {
  if (!emailQueue) {
    if (isMockMode()) {
      emailQueue = new MockQueue<EmailJobData>();
      logger.info('Mock email queue initialized (no actual queueing in mock mode)');
      return emailQueue;
    }

    const queueOptions = getQueueOptions();
    emailQueue = new Queue<EmailJobData>('emails', queueOptions);
    logger.info('Email queue initialized');
  }

  return emailQueue;
}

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
  const queue = getEmailQueue();
  try {
    await queue.add('send-email', data, {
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
    getEmailQueue().getWaitingCount(),
    getEmailQueue().getActiveCount(),
    getEmailQueue().getCompletedCount(),
    getEmailQueue().getFailedCount(),
    getEmailQueue().getDelayedCount(),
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
  await getEmailQueue().clean(24 * 3600 * 1000, 1000, 'completed'); // 24 hours
  await getEmailQueue().clean(7 * 24 * 3600 * 1000, 5000, 'failed'); // 7 days
  logger.info('Email queue cleaned');
}

/**
 * Pause the email queue
 */
export async function pauseEmailQueue(): Promise<void> {
  await getEmailQueue().pause();
  logger.info('Email queue paused');
}

/**
 * Resume the email queue
 */
export async function resumeEmailQueue(): Promise<void> {
  await getEmailQueue().resume();
  logger.info('Email queue resumed');
}

/**
 * Close the queue connection
 */
export async function closeEmailQueue(): Promise<void> {
  await getEmailQueue().close();
  logger.info('Email queue connection closed');
}

/**
 * Reset email queue singleton (for testing purposes)
 */
export function resetEmailQueue(): void {
  emailQueue = null;
}

/**
 * Observe queue events for monitoring
 */
export function setupEmailQueueEventHandlers(): void {
  const queue = getEmailQueue();

  // Cast to any to bypass BullMQ type restrictions for event listeners
  (queue as any).on('waiting', (job: Job<EmailJobData> | undefined) => {
    logger.debug('Email job waiting', { jobId: job?.id });
  });

  (queue as any).on('active', (job: Job<EmailJobData> | undefined) => {
    logger.debug('Email job processing', { jobId: job?.id });
  });

  (queue as any).on('completed', (job: Job<EmailJobData> | undefined) => {
    logger.info('Email job completed', { jobId: job?.id });
  });

  (queue as any).on('failed', (job: Job<EmailJobData> | undefined, err: Error) => {
    logger.error('Email job failed', {
      jobId: job?.id,
      error: err.message,
    });
  });

  (queue as any).on('stalled', (job: Job<EmailJobData> | undefined) => {
    logger.warn('Email job stalled', { jobId: job?.id });
  });
}
