import { getSupabaseClient } from '../db/client.js';
import { createSignature } from '../utils/signature.js';
import { logger } from '../utils/logger.js';
import { WebhookDelivery } from '../types/database.js';

/**
 * Webhook delivery result
 */
export interface WebhookDeliveryResult {
  success: boolean;
  statusCode?: number;
  error?: string;
  shouldRetry: boolean;
}

/**
 * Deliver a webhook via HTTP POST
 * @param projectId - Project ID
 * @param webhookUrl - Target webhook URL
 * @param webhookSecret - Secret for signing the payload
 * @param eventType - Event type
 * @param payload - Payload to send
 * @returns Delivery result
 */
export async function deliverWebhook(
  _projectId: string,
  webhookUrl: string,
  webhookSecret: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<WebhookDeliveryResult> {
  const startTime = Date.now();

  try {
    // Create signature for the payload
    const signature = createSignature(payload, webhookSecret);

    // Send webhook
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-LemonPay-Signature': signature,
        'X-LemonPay-Event': eventType,
        'User-Agent': 'LemonPay/1.0',
      },
      body: JSON.stringify(payload),
    });

    const duration = Date.now() - startTime;
    logger.info('Webhook delivery to ' + webhookUrl + ' completed in ' + duration + 'ms with status ' + response.status);

    // Handle response status codes
    if (response.status >= 200 && response.status < 300) {
      // Success (2xx)
      return {
        success: true,
        statusCode: response.status,
        shouldRetry: false,
      };
    } else if (response.status >= 500) {
      // Server error (5xx) - should retry
      const errorText = await response.text().catch(() => 'Unknown error');
      return {
        success: false,
        statusCode: response.status,
        error: 'Server error: ' + errorText,
        shouldRetry: true,
      };
    } else if (response.status === 429) {
      // Rate limited - should retry
      return {
        success: false,
        statusCode: response.status,
        error: 'Rate limited by webhook endpoint',
        shouldRetry: true,
      };
    } else if (response.status === 408 || response.status === 429) {
      // Timeout or rate limit - should retry
      return {
        success: false,
        statusCode: response.status,
        error: 'Timeout or rate limit',
        shouldRetry: true,
      };
    } else {
      // Client error (4xx except 429) - don't retry
      const errorText = await response.text().catch(() => 'Unknown error');
      return {
        success: false,
        statusCode: response.status,
        error: 'Client error: ' + errorText,
        shouldRetry: false,
      };
    }
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    logger.error('Webhook delivery to ' + webhookUrl + ' failed after ' + duration + 'ms: ' + errorMessage);

    // Network errors should trigger a retry
    if (error instanceof TypeError && error.message.includes('fetch')) {
      return {
        success: false,
        error: 'Network error: ' + errorMessage,
        shouldRetry: true,
      };
    }

    // Other errors also retry
    return {
      success: false,
      error: errorMessage,
      shouldRetry: true,
    };
  }
}

/**
 * Handle successful webhook delivery
 * Updates the webhook delivery record in the database
 * @param idempotencyKey - Idempotency key for the delivery
 * @param statusCode - HTTP status code
 */
export async function handleDeliverySuccess(
  idempotencyKey: string,
  statusCode: number
): Promise<void> {
  const supabase = getSupabaseClient();

  const { error } = await (supabase
    .from('webhook_deliveries')
    .update({
      status: 'delivered',
      delivered_at: new Date().toISOString(),
      last_status_code: statusCode,
      last_error: null,
      next_retry_at: null,
    })
    .eq('idempotency_key', idempotencyKey) as any);

  if (error) {
    logger.error('Failed to update webhook delivery status: ' + error.message);
    throw error;
  }

  logger.info('Webhook delivery ' + idempotencyKey + ' marked as delivered');
}

/**
 * Handle failed webhook delivery
 * Increments the attempt count and updates error information
 * @param idempotencyKey - Idempotency key for the delivery
 * @param error - Error message
 * @param statusCode - HTTP status code (if available)
 */
export async function handleDeliveryFailure(
  idempotencyKey: string,
  error: string,
  statusCode: number
): Promise<void> {
  const supabase = getSupabaseClient();

  // First, get current delivery record to check attempt count
  const { data: delivery, error: fetchError } = await supabase
    .from('webhook_deliveries')
    .select('*')
    .eq('idempotency_key', idempotencyKey)
    .single();

  if (fetchError) {
    logger.error('Failed to fetch webhook delivery: ' + fetchError.message);
    throw fetchError;
  }

  const newAttempts = (delivery?.attempts || 0) + 1;
  const maxAttempts = delivery?.max_attempts || 5;

  if (newAttempts >= maxAttempts) {
    // Move to dead letter (permanent failure)
    await moveToDeadLetter(idempotencyKey, error);
    return;
  }

  // Calculate next retry time with exponential backoff
  // Attempt 1: +1 min, Attempt 2: +2 min, Attempt 3: +4 min, Attempt 4: +8 min
  const backoffMinutes = Math.pow(2, newAttempts - 1);
  const nextRetryAt = new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();

  // Update delivery record
  const { error: updateError } = await (supabase
    .from('webhook_deliveries')
    .update({
      attempts: newAttempts,
      last_error: error,
      last_status_code: statusCode || null,
      next_retry_at: nextRetryAt,
    })
    .eq('idempotency_key', idempotencyKey) as any);

  if (updateError) {
    logger.error('Failed to update webhook delivery failure: ' + updateError.message);
    throw updateError;
  }

  logger.info('Webhook delivery ' + idempotencyKey + ' marked as failed (attempt ' + newAttempts + '/' + maxAttempts + ')');
}

/**
 * Move webhook to dead letter queue
 * Marks the delivery as permanently failed after max retries
 * @param idempotencyKey - Idempotency key for the delivery
 * @param error - Final error message
 */
export async function moveToDeadLetter(
  idempotencyKey: string,
  error: string
): Promise<void> {
  const supabase = getSupabaseClient();

  const { error: updateError } = await (supabase
    .from('webhook_deliveries')
    .update({
      status: 'failed',
      last_error: error + ' (Max retries exceeded)',
      next_retry_at: null,
    })
    .eq('idempotency_key', idempotencyKey) as any);

  if (updateError) {
    logger.error('Failed to move webhook to dead letter: ' + updateError.message);
    throw updateError;
  }

  logger.error('Webhook delivery ' + idempotencyKey + ' moved to dead letter queue');
}

/**
 * Create a webhook delivery record in the database
 * Called when a webhook is first queued
 * @param projectId - Project ID
 * @param idempotencyKey - Idempotency key
 * @param eventType - Event type
 * @param payload - Webhook payload
 */
export async function createWebhookDeliveryRecord(
  projectId: string,
  idempotencyKey: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<WebhookDelivery> {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from('webhook_deliveries')
    .insert({
      project_id: projectId,
      idempotency_key: idempotencyKey,
      event_type: eventType,
      payload,
      status: 'pending',
      attempts: 0,
      max_attempts: 5,
      last_error: null,
      last_status_code: null,
      next_retry_at: null,
      delivered_at: null,
    })
    .select()
    .single();

  if (error) {
    logger.error('Failed to create webhook delivery record: ' + error.message);
    throw error;
  }

  logger.info('Webhook delivery record created for ' + idempotencyKey);
  return data;
}

/**
 * Queue a webhook for delivery
 * Creates a delivery record and adds it to the BullMQ queue
 * @param projectId - Project ID
 * @param eventType - Event type
 * @param payload - Webhook payload
 * @returns The delivery record
 */
export async function queueWebhookDelivery(
  projectId: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<WebhookDelivery> {
  const supabase = getSupabaseClient();

  // Get project details
  const { data: project, error: projectError } = await supabase
    .from('projects')
    .select('webhook_url, webhook_secret')
    .eq('id', projectId)
    .single();

  if (projectError || !project) {
    throw new Error('Project not found: ' + projectId);
  }

  if (!project.webhook_url) {
    logger.warn('Project ' + projectId + ' has no webhook URL configured');
    throw new Error('Project has no webhook URL configured');
  }

  // Generate idempotency key
  const idempotencyKey = 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(7);

  // Create delivery record
  const delivery = await createWebhookDeliveryRecord(
    projectId,
    idempotencyKey,
    eventType,
    payload
  );

  // Queue for delivery (will be picked up by worker)
  const { queueWebhookDelivery: addToQueue } = await import('../queue/webhook.queue.js');
  await addToQueue({
    projectId,
    eventType,
    payload,
    webhookUrl: project.webhook_url,
    webhookSecret: project.webhook_secret,
    idempotencyKey,
  });

  return delivery;
}
