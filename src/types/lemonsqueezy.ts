/**
 * Lemon Squeezy webhook event types
 */
export type LSEventType =
  | 'order.created'
  | 'order.updated'
  | 'order.completed'
  | 'order.refunded'
  | 'subscription.created'
  | 'subscription.updated'
  | 'subscription.cancelled'
  | 'subscription.expired'
  | 'subscription.paused'
  | 'subscription.resumed'
  | 'subscription.unpaused'
  | 'subscription.renewed'
  | 'subscription.payment_failed'
  | 'subscription.payment_recovered'
  | 'subscription.payment_success'
  | 'subscription.payment_refunded';

/**
 * Lemon Squeezy webhook payload structure
 */
export interface LSWebhookPayload {
  meta: {
    event_id: string;
    event_name?: string;
    custom_data?: Record<string, unknown>;
    test_mode: boolean;
  };
  data: {
    type: string;
    id: string;
    attributes: LSOrderAttributes | LSSubscriptionAttributes;
    relationships?: {
      order?: { data: { id: string; type: string } };
      'first-subscription-item'?: { data: { id: string; type: string } };
    };
  } & Record<string, unknown>;
}

/**
 * Lemon Squeezy order attributes
 */
export interface LSOrderAttributes {
  first_order_item: {
    id: string;
    product_id: string;
    variant_id: string;
    price: number;
    quantity: number;
  };
  identifier: string;
  user_id: string;
  user_name: string;
  user_email: string;
  currency: string;
  subtotal: number;
  discount_total: number;
  tax: number;
  total: number;
  status: string;
  status_formatted: string;
  refunded: boolean;
  refunded_at: string | null;
  created_at: string;
  updated_at: string;
  test_mode: boolean;
}

/**
 * Lemon Squeezy subscription attributes
 */
export interface LSSubscriptionAttributes {
  id?: number;
  customer_id: number;
  order_id: number;
  product_id: number;
  variant_id: number;
  product_name: string;
  variant_name: string;
  user_id: number;
  user_name: string;
  user_email: string;
  status: string;
  status_formatted: string;
  card_brand: string;
  card_last_four: string;
  pause: {
    renew_at: string | null;
    resumes_at: string | null;
  };
  cancelled: boolean;
  cancellation_reason: string | null;
  trial_ends_at: string | null;
  billing_anchor: number | null;
  renews_at: string | null;
  ends_at: string | null;
  first_subscription_item: {
    id: number;
    subscription_id: number;
    price_id: number;
    quantity: number;
    price: number;
    setup_fee: number;
    is_usage_based: boolean;
  };
  urls: {
    update_payment_method: string;
    customer_portal: string;
  };
  created_at: string;
  updated_at: string;
  test_mode: boolean;
}

/**
 * Processed webhook event for internal routing
 */
export interface ProcessedWebhookEvent {
  id: string;
  type: LSEventType;
  testMode: boolean;
  customerId: string;
  customerEmail: string;
  customerName: string;
  productId?: string;
  variantId?: string;
  subscriptionId?: string;
  orderId?: string;
  data: LSOrderAttributes | LSSubscriptionAttributes;
  customData?: Record<string, unknown>;
}

/**
 * Customer data extracted from webhook
 */
export interface WebhookCustomerData {
  id: string; // Internal customer UUID
  lsCustomerId: string;
  email: string;
  name: string;
  externalId?: string; // From custom_data.customer_id
  metadata?: Record<string, unknown>;
}

/**
 * Subscription data for database
 */
export interface SubscriptionData {
  lsSubscriptionId: string;
  status: 'active' | 'paused' | 'cancelled' | 'expired' | 'past_due' | 'trialing';
  lsVariantId: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  pausedAt?: Date;
  cancelledAt?: Date;
  trialEndsAt?: Date;
  billingAnchor?: number;
  cardBrand?: string;
  cardLastFour?: string;
  renewsAt?: Date;
  metadata?: Record<string, unknown>;
}

/**
 * Transaction data for database
 */
export interface TransactionData {
  lsOrderId: string;
  status: 'pending' | 'paid' | 'refunded' | 'failed';
  amountCents: number;
  refundedAmountCents: number;
  currency: string;
  receiptUrl?: string;
  metadata?: Record<string, unknown>;
}
