import { addEmailJob, addDelayedEmailJob } from '../queue/email.queue.js';
import { logger } from '../utils/logger.js';
import { isValidEmail, hashEmail } from './email.js';

/**
 * Email notification triggers
 * Functions to trigger email notifications based on Lemon Squeezy webhook events
 */

/**
 * Lemon Squeezy webhook event types
 */
export interface LemonSqueezyWebhookEvent {
  meta: {
    event_name: string;
    custom_data?: Record<string, unknown>;
    test_mode?: boolean;
  };
  data: {
    id: string;
    type: string;
    attributes: Record<string, unknown>;
  };
}

/**
 * Project email settings interface
 */
interface ProjectEmailSettings {
  projectId: string;
  emailsEnabled: boolean;
  fromEmail?: string;
  emailSettings: {
    payment_success?: boolean;
    payment_failed?: boolean;
    subscription_created?: boolean;
    subscription_renewed?: boolean;
    subscription_cancelled?: boolean;
    subscription_expiring?: boolean;
    subscription_payment_success?: boolean;
    subscription_payment_refunded?: boolean;
    refund_issued?: boolean;
  };
}

/**
 * Get project email settings from database
 * TODO: Implement actual database query
 */
async function getProjectSettings(projectId: string): Promise<ProjectEmailSettings | null> {
  try {
    // TODO: Query database for project settings
    // const { data, error } = await supabase
    //   .from('projects')
    //   .select('id, emails_enabled, from_email, email_settings')
    //   .eq('id', projectId)
    //   .single();

    // For now, return default settings
    return {
      projectId,
      emailsEnabled: true,
      fromEmail: undefined,
      emailSettings: {
        payment_success: true,
        payment_failed: true,
        subscription_created: true,
        subscription_renewed: false,
        subscription_cancelled: true,
        subscription_expiring: true,
        subscription_payment_success: true,
        subscription_payment_refunded: true,
        refund_issued: true,
      },
    };
  } catch (error) {
    logger.error('Failed to get project settings', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return null;
  }
}

/**
 * Send payment success email
 * Triggered on order.completed event
 */
export async function sendPaymentSuccessEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.payment_success) {
      logger.info('Payment success email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = (attributes.first_order_item as Record<string, unknown>).product_name as string;
    const total = parseFloat(attributes.total as string) / 100; // Convert cents to decimal
    const currency = attributes.currency as string;
    const receiptUrl = attributes.first_order_item as string; // URL or extract from attributes

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'payment_success',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        amount: total.toFixed(2),
        currency,
        receiptUrl,
        orderDate: new Date(attributes.created_at as number).toLocaleDateString(),
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        orderId: data.id,
        eventName: 'order.completed',
      },
    });

    logger.info('Payment success email queued', {
      projectId,
      to: hashEmail(customerEmail),
      orderId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send payment success email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send payment failed email
 * Triggered on subscription.payment_failed event
 */
export async function sendPaymentFailedEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.payment_failed) {
      logger.info('Payment failed email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = attributes.product_name as string;
    const retryDate = attributes.retry_date ? new Date(attributes.retry_date as number).toLocaleDateString() : undefined;

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'payment_failed',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        retryDate,
        updatePaymentUrl: `${(attributes.urls as Record<string, unknown>)?.update_payment_method || '#'}`,
        errorMessage: attributes.error_message as string | undefined,
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        subscriptionId: data.id,
        eventName: 'subscription.payment_failed',
      },
    });

    logger.info('Payment failed email queued', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send payment failed email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send subscription created email
 * Triggered on subscription.created event
 */
export async function sendSubscriptionCreatedEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.subscription_created) {
      logger.info('Subscription created email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = attributes.product_name as string;
    const nextBillingDate = new Date(
      attributes.renews_at as string
    ).toLocaleDateString();
    const total = parseFloat((attributes.first_subscription_payment as Record<string, unknown>)?.total as string || '0') / 100;
    const currency = attributes.currency as string;

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'subscription_created',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        nextBillingDate,
        amount: total.toFixed(2),
        currency,
        manageUrl: `${(attributes.urls as Record<string, unknown>)?.customer_portal || '#'}`,
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        subscriptionId: data.id,
        eventName: 'subscription.created',
      },
    });

    logger.info('Subscription created email queued', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send subscription created email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send subscription cancelled email
 * Triggered on subscription.cancelled event
 */
export async function sendSubscriptionCancelledEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.subscription_cancelled) {
      logger.info('Subscription cancelled email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = attributes.product_name as string;
    const endsAt = new Date(attributes.ends_at as string).toLocaleDateString();
    const cancelledAt = new Date(attributes.cancelled_at as number).toLocaleDateString();

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'subscription_cancelled',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        accessUntil: endsAt,
        cancelledAt,
        reason: attributes.cancellation_reason as string | undefined,
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        subscriptionId: data.id,
        eventName: 'subscription.cancelled',
      },
    });

    logger.info('Subscription cancelled email queued', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send subscription cancelled email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send subscription expiring email
 * Triggered 3 days before subscription expiry
 */
export async function sendSubscriptionExpiringEmail(
  subscriptionId: string,
  projectId: string,
  subscriptionData: {
    customerEmail: string;
    customerName?: string;
    productName: string;
    expiryDate: string;
    daysUntilExpiry: number;
    renewUrl: string;
  }
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.subscription_expiring) {
      logger.info('Subscription expiring email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { customerEmail, customerName, productName, expiryDate, daysUntilExpiry, renewUrl } = subscriptionData;

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    // Calculate delay for 3 days before expiry
    const expiryDateObj = new Date(expiryDate);
    const warningDate = new Date(expiryDateObj.getTime() - 3 * 24 * 60 * 60 * 1000); // 3 days before
    const now = new Date();
    const delay = Math.max(0, warningDate.getTime() - now.getTime());

    await addDelayedEmailJob(
      {
        template: 'subscription_expiring',
        to: customerEmail,
        variables: {
          customerName: customerName || customerEmail.split('@')[0],
          productName,
          expiryDate: expiryDateObj.toLocaleDateString(),
          daysUntilExpiry,
          renewUrl,
          fromEmail: settings.fromEmail,
        },
        projectId,
        metadata: {
          subscriptionId,
          eventName: 'subscription.expiring',
        },
      },
      delay
    );

    logger.info('Subscription expiring email scheduled', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId,
      scheduledFor: new Date(now.getTime() + delay).toISOString(),
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send subscription expiring email', {
      projectId,
      subscriptionId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send subscription payment success email
 * Triggered on subscription.payment_success event
 */
export async function sendSubscriptionPaymentSuccessEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.subscription_payment_success) {
      logger.info('Subscription payment success email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = attributes.product_name as string;
    const nextBillingDate = attributes.renews_at
      ? new Date(attributes.renews_at as string).toLocaleDateString()
      : undefined;
    const total = attributes.first_subscription_item
      ? parseFloat((attributes.first_subscription_item as Record<string, unknown>).price as string) / 100
      : 0;
    const currency = (attributes.currency as string) || 'USD';

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'subscription_payment_success',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        amount: total.toFixed(2),
        currency,
        nextBillingDate,
        manageUrl: `${(attributes.urls as Record<string, unknown>)?.customer_portal || '#'}`,
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        subscriptionId: data.id,
        eventName: 'subscription.payment_success',
      },
    });

    logger.info('Subscription payment success email queued', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send subscription payment success email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send subscription payment refunded email
 * Triggered on subscription.payment_refunded event
 */
export async function sendSubscriptionPaymentRefundedEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.subscription_payment_refunded) {
      logger.info('Subscription payment refunded email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = attributes.product_name as string;
    const refundAmount = attributes.first_subscription_item
      ? parseFloat((attributes.first_subscription_item as Record<string, unknown>).price as string) / 100
      : 0;
    const currency = (attributes.currency as string) || 'USD';

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'subscription_payment_refunded',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        refundAmount: refundAmount.toFixed(2),
        currency,
        refundDate: new Date().toLocaleDateString(),
        expectedTimeline: '5-10 business days',
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        subscriptionId: data.id,
        eventName: 'subscription.payment_refunded',
      },
    });

    logger.info('Subscription payment refunded email queued', {
      projectId,
      to: hashEmail(customerEmail),
      subscriptionId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send subscription payment refunded email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Send refund issued email
 * Triggered on order.refunded event
 */
export async function sendRefundIssuedEmail(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const settings = await getProjectSettings(projectId);
    if (!settings || !settings.emailsEnabled || !settings.emailSettings.refund_issued) {
      logger.info('Refund issued email disabled for project', { projectId });
      return { success: false, message: 'Email disabled for project' };
    }

    const { data } = event;
    const attributes = data.attributes as Record<string, unknown>;

    const customerEmail = attributes.user_email as string;
    const customerName = (attributes.user_name as string) || customerEmail.split('@')[0];
    const productName = (attributes.first_order_item as Record<string, unknown>).product_name as string;
    const refundAmount = parseFloat(attributes.total as string) / 100; // Convert cents to decimal
    const currency = attributes.currency as string;
    const refundedAt = new Date(attributes.refunded_at as number).toLocaleDateString();

    if (!customerEmail || !isValidEmail(customerEmail)) {
      throw new Error('Invalid customer email');
    }

    await addEmailJob({
      template: 'refund_issued',
      to: customerEmail,
      variables: {
        customerName,
        productName,
        refundAmount: refundAmount.toFixed(2),
        currency,
        refundDate: refundedAt,
        expectedTimeline: '5-10 business days',
        fromEmail: settings.fromEmail,
      },
      projectId,
      customerId: attributes.customer_id as string,
      metadata: {
        orderId: data.id,
        eventName: 'order.refunded',
      },
    });

    logger.info('Refund issued email queued', {
      projectId,
      to: hashEmail(customerEmail),
      orderId: data.id,
    });

    return { success: true };
  } catch (error) {
    logger.error('Failed to send refund issued email', {
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}

/**
 * Route webhook events to appropriate email notification functions
 */
export async function handleWebhookEmailNotification(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  const eventName = event.meta.event_name;

  try {
    switch (eventName) {
      case 'order.created':
        // Don't send email on order creation, only on completion
        return { success: false, message: 'No email for order.created' };

      case 'order.completed':
        return await sendPaymentSuccessEmail(event, projectId);

      case 'subscription.created':
        return await sendSubscriptionCreatedEmail(event, projectId);

      case 'subscription.updated':
        // Handle subscription updates (e.g., plan changes)
        return { success: false, message: 'No email for subscription.updated' };

      case 'subscription.cancelled':
        return await sendSubscriptionCancelledEmail(event, projectId);

      case 'subscription.payment_failed':
        return await sendPaymentFailedEmail(event, projectId);

      case 'subscription.payment_success':
        return await sendSubscriptionPaymentSuccessEmail(event, projectId);

      case 'subscription.payment_refunded':
        return await sendSubscriptionPaymentRefundedEmail(event, projectId);

      case 'subscription.paused':
        // Could add a subscription paused email in the future
        return { success: false, message: 'No email for subscription.paused' };

      case 'subscription.resumed':
        // Could add a subscription resumed email in the future
        return { success: false, message: 'No email for subscription.resumed' };

      case 'subscription.unpaused':
        // Could add a subscription unpaused email in the future
        return { success: false, message: 'No email for subscription.unpaused' };

      case 'subscription.expired':
        // Could add a subscription expired email in the future
        return { success: false, message: 'No email for subscription.expired' };

      case 'order.refunded':
        return await sendRefundIssuedEmail(event, projectId);

      default:
        logger.info('No email handler for webhook event', { eventName });
        return { success: false, message: `No email handler for ${eventName}` };
    }
  } catch (error) {
    logger.error('Failed to handle webhook email notification', {
      eventName,
      projectId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
  }
}
