import { Resend } from 'resend';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Email service using Resend
 * Handles sending transactional emails with proper error handling and retry logic
 */

export interface EmailParams {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  tags?: Array<{ name: string; value: string }>;
}

export interface TransactionalEmailParams {
  template: string;
  to: string;
  variables: Record<string, unknown>;
  projectId?: string;
}

/**
 * Initialize Resend client
 */
const resend = new Resend(env.RESEND_API_KEY || '');

/**
 * Send an email with proper error handling and logging
 */
export async function sendEmail(params: EmailParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    // Validate required fields
    if (!params.to || !params.subject || !params.html) {
      throw new Error('Missing required email fields: to, subject, or html');
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(params.to)) {
      throw new Error(`Invalid email address: ${params.to}`);
    }

    logger.info('Sending email', {
      to: hashEmail(params.to),
      subject: params.subject,
      template: params.tags?.find(t => t.name === 'template')?.value,
    });

    const response = await resend.emails.send({
      from: params.from,
      to: params.to,
      subject: params.subject,
      html: params.html,
      replyTo: params.replyTo,
      tags: params.tags,
    });

    if (response.error) {
      throw new Error(`Resend API error: ${response.error.message}`);
    }

    const messageId = response.data?.id;

    logger.info('Email sent successfully', {
      messageId,
      to: hashEmail(params.to),
    });

    return {
      success: true,
      messageId,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Failed to send email', {
      error: errorMessage,
      to: hashEmail(params.to),
      subject: params.subject,
    });

    // Determine if this is a retryable error
    const isRetryable = errorMessage.includes('rate_limit') ||
                       errorMessage.includes('timeout') ||
                       errorMessage.includes('5') ||
                       errorMessage.includes('temporary');

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Send a transactional email using a template
 * This function queues the email for processing by the email worker
 */
export async function sendTransactional(
  params: TransactionalEmailParams
): Promise<{ success: boolean; queued?: boolean; error?: string }> {
  try {
    // Validate required fields
    if (!params.template || !params.to) {
      throw new Error('Missing required fields: template or to');
    }

    // Import here to avoid circular dependency
    const { addEmailJob } = await import('../queue/email.queue.js');

    await addEmailJob({
      template: params.template,
      to: params.to,
      variables: params.variables,
      projectId: params.projectId,
    });

    logger.info('Transactional email queued', {
      template: params.template,
      to: hashEmail(params.to),
    });

    return {
      success: true,
      queued: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Failed to queue transactional email', {
      error: errorMessage,
      template: params.template,
      to: hashEmail(params.to),
    });

    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Validate if an email address is properly formatted
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Hash email for logging (PII protection)
 * Only shows first 3 chars and domain
 */
export function hashEmail(email: string): string {
  if (!email || !isValidEmail(email)) {
    return 'invalid';
  }

  const [localPart, domain] = email.split('@');
  const visibleChars = Math.min(3, localPart.length);
  const maskedPart = localPart.slice(0, visibleChars) + '***';

  return `${maskedPart}@${domain}`;
}

/**
 * Check if Resend is properly configured
 */
export function isResendConfigured(): boolean {
  return !!env.RESEND_API_KEY;
}

/**
 * Get default from email if project doesn't have one
 */
export function getDefaultFromEmail(): string {
  return env.DEFAULT_FROM_EMAIL || 'noreply@lemonpay.app';
}

/**
 * Extract domain from email for validation
 */
export function extractDomain(email: string): string | null {
  if (!isValidEmail(email)) {
    return null;
  }

  const [, domain] = email.split('@');
  return domain || null;
}
