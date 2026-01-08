import { Worker, Job, WorkerOptions } from 'bullmq';
import { render } from '@react-email/components';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { sendEmail, hashEmail, getDefaultFromEmail } from '../services/email.js';
import { getEmailQueue, EmailJobData } from './email.queue.js';
import {
  PaymentSuccessEmail,
  PaymentFailedEmail,
  SubscriptionCreatedEmail,
  SubscriptionCancelledEmail,
  SubscriptionExpiringEmail,
  RefundIssuedEmail,
  TEMPLATES,
} from '../templates/emails/index.js';

/**
 * Email worker configuration
 * Processes email jobs from the queue with proper error handling and logging
 */

/**
 * Render email template based on template name
 */
async function renderTemplate(template: string, variables: Record<string, unknown>): Promise<string> {
  try {
    let emailHtml: string;

    switch (template) {
      case 'payment_success':
        emailHtml = render(
          PaymentSuccessEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            amount: (variables.amount as string) || '0.00',
            currency: (variables.currency as string) || 'USD',
            receiptUrl: (variables.receiptUrl as string) || '',
            orderDate: variables.orderDate as string | undefined,
          })
        );
        break;

      case 'payment_failed':
        emailHtml = render(
          PaymentFailedEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            retryDate: variables.retryDate as string | undefined,
            updatePaymentUrl: (variables.updatePaymentUrl as string) || '',
            errorMessage: variables.errorMessage as string | undefined,
          })
        );
        break;

      case 'subscription_created':
        emailHtml = render(
          SubscriptionCreatedEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            nextBillingDate: (variables.nextBillingDate as string) || '',
            amount: variables.amount as string | undefined,
            currency: variables.currency as string | undefined,
            manageUrl: variables.manageUrl as string | undefined,
          })
        );
        break;

      case 'subscription_cancelled':
        emailHtml = render(
          SubscriptionCancelledEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            accessUntil: (variables.accessUntil as string) || '',
            cancelledAt: variables.cancelledAt as string | undefined,
            reason: variables.reason as string | undefined,
          })
        );
        break;

      case 'subscription_expiring':
        emailHtml = render(
          SubscriptionExpiringEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            expiryDate: (variables.expiryDate as string) || '',
            daysUntilExpiry: (variables.daysUntilExpiry as number) || 3,
            renewUrl: (variables.renewUrl as string) || '',
          })
        );
        break;

      case 'refund_issued':
        emailHtml = render(
          RefundIssuedEmail({
            customerName: (variables.customerName as string) || 'Customer',
            productName: (variables.productName as string) || 'Product',
            refundAmount: (variables.refundAmount as string) || '0.00',
            currency: (variables.currency as string) || 'USD',
            refundDate: variables.refundDate as string | undefined,
            expectedTimeline: variables.expectedTimeline as string | undefined,
          })
        );
        break;

      default:
        throw new Error(`Unknown email template: ${template}`);
    }

    return emailHtml;
  } catch (error) {
    logger.error('Failed to render email template', {
      template,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    throw error;
  }
}

/**
 * Get project-specific email settings
 * This would typically query the database for project configuration
 */
async function getProjectEmailSettings(projectId?: string): Promise<{
  fromEmail: string;
  emailsEnabled: boolean;
  emailSettings: Record<string, boolean>;
}> {
  // TODO: Implement database query to get project settings
  // For now, return defaults
  return {
    fromEmail: getDefaultFromEmail(),
    emailsEnabled: true,
    emailSettings: {
      payment_success: true,
      payment_failed: true,
      subscription_created: true,
      subscription_renewed: false,
      subscription_cancelled: true,
      subscription_expiring: true,
      refund_issued: true,
    },
  };
}

/**
 * Log email to email_logs table
 */
async function logEmailToDatabase(params: {
  projectId?: string;
  customerId?: string;
  resendId?: string;
  template: string;
  toEmail: string;
  subject: string;
  status: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    // TODO: Implement database insert
    // await supabase.from('email_logs').insert({
    //   project_id: params.projectId,
    //   customer_id: params.customerId,
    //   resend_id: params.resendId,
    //   template: params.template,
    //   to_email: params.toEmail,
    //   subject: params.subject,
    //   status: params.status,
    //   metadata: params.metadata,
    //   sent_at: new Date().toISOString(),
    //   created_at: new Date().toISOString(),
    // });

    logger.info('Email logged to database', {
      template: params.template,
      to: hashEmail(params.toEmail),
      status: params.status,
    });
  } catch (error) {
    // Log error but don't fail the job
    logger.error('Failed to log email to database', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

/**
 * Process email job
 */
async function processEmailJob(job: Job<EmailJobData>): Promise<void> {
  const { template, to, variables, projectId, customerId, metadata } = job.data;

  logger.info('Processing email job', {
    jobId: job.id,
    template,
    to: hashEmail(to),
  });

  try {
    // Get project email settings
    const projectSettings = await getProjectEmailSettings(projectId);

    // Check if emails are enabled for this project
    if (!projectSettings.emailsEnabled) {
      logger.info('Emails disabled for project', { projectId });
      return;
    }

    // Check if this specific email type is enabled
    const emailEnabled = projectSettings.emailSettings[template] ?? true;
    if (!emailEnabled) {
      logger.info('Email type disabled for project', {
        projectId,
        template,
      });
      return;
    }

    // Render the email template
    const emailHtml = await renderTemplate(template, variables);
    const templateInfo = TEMPLATES[template as keyof typeof TEMPLATES];
    const subject = variables.subject as string
      ? (variables.subject as string)
      : templateInfo?.subject || 'Notification';

    // Send the email via Resend
    const result = await sendEmail({
      from: variables.fromEmail as string || projectSettings.fromEmail,
      to,
      subject,
      html: emailHtml,
      tags: [
        { name: 'template', value: template },
        { name: 'project_id', value: projectId || 'unknown' },
      ],
    });

    // Log the email to database
    await logEmailToDatabase({
      projectId,
      customerId,
      resendId: result.messageId,
      template,
      toEmail: to,
      subject,
      status: result.success ? 'sent' : 'failed',
      metadata: {
        ...metadata,
        jobId: job.id,
        error: result.error,
      },
    });

    if (!result.success) {
      throw new Error(result.error || 'Failed to send email');
    }

    logger.info('Email job completed successfully', {
      jobId: job.id,
      messageId: result.messageId,
      template,
      to: hashEmail(to),
    });
  } catch (error) {
    logger.error('Email job failed', {
      jobId: job.id,
      template,
      to: hashEmail(to),
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    // Check if this is a retryable error
    const isRetryable =
      error instanceof Error &&
      (error.message.includes('rate_limit') ||
        error.message.includes('timeout') ||
        error.message.includes('5') ||
        error.message.includes('temporary'));

    if (!isRetryable) {
      // Don't retry non-retryable errors (e.g., invalid email)
      throw new Error(`Non-retryable error: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }

    throw error;
  }
}

/**
 * Worker options
 */
const workerOptions: WorkerOptions = {
  connection: env.REDIS_URL
    ? {
        url: env.REDIS_URL,
      }
    : undefined,
  concurrency: 5, // Process up to 5 emails concurrently
  limiter: {
    max: 10, // Max 10 emails
    duration: 1000, // Per second (Resend rate limit)
  },
};

/**
 * Create email worker
 */
export function createEmailWorker(): Worker<EmailJobData> {
  const worker = new Worker<EmailJobData>('emails', processEmailJob, workerOptions);

  worker.on('completed', (job) => {
    logger.info('Email worker completed job', { jobId: job.id });
  });

  worker.on('failed', (job, err) => {
    logger.error('Email worker failed job', {
      jobId: job?.id,
      error: err.message,
      attemptsMade: job?.attemptsMade,
    });
  });

  worker.on('error', (err) => {
    logger.error('Email worker error', { error: err.message });
  });

  logger.info('Email worker started');

  return worker;
}

/**
 * Start the email worker
 */
export function startEmailWorker(): Worker<EmailJobData> {
  return createEmailWorker();
}

/**
 * Gracefully shutdown the worker
 */
export async function stopEmailWorker(worker: Worker<EmailJobData>): Promise<void> {
  await worker.close();
  logger.info('Email worker stopped');
}
