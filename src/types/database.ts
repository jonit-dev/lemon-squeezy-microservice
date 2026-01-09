/**
 * Database types for Supabase/PostgreSQL
 * These types should align with the database schema defined in migrations
 */

export interface Database {
  from: (table: TableName) => any;
}

export type TableName =
  | 'projects'
  | 'api_keys'
  | 'products'
  | 'customers'
  | 'transactions'
  | 'subscriptions'
  | 'idempotency_keys'
  | 'webhook_deliveries'
  | 'email_logs'
  | 'audit_logs'
  | 'credit_pools'
  | 'credit_balances'
  | 'credit_transactions'
  | 'usage_records';

/**
 * Project table
 */
export interface Project {
  id: string;
  name: string;
  slug: string;
  webhook_url: string | null;
  webhook_secret: string;
  from_email: string | null;
  emails_enabled: boolean;
  email_settings: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * API Key table
 */
export interface ApiKey {
  id: string;
  project_id: string;
  key_hash: string;
  key_prefix: string;
  name: string | null;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

/**
 * Product table
 */
export interface Product {
  id: string;
  project_id: string;
  ls_product_id: string;
  ls_variant_id: string;
  name: string;
  type: 'subscription' | 'one_time' | 'credits';
  credits_amount: number | null;
  is_credits_pack: boolean;
  is_active: boolean;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * Customer table
 */
export interface Customer {
  id: string;
  project_id: string;
  external_id: string | null;
  ls_customer_id: string;
  email: string;
  name: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * Transaction table
 */
export interface Transaction {
  id: string;
  project_id: string;
  product_id: string | null;
  customer_id: string;
  ls_order_id: string;
  status: 'pending' | 'paid' | 'refunded' | 'failed';
  amount_cents: number;
  refunded_amount_cents: number;
  currency: string;
  receipt_url: string | null;
  ls_payload: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  refunded_at: string | null;
}

/**
 * Subscription table
 */
export interface Subscription {
  id: string;
  project_id: string;
  customer_id: string;
  product_id: string | null;
  ls_subscription_id: string;
  status: 'active' | 'paused' | 'cancelled' | 'expired' | 'past_due';
  ls_variant_id: string;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  paused_at: string | null;
  cancelled_at: string | null;
  trial_ends_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * Idempotency Key table
 */
export interface IdempotencyKey {
  id: string;
  key: string;
  event_type: string;
  result: Record<string, unknown>;
  created_at: string;
  expires_at: string;
}

/**
 * Webhook Delivery table
 */
export interface WebhookDelivery {
  id: string;
  project_id: string;
  idempotency_key: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  last_status_code: number | null;
  next_retry_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

/**
 * Email Log table
 */
export interface EmailLog {
  id: string;
  project_id: string;
  customer_id: string | null;
  resend_id: string | null;
  template: string;
  to_email: string;
  subject: string;
  status: 'queued' | 'sent' | 'delivered' | 'bounced' | 'failed';
  metadata: Record<string, unknown> | null;
  sent_at: string | null;
  created_at: string;
}

/**
 * Audit Log table
 */
export interface AuditLog {
  id: string;
  project_id: string;
  actor: string;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

/**
 * Tables type mapping
 */
export const Tables = {
  projects: 'projects' as const,
  api_keys: 'api_keys' as const,
  products: 'products' as const,
  customers: 'customers' as const,
  transactions: 'transactions' as const,
  subscriptions: 'subscriptions' as const,
  idempotency_keys: 'idempotency_keys' as const,
  webhook_deliveries: 'webhook_deliveries' as const,
  email_logs: 'email_logs' as const,
  audit_logs: 'audit_logs' as const,
  credit_pools: 'credit_pools' as const,
  credit_balances: 'credit_balances' as const,
  credit_transactions: 'credit_transactions' as const,
  usage_records: 'usage_records' as const,
} as const;
