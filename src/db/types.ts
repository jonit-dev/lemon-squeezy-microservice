/**
 * Database Types for LemonPay Microservice
 *
 * This file contains TypeScript types matching the Supabase database schema.
 * These types are auto-generated from the migration file and should be kept in sync.
 */

// ============================================================================
// Common Types
// ============================================================================

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      projects: {
        Row: Project;
        Insert: ProjectInsert;
        Update: ProjectUpdate;
        Relationships: [
          { foreignKeyName: 'api_keys_project_id_fkey'; columns: ['project_id']; referencedRelation: 'api_keys' },
          { foreignKeyName: 'products_project_id_fkey'; columns: ['project_id']; referencedRelation: 'products' },
          { foreignKeyName: 'customers_project_id_fkey'; columns: ['project_id']; referencedRelation: 'customers' },
          { foreignKeyName: 'transactions_project_id_fkey'; columns: ['project_id']; referencedRelation: 'transactions' },
          { foreignKeyName: 'subscriptions_project_id_fkey'; columns: ['project_id']; referencedRelation: 'subscriptions' },
          { foreignKeyName: 'webhook_deliveries_project_id_fkey'; columns: ['project_id']; referencedRelation: 'webhook_deliveries' },
          { foreignKeyName: 'email_logs_project_id_fkey'; columns: ['project_id']; referencedRelation: 'email_logs' },
          { foreignKeyName: 'audit_logs_project_id_fkey'; columns: ['project_id']; referencedRelation: 'audit_logs' }
        ];
      };
      api_keys: {
        Row: ApiKey;
        Insert: ApiKeyInsert;
        Update: ApiKeyUpdate;
        Relationships: [
          { foreignKeyName: 'api_keys_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' }
        ];
      };
      products: {
        Row: Product;
        Insert: ProductInsert;
        Update: ProductUpdate;
        Relationships: [
          { foreignKeyName: 'products_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' }
        ];
      };
      customers: {
        Row: Customer;
        Insert: CustomerInsert;
        Update: CustomerUpdate;
        Relationships: [
          { foreignKeyName: 'customers_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' }
        ];
      };
      transactions: {
        Row: Transaction;
        Insert: TransactionInsert;
        Update: TransactionUpdate;
        Relationships: [
          { foreignKeyName: 'transactions_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'transactions_product_id_fkey'; columns: ['product_id']; referencedRelation: 'products' },
          { foreignKeyName: 'transactions_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' }
        ];
      };
      subscriptions: {
        Row: Subscription;
        Insert: SubscriptionInsert;
        Update: SubscriptionUpdate;
        Relationships: [
          { foreignKeyName: 'subscriptions_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'subscriptions_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' },
          { foreignKeyName: 'subscriptions_product_id_fkey'; columns: ['product_id']; referencedRelation: 'products' }
        ];
      };
      idempotency_keys: {
        Row: IdempotencyKey;
        Insert: IdempotencyKeyInsert;
        Update: IdempotencyKeyUpdate;
        Relationships: [];
      };
      webhook_deliveries: {
        Row: WebhookDelivery;
        Insert: WebhookDeliveryInsert;
        Update: WebhookDeliveryUpdate;
        Relationships: [
          { foreignKeyName: 'webhook_deliveries_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'webhook_deliveries_idempotency_key_fkey'; columns: ['idempotency_key']; referencedRelation: 'idempotency_keys' }
        ];
      };
      email_logs: {
        Row: EmailLog;
        Insert: EmailLogInsert;
        Update: EmailLogUpdate;
        Relationships: [
          { foreignKeyName: 'email_logs_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'email_logs_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' }
        ];
      };
      audit_logs: {
        Row: AuditLog;
        Insert: AuditLogInsert;
        Update: AuditLogUpdate;
        Relationships: [
          { foreignKeyName: 'audit_logs_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' }
        ];
      };
      credit_pools: {
        Row: CreditPool;
        Insert: CreditPoolInsert;
        Update: CreditPoolUpdate;
        Relationships: [
          { foreignKeyName: 'credit_pools_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'credit_pools_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' }
        ];
      };
      credit_balances: {
        Row: CreditBalance;
        Insert: CreditBalanceInsert;
        Update: CreditBalanceUpdate;
        Relationships: [
          { foreignKeyName: 'credit_balances_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'credit_balances_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' }
        ];
      };
      credit_transactions: {
        Row: CreditTransaction;
        Insert: CreditTransactionInsert;
        Update: CreditTransactionUpdate;
        Relationships: [
          { foreignKeyName: 'credit_transactions_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'credit_transactions_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' },
          { foreignKeyName: 'credit_transactions_pool_id_fkey'; columns: ['pool_id']; referencedRelation: 'credit_pools' }
        ];
      };
      usage_records: {
        Row: UsageRecord;
        Insert: UsageRecordInsert;
        Update: UsageRecordUpdate;
        Relationships: [
          { foreignKeyName: 'usage_records_project_id_fkey'; columns: ['project_id']; referencedRelation: 'projects' },
          { foreignKeyName: 'usage_records_customer_id_fkey'; columns: ['customer_id']; referencedRelation: 'customers' },
          { foreignKeyName: 'usage_records_subscription_id_fkey'; columns: ['subscription_id']; referencedRelation: 'subscriptions' }
        ];
      };
    };
    Views: {
      active_subscriptions_vw: {
        Row: ActiveSubscriptionView;
        Relationships: [];
      };
      recent_transactions_vw: {
        Row: RecentTransactionView;
        Relationships: [];
      };
      webhook_delivery_stats_vw: {
        Row: WebhookDeliveryStatsView;
        Relationships: [];
      };
    };
    Functions: {
      cleanup_expired_idempotency_keys: {
        Args: { readonly: [] };
        Returns: undefined;
      };
      update_updated_at_column: {
        Args: { readonly: [] };
        Returns: undefined;
      };
    };
    Enums: {
      transaction_status: 'pending' | 'paid' | 'refunded' | 'failed';
      subscription_status: 'active' | 'past_due' | 'cancelled' | 'unpaid' | 'paused' | 'trialing' | 'expired';
      product_type: 'one_time' | 'subscription';
      webhook_delivery_status: 'pending' | 'delivered' | 'failed' | 'retrying';
      email_log_status: 'pending' | 'sent' | 'delivered' | 'bounced' | 'failed';
    };
  };
};

// ============================================================================
// Table Types
// ============================================================================

export interface Project {
  id: string;
  name: string;
  slug: string;
  webhook_url: string | null;
  webhook_secret: string | null;
  from_email: string | null;
  emails_enabled: boolean;
  email_settings: Json;
  metadata: Json;
  created_at: string;
}

export type ProjectInsert = Omit<Project, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type ProjectUpdate = Partial<ProjectInsert>;

export interface ApiKey {
  id: string;
  project_id: string;
  key_hash: string;
  key_prefix: string;
  name: string;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export type ApiKeyInsert = Omit<ApiKey, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type ApiKeyUpdate = Partial<ApiKeyInsert>;

export interface Product {
  id: string;
  project_id: string;
  ls_product_id: string;
  ls_variant_id: string;
  name: string;
  type: 'one_time' | 'subscription';
  credits_amount: number;
  is_active: boolean;
  metadata: Json;
  created_at: string;
}

export type ProductInsert = Omit<Product, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type ProductUpdate = Partial<ProductInsert>;

export interface Customer {
  id: string;
  project_id: string;
  external_id: string | null;
  ls_customer_id: string;
  email: string;
  name: string | null;
  metadata: Json;
  created_at: string;
  updated_at: string;
}

export type CustomerInsert = Omit<Customer, 'id' | 'created_at' | 'updated_at'> & {
  id?: string;
  created_at?: string;
  updated_at?: string;
};

export type CustomerUpdate = Partial<CustomerInsert>;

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
  ls_payload: Json;
  metadata: Json;
  created_at: string;
  refunded_at: string | null;
}

export type TransactionInsert = Omit<Transaction, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type TransactionUpdate = Partial<TransactionInsert>;

export interface Subscription {
  id: string;
  project_id: string;
  customer_id: string;
  product_id: string | null;
  ls_subscription_id: string;
  status: 'active' | 'past_due' | 'cancelled' | 'unpaid' | 'paused' | 'trialing' | 'expired';
  ls_variant_id: string;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  paused_at: string | null;
  cancelled_at: string | null;
  trial_ends_at: string | null;
  billing_anchor: number | null;
  card_brand: string | null;
  card_last_four: string | null;
  renews_at: string | null;
  created_at: string;
  updated_at: string;
}

export type SubscriptionInsert = Omit<Subscription, 'id' | 'created_at' | 'updated_at'> & {
  id?: string;
  created_at?: string;
  updated_at?: string;
};

export type SubscriptionUpdate = Partial<SubscriptionInsert>;

export interface IdempotencyKey {
  id: string;
  key: string;
  event_type: string;
  result: Json | null;
  created_at: string;
  expires_at: string;
}

export type IdempotencyKeyInsert = Omit<IdempotencyKey, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type IdempotencyKeyUpdate = Partial<IdempotencyKeyInsert>;

export interface WebhookDelivery {
  id: string;
  project_id: string;
  idempotency_key: string | null;
  event_type: string;
  payload: Json;
  status: 'pending' | 'delivered' | 'failed' | 'retrying';
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  last_status_code: number | null;
  next_retry_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export type WebhookDeliveryInsert = Omit<WebhookDelivery, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type WebhookDeliveryUpdate = Partial<WebhookDeliveryInsert>;

export interface EmailLog {
  id: string;
  project_id: string;
  customer_id: string | null;
  resend_id: string | null;
  template: string;
  to_email: string;
  subject: string;
  status: 'pending' | 'sent' | 'delivered' | 'bounced' | 'failed';
  metadata: Json;
  sent_at: string | null;
  created_at: string;
}

export type EmailLogInsert = Omit<EmailLog, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type EmailLogUpdate = Partial<EmailLogInsert>;

export interface AuditLog {
  id: string;
  project_id: string;
  actor: string;
  action: string;
  resource_type: string;
  resource_id: string;
  before_state: Json | null;
  after_state: Json | null;
  ip_address: string | null;
  created_at: string;
}

export type AuditLogInsert = Omit<AuditLog, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type AuditLogUpdate = Partial<AuditLogInsert>;

// ============================================================================
// View Types
// ============================================================================

export interface ActiveSubscriptionView {
  id: string;
  project_id: string;
  ls_subscription_id: string;
  status: 'active' | 'past_due' | 'cancelled' | 'unpaid' | 'paused' | 'trialing' | 'expired';
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  customer_id: string;
  customer_email: string;
  customer_name: string | null;
  customer_external_id: string | null;
  product_id: string | null;
  product_name: string | null;
  product_type: 'one_time' | 'subscription' | null;
  credits_amount: number | null;
}

export interface RecentTransactionView {
  id: string;
  project_id: string;
  ls_order_id: string;
  status: 'pending' | 'paid' | 'refunded' | 'failed';
  amount_cents: number;
  currency: string;
  created_at: string;
  customer_id: string;
  customer_email: string;
  customer_name: string | null;
  customer_external_id: string | null;
  product_name: string | null;
  product_type: 'one_time' | 'subscription' | null;
  credits_amount: number | null;
}

export interface WebhookDeliveryStatsView {
  project_id: string;
  event_type: string;
  status: 'pending' | 'delivered' | 'failed' | 'retrying';
  count: number;
  last_created_at: string;
}

// ============================================================================
// Utility Types
// ============================================================================

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
export type TablesInsert<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Update'];

export type Views<T extends keyof Database['public']['Views']> = Database['public']['Views'][T]['Row'];

export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T];

// ============================================================================
// Supabase Client Types
// ============================================================================

import { SupabaseClient } from '@supabase/supabase-js';

export type DatabaseClient = SupabaseClient<Database>;

// ============================================================================
// Row Level Security Types
// ============================================================================

export interface JwtClaims {
  api_key_hash?: string;
  role: 'service_role' | 'authenticated';
}

// ============================================================================
// Common Query Types
// ============================================================================

export interface PaginationParams {
  limit?: number;
  offset?: number;
}

export interface SortingParams {
  column: string;
  ascending?: boolean;
}

export interface FilterParams {
  column: string;
  operator: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike' | 'in' | 'is';
  value: unknown;
}

export interface QueryParams extends PaginationParams {
  sort?: SortingParams;
  filters?: FilterParams[];
}

// ============================================================================
// Webhook Event Types
// ============================================================================

export type LemonSqueezyEventType =
  | 'order_created'
  | 'order_updated'
  | 'order_refunded'
  | 'order_cancelled'
  | 'subscription_created'
  | 'subscription_updated'
  | 'subscription_cancelled'
  | 'subscription_paused'
  | 'subscription_resumed'
  | 'subscription_unpaused'
  | 'subscription_expired'
  | 'subscription_renewed'
  | 'subscription_payment_success'
  | 'subscription_payment_failed'
  | 'subscription_payment_recovered'
  | 'subscription_payment_refunded';

export interface LemonSqueezyWebhookPayload {
  meta: {
    event_id: string;
    custom_data: Record<string, unknown>;
    test_mode: boolean;
  };
  data: {
    type: string;
    id: string;
    attributes: Record<string, unknown>;
    relationships: Record<string, unknown>;
  };
}

// ============================================================================
// API Response Types
// ============================================================================

export interface ApiResponse<T> {
  data: T;
  error: null;
}

export interface ApiError {
  data: null;
  error: {
    message: string;
    code?: string;
    details?: unknown;
  };
}

export type ApiResult<T> = ApiResponse<T> | ApiError;

// ============================================================================
// Credit System Types (PRD-002: Dual-Pool Credit System)
// ============================================================================

/**
 * Credit pool type - subscription credits may expire, purchased credits never expire
 */
export type CreditPoolType = 'subscription' | 'purchased';

/**
 * Credit transaction types
 */
export type CreditTransactionType =
  | 'grant'
  | 'consume'
  | 'refund'
  | 'expire'
  | 'adjustment'
  | 'purchase';

/**
 * Credit source types
 */
export type CreditSourceType =
  | 'subscription_created'
  | 'subscription_renewal'
  | 'credit_pack'
  | 'api'
  | 'admin'
  | 'expiry'
  | 'refund';

/**
 * Credit pool - individual pool of credits (subscription or purchased)
 */
export interface CreditPool {
  id: string;
  project_id: string;
  customer_id: string;
  pool_type: CreditPoolType;
  total_credits: number;
  used_credits: number;
  reserved_credits: number;
  expires_at: string | null;
  source_id: string | null;
  source_type: string | null;
  source_name: string | null;
  created_at: string;
  updated_at: string;
}

export type CreditPoolInsert = Omit<CreditPool, 'id' | 'created_at' | 'updated_at'> & {
  id?: string;
  created_at?: string;
  updated_at?: string;
};

export type CreditPoolUpdate = Partial<CreditPoolInsert>;

/**
 * Credit balance - aggregated balance across all pools for a customer
 */
export interface CreditBalance {
  id: string;
  project_id: string;
  customer_id: string;
  subscription_credits: number;
  purchased_credits: number;
  total_reserved: number;
  last_updated_at: string;
  created_at: string;
}

export type CreditBalanceInsert = Omit<CreditBalance, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type CreditBalanceUpdate = Partial<CreditBalanceInsert>;

/**
 * Credit transaction - audit log of all credit operations
 */
export interface CreditTransaction {
  id: string;
  project_id: string;
  customer_id: string;
  pool_id: string | null;
  pool_type: CreditPoolType;
  amount: number;
  balance_after: number;
  total_balance_after: number;
  type: CreditTransactionType;
  source: CreditSourceType;
  reference_type: string | null;
  reference_id: string | null;
  description: string | null;
  metadata: Json;
  idempotency_key: string | null;
  created_at: string;
}

export type CreditTransactionInsert = Omit<CreditTransaction, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type CreditTransactionUpdate = Partial<CreditTransactionInsert>;

/**
 * Usage record - for syncing usage to Lemon Squeezy
 */
export interface UsageRecord {
  id: string;
  project_id: string;
  customer_id: string;
  subscription_id: string | null;
  ls_subscription_item_id: string | null;
  quantity: number;
  action: 'increment' | 'set';
  reported_to_ls: boolean;
  ls_usage_record_id: string | null;
  reported_at: string | null;
  period_start: string;
  period_end: string;
  created_at: string;
}

export type UsageRecordInsert = Omit<UsageRecord, 'id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export type UsageRecordUpdate = Partial<UsageRecordInsert>;

/**
 * Customer credit balance response (for API)
 */
export interface CustomerCreditBalance {
  subscription_credits: number;
  purchased_credits: number;
  total_available: number;
  total_reserved: number;
  subscription_expires_at: string | null;
}

/**
 * Credit consumption result
 */
export interface CreditConsumeResult {
  success: boolean;
  consumed: number;
  consumed_from: Array<{
    pool_type: CreditPoolType;
    pool_id: string;
    amount: number;
  }>;
  remaining: CustomerCreditBalance;
}

/**
 * Credit grant result
 */
export interface CreditGrantResult {
  success: boolean;
  granted: number;
  pool_type: CreditPoolType;
  pool_id: string;
  new_balance: CustomerCreditBalance;
}

// Legacy types for backwards compatibility (deprecated)
/** @deprecated Use CreditTransaction instead */
export interface LegacyCreditTransaction {
  customer_id: string;
  amount: number;
  type: 'purchase' | 'subscription_renewal' | 'subscription_new' | 'refund' | 'adjustment';
  reference_id: string;
  reference_type: 'transaction' | 'subscription' | 'manual';
  description?: string;
  metadata?: Json;
}

/** @deprecated Use CreditBalance instead */
export interface LegacyCreditBalance {
  customer_id: string;
  total_credits: number;
  available_credits: number;
  pending_credits: number;
  last_updated: string;
}

// ============================================================================
// Email Types
// ============================================================================

export interface EmailTemplate {
  name: string;
  subject: string;
  html: string;
  text?: string;
  variables?: Record<string, string>;
}

export interface EmailSendParams {
  to: string;
  template: string;
  subject: string;
  data?: Record<string, unknown>;
  attachments?: Array<{
    filename: string;
    content: string;
    type?: string;
  }>;
}

// ============================================================================
// Export All Types
// ============================================================================

// Note: Types cannot be exported as values in a default export object
// All types are already exported as named exports above

// Export enum constants as objects (these are values, not types)
export const TransactionStatus = {
  PENDING: 'pending',
  PAID: 'paid',
  REFUNDED: 'refunded',
  FAILED: 'failed',
} as const;

export const SubscriptionStatus = {
  ACTIVE: 'active',
  PAST_DUE: 'past_due',
  CANCELLED: 'cancelled',
  UNPAID: 'unpaid',
  PAUSED: 'paused',
  TRIALING: 'trialing',
  EXPIRED: 'expired',
} as const;

export const ProductType = {
  ONE_TIME: 'one_time',
  SUBSCRIPTION: 'subscription',
} as const;

export const WebhookDeliveryStatus = {
  PENDING: 'pending',
  DELIVERED: 'delivered',
  FAILED: 'failed',
  RETRYING: 'retrying',
} as const;

export const EmailLogStatus = {
  PENDING: 'pending',
  SENT: 'sent',
  DELIVERED: 'delivered',
  BOUNCED: 'bounced',
  FAILED: 'failed',
} as const;
