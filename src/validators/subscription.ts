import { z } from 'zod';

/**
 * Zod validation schemas for subscription endpoints
 */

/**
 * Metadata schema - flexible key-value pairs
 */
export const metadataSchema = z
  .record(z.string(), z.any())
  .optional()
  .default({});

/**
 * Subscription list query schema
 */
export const subscriptionListQuerySchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  status: z.enum(['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing']).optional(),
  product_id: z.string().uuid('Invalid product ID format').optional(),
  page: z.coerce.number().int().positive().default(1),
  per_page: z.coerce.number().int().positive().max(100).default(20),
});

/**
 * Type for subscription list query
 */
export type SubscriptionListQuery = z.infer<typeof subscriptionListQuerySchema>;

/**
 * Subscription cancel request schema
 */
export const subscriptionCancelRequestSchema = z.object({
  immediately: z.boolean().optional().default(false),
  reason: z.string().optional(),
});

/**
 * Type for subscription cancel request
 */
export type SubscriptionCancelRequest = z.infer<typeof subscriptionCancelRequestSchema>;

/**
 * Subscription pause request schema
 */
export const subscriptionPauseRequestSchema = z.object({
  resumes_at: z.string().datetime('Invalid resume date format').optional(),
  mode: z.enum(['void', 'free']).optional().default('void'),
});

/**
 * Type for subscription pause request
 */
export type SubscriptionPauseRequest = z.infer<typeof subscriptionPauseRequestSchema>;

/**
 * Subscription change plan request schema
 */
export const subscriptionChangePlanRequestSchema = z.object({
  new_product_id: z.string().uuid('Invalid new product ID format'),
  proration: z.enum(['immediate', 'next_renewal']).optional().default('immediate'),
  quantity: z.number().int().positive().optional().default(1),
});

/**
 * Type for subscription change plan request
 */
export type SubscriptionChangePlanRequest = z.infer<typeof subscriptionChangePlanRequestSchema>;

/**
 * Subscription response schema
 */
export const subscriptionResponseSchema = z.object({
  id: z.string().uuid(),
  customer_id: z.string().uuid(),
  ls_subscription_id: z.string(),
  product: z.object({
    id: z.string().uuid().nullable(),
    name: z.string().nullable(),
    type: z.enum(['subscription', 'one_time']).nullable(),
  }).optional(),
  status: z.enum(['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing']),
  current_period_start: z.string().datetime().nullable(),
  current_period_end: z.string().datetime().nullable(),
  cancel_at_period_end: z.boolean(),
  paused_at: z.string().datetime().nullable(),
  cancelled_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

/**
 * Type for subscription response
 */
export type SubscriptionResponse = z.infer<typeof subscriptionResponseSchema>;

/**
 * Subscriptions list response schema
 */
export const subscriptionsListResponseSchema = z.object({
  subscriptions: z.array(subscriptionResponseSchema),
  pagination: z.object({
    total: z.number(),
    page: z.number(),
    per_page: z.number(),
    total_pages: z.number(),
  }),
});

/**
 * Type for subscriptions list response
 */
export type SubscriptionsListResponse = z.infer<typeof subscriptionsListResponseSchema>;

/**
 * Subscription cancel response schema
 */
export const subscriptionCancelResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing']),
  cancel_at_period_end: z.boolean(),
  ends_at: z.string().datetime().nullable(),
});

/**
 * Type for subscription cancel response
 */
export type SubscriptionCancelResponse = z.infer<typeof subscriptionCancelResponseSchema>;

/**
 * Subscription resume response schema
 */
export const subscriptionResumeResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing']),
  cancel_at_period_end: z.boolean(),
});

/**
 * Type for subscription resume response
 */
export type SubscriptionResumeResponse = z.infer<typeof subscriptionResumeResponseSchema>;

/**
 * Subscription pause response schema
 */
export const subscriptionPauseResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing']),
  paused_at: z.string().datetime(),
  resumes_at: z.string().datetime().nullable(),
});

/**
 * Type for subscription pause response
 */
export type SubscriptionPauseResponse = z.infer<typeof subscriptionPauseResponseSchema>;

/**
 * Subscription change plan response schema
 */
export const subscriptionChangePlanResponseSchema = z.object({
  id: z.string().uuid(),
  old_product: z.object({
    id: z.string().uuid(),
    name: z.string(),
  }),
  new_product: z.object({
    id: z.string().uuid(),
    name: z.string(),
  }),
  effective_at: z.string().datetime(),
  proration_amount_cents: z.number(),
});

/**
 * Type for subscription change plan response
 */
export type SubscriptionChangePlanResponse = z.infer<typeof subscriptionChangePlanResponseSchema>;

/**
 * Transaction list query schema
 */
export const transactionListQuerySchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  status: z.enum(['pending', 'paid', 'refunded', 'failed']).optional(),
  product_id: z.string().uuid('Invalid product ID format').optional(),
  from: z.string().datetime('Invalid from date format').optional(),
  to: z.string().datetime('Invalid to date format').optional(),
  page: z.coerce.number().int().positive().default(1),
  per_page: z.coerce.number().int().positive().max(100).default(20),
});

/**
 * Type for transaction list query
 */
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;

/**
 * Transaction refund request schema
 */
export const transactionRefundRequestSchema = z.object({
  amount_cents: z
    .number()
    .int('Refund amount must be in cents (integer)')
    .positive('Refund amount must be positive')
    .optional(),
  reason: z.string().optional(),
  note: z.string().optional(),
});

/**
 * Type for transaction refund request
 */
export type TransactionRefundRequest = z.infer<typeof transactionRefundRequestSchema>;

/**
 * Transaction response schema
 */
export const transactionResponseSchema = z.object({
  id: z.string().uuid(),
  customer_id: z.string().uuid(),
  product: z.object({
    id: z.string().uuid().nullable(),
    name: z.string().nullable(),
    type: z.enum(['subscription', 'one_time']).nullable(),
    credits_amount: z.number().nullable(),
  }).optional(),
  amount_cents: z.number(),
  refunded_amount_cents: z.number(),
  currency: z.string(),
  status: z.enum(['pending', 'paid', 'refunded', 'failed']),
  receipt_url: z.string().url().nullable(),
  metadata: z.record(z.string(), z.any()),
  created_at: z.string().datetime(),
  refunded_at: z.string().datetime().nullable(),
});

/**
 * Type for transaction response
 */
export type TransactionResponse = z.infer<typeof transactionResponseSchema>;

/**
 * Transactions list response schema
 */
export const transactionsListResponseSchema = z.object({
  transactions: z.array(transactionResponseSchema),
  pagination: z.object({
    total: z.number(),
    page: z.number(),
    per_page: z.number(),
    total_pages: z.number(),
  }),
});

/**
 * Type for transactions list response
 */
export type TransactionsListResponse = z.infer<typeof transactionsListResponseSchema>;

/**
 * Transaction refund response schema
 */
export const transactionRefundResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['pending', 'paid', 'refunded', 'failed']),
  original_amount_cents: z.number(),
  refunded_amount_cents: z.number(),
  refunded_at: z.string().datetime(),
});

/**
 * Type for transaction refund response
 */
export type TransactionRefundResponse = z.infer<typeof transactionRefundResponseSchema>;

/**
 * Customer response schema
 */
export const customerResponseSchema = z.object({
  id: z.string().uuid(),
  external_id: z.string().nullable(),
  email: z.string(),
  name: z.string().nullable(),
  ls_customer_id: z.string(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  subscriptions: z.array(subscriptionResponseSchema).optional(),
  transactions: z.array(transactionResponseSchema).optional(),
});

/**
 * Type for customer response
 */
export type CustomerResponse = z.infer<typeof customerResponseSchema>;

/**
 * Customer portal URL response schema
 */
export const customerPortalUrlResponseSchema = z.object({
  portal_url: z.string().url(),
  expires_at: z.string().datetime(),
});

/**
 * Type for customer portal URL response
 */
export type CustomerPortalUrlResponse = z.infer<typeof customerPortalUrlResponseSchema>;

/**
 * Validation error helper
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public field?: string,
    public code?: string
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

/**
 * Helper function to format Zod errors
 */
export function formatZodError(error: z.ZodError): string {
  return error.errors
    .map((e) => {
      const path = e.path.join('.');
      return `${path}: ${e.message}`;
    })
    .join(', ');
}

// ============================================================================
// Invoice Validators (PRD-001 Phase 3)
// ============================================================================

/**
 * Invoice list query schema
 */
export const invoiceListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  per_page: z.coerce.number().int().positive().max(100).default(10),
  status: z.enum(['pending', 'paid', 'void', 'refunded']).optional(),
});

/**
 * Type for invoice list query
 */
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

/**
 * Invoice response schema
 */
export const invoiceResponseSchema = z.object({
  id: z.string(),
  billing_reason: z.string(),
  status: z.string(),
  status_formatted: z.string(),
  currency: z.string(),
  subtotal_cents: z.number(),
  discount_cents: z.number(),
  tax_cents: z.number(),
  total_cents: z.number(),
  refunded: z.boolean().optional(),
  refunded_at: z.string().nullable().optional(),
  invoice_url: z.string().url(),
  created_at: z.string().datetime(),
});

/**
 * Type for invoice response
 */
export type InvoiceResponse = z.infer<typeof invoiceResponseSchema>;

/**
 * Invoices list response schema
 */
export const invoicesListResponseSchema = z.object({
  invoices: z.array(invoiceResponseSchema),
  pagination: z.object({
    total: z.number(),
    page: z.number(),
    per_page: z.number(),
    total_pages: z.number(),
  }),
});

/**
 * Type for invoices list response
 */
export type InvoicesListResponse = z.infer<typeof invoicesListResponseSchema>;
