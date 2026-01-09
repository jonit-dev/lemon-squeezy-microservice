/**
 * Credits Worker - Processes credit expiry jobs
 *
 * Handles:
 * - Processing expired credits (removes expired subscription credits)
 * - Sending expiry warning emails (7 days before expiry)
 */

import { Worker, Job } from 'bullmq';
import { getRedisConnection } from './connection.js';
import { isMockMode } from '../config/env.js';
import { CreditExpiryJobData } from './credits.queue.js';
import { CreditService } from '../services/credits.js';
import { getSupabaseClient } from '../db/client.js';
import { addEmailJob } from './email.queue.js';
import { logger } from '../utils/logger.js';

// Worker instance
let creditsWorker: Worker<CreditExpiryJobData> | null = null;

/**
 * Process expired credits for all projects or a specific project
 */
async function processExpiredCredits(
  projectId?: string
): Promise<{ processed: number; expired: number }> {
  const db = getSupabaseClient();
  const creditService = new CreditService(db as any);

  let processed = 0;
  let totalExpired = 0;

  if (projectId) {
    // Process specific project
    const expired = await creditService.processExpiredCredits(projectId);
    processed = 1;
    totalExpired = expired;
  } else {
    // Get all projects with active credit pools (that have an expiry date)
    const { data: projects } = await (db as any)
      .from('credit_pools')
      .select('project_id')
      .eq('pool_type', 'subscription')
      .not('expires_at', 'is', null);

    if (projects && projects.length > 0) {
      // Get unique project IDs
      const projectIdSet = new Set<string>();
      for (const p of projects) {
        projectIdSet.add(String((p as any).project_id));
      }
      const uniqueProjectIds = Array.from(projectIdSet);

      for (const pid of uniqueProjectIds) {
        try {
          const expired = await creditService.processExpiredCredits(pid);
          totalExpired += expired;
          processed++;
        } catch (error) {
          logger.error({ error, projectId: pid }, 'Failed to process expired credits for project');
        }
      }
    }
  }

  return { processed, expired: totalExpired };
}

/**
 * Send expiry warning emails for credits expiring in 7 days
 */
async function sendExpiryWarnings(
  projectId?: string
): Promise<{ sent: number; failed: number }> {
  const db = getSupabaseClient();

  const now = new Date();
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const eightDaysFromNow = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);

  // Find pools expiring in ~7 days that haven't had a warning sent
  let query = (db as any)
    .from('credit_pools')
    .select(`
      id,
      project_id,
      customer_id,
      total_credits,
      used_credits,
      reserved_credits,
      expires_at,
      source_name,
      metadata
    `)
    .eq('pool_type', 'subscription')
    .gte('expires_at', sevenDaysFromNow.toISOString())
    .lt('expires_at', eightDaysFromNow.toISOString());

  if (projectId) {
    query = query.eq('project_id', projectId);
  }

  const { data: expiringPools, error } = await query as { data: any[] | null; error: any };

  if (error) {
    logger.error({ error }, 'Failed to fetch expiring credit pools');
    throw new Error(`Failed to fetch expiring pools: ${error.message}`);
  }

  if (!expiringPools || expiringPools.length === 0) {
    return { sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;

  for (const pool of expiringPools) {
    try {
      const remaining = pool.total_credits - pool.used_credits - pool.reserved_credits;

      // Skip if no credits remaining
      if (remaining <= 0) continue;

      // Check if warning already sent (stored in metadata)
      const metadata = (pool.metadata as Record<string, unknown>) || {};
      if (metadata.expiry_warning_sent) continue;

      // Get customer email
      const { data: customer } = await db
        .from('customers')
        .select('email, name')
        .eq('id', pool.customer_id)
        .single();

      if (!customer || !customer.email) {
        logger.warn({ poolId: pool.id, customerId: pool.customer_id }, 'No email for customer');
        continue;
      }

      // Get project for from email
      const { data: project } = await db
        .from('projects')
        .select('from_email, name')
        .eq('id', pool.project_id)
        .single();

      const expiresAt = new Date(pool.expires_at);
      const daysUntilExpiry = Math.ceil((expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

      // Queue expiry warning email
      await addEmailJob({
        template: 'credits_expiring',
        to: customer.email,
        variables: {
          customerName: customer.name || customer.email.split('@')[0],
          creditsRemaining: remaining,
          expiryDate: expiresAt.toLocaleDateString(),
          daysUntilExpiry,
          sourceName: pool.source_name || 'Subscription',
          fromEmail: project?.from_email,
        },
        projectId: pool.project_id,
        customerId: pool.customer_id,
        metadata: {
          poolId: pool.id,
          eventName: 'credits.expiring',
        },
      });

      // Mark warning as sent in pool metadata
      await (db as any)
        .from('credit_pools')
        .update({
          metadata: {
            ...metadata,
            expiry_warning_sent: true,
            expiry_warning_sent_at: now.toISOString(),
          },
        })
        .eq('id', pool.id);

      sent++;
      logger.info(
        { poolId: pool.id, customerId: pool.customer_id, remaining, daysUntilExpiry },
        'Credit expiry warning email queued'
      );
    } catch (error) {
      failed++;
      logger.error({ error, poolId: pool.id }, 'Failed to send expiry warning email');
    }
  }

  return { sent, failed };
}

/**
 * Process a credit expiry job
 */
async function processCreditExpiryJob(
  job: Job<CreditExpiryJobData>
): Promise<{ success: boolean; details: Record<string, unknown> }> {
  const { projectId, triggeredBy, jobType } = job.data;

  logger.info(
    { jobId: job.id, projectId, triggeredBy, jobType },
    'Processing credit expiry job'
  );

  try {
    if (jobType === 'process_expired') {
      const result = await processExpiredCredits(projectId);
      logger.info(
        { jobId: job.id, ...result },
        'Credit expiry processing completed'
      );
      return { success: true, details: result };
    } else if (jobType === 'send_warnings') {
      const result = await sendExpiryWarnings(projectId);
      logger.info(
        { jobId: job.id, ...result },
        'Credit expiry warnings completed'
      );
      return { success: true, details: result };
    } else {
      throw new Error(`Unknown job type: ${jobType}`);
    }
  } catch (error) {
    logger.error(
      { error, jobId: job.id, projectId, jobType },
      'Credit expiry job failed'
    );
    throw error;
  }
}

/**
 * Initialize the credits worker
 */
export function initializeCreditsWorker(): Worker<CreditExpiryJobData> | null {
  if (creditsWorker) {
    return creditsWorker;
  }

  if (isMockMode()) {
    logger.info('Skipping credits worker initialization in mock mode');
    return null;
  }

  const connection = getRedisConnection() as any;

  creditsWorker = new Worker<CreditExpiryJobData>(
    'credits-expiry',
    processCreditExpiryJob,
    {
      connection,
      concurrency: 1, // Process one at a time
      limiter: {
        max: 5, // Max 5 jobs per minute
        duration: 60000,
      },
    }
  );

  creditsWorker.on('completed', (job) => {
    logger.debug({ jobId: job.id }, 'Credits worker: Job completed');
  });

  creditsWorker.on('failed', (job, error) => {
    logger.error(
      { jobId: job?.id, error: error.message },
      'Credits worker: Job failed'
    );
  });

  creditsWorker.on('error', (error) => {
    logger.error({ error: error.message }, 'Credits worker error');
  });

  logger.info('Credits worker initialized');

  return creditsWorker;
}

/**
 * Close the credits worker
 */
export async function closeCreditsWorker(): Promise<void> {
  if (creditsWorker) {
    await creditsWorker.close();
    creditsWorker = null;
    logger.info('Credits worker closed');
  }
}

/**
 * Get the worker instance
 */
export function getCreditsWorker(): Worker<CreditExpiryJobData> | null {
  return creditsWorker;
}
