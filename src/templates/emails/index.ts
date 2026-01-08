/**
 * Email templates registry
 * Centralizes all email template components for easy access
 */

export { EmailLayout } from './layout';
export { default as PaymentSuccessEmail } from './payment-success';
export { default as PaymentFailedEmail } from './payment-failed';
export { default as SubscriptionCreatedEmail } from './subscription-created';
export { default as SubscriptionCancelledEmail } from './subscription-cancelled';
export { default as SubscriptionExpiringEmail } from './subscription-expiring';
export { default as RefundIssuedEmail } from './refund-issued';

/**
 * Template type mapping
 */
export type EmailTemplate =
  | 'payment_success'
  | 'payment_failed'
  | 'subscription_created'
  | 'subscription_cancelled'
  | 'subscription_expiring'
  | 'refund_issued';

/**
 * Template metadata for logging and routing
 */
export const TEMPLATES: Record<
  EmailTemplate,
  { subject: string; description: string }
> = {
  payment_success: {
    subject: 'Payment Successful',
    description: 'Sent when a payment is successfully completed',
  },
  payment_failed: {
    subject: 'Payment Failed',
    description: 'Sent when a subscription payment fails',
  },
  subscription_created: {
    subject: 'Subscription Activated',
    description: 'Sent when a new subscription is created',
  },
  subscription_cancelled: {
    subject: 'Subscription Cancelled',
    description: 'Sent when a subscription is cancelled',
  },
  subscription_expiring: {
    subject: 'Subscription Expiring Soon',
    description: 'Sent 3 days before subscription expires',
  },
  refund_issued: {
    subject: 'Refund Issued',
    description: 'Sent when a refund is processed',
  },
};
