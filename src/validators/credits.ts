/**
 * Zod validation schemas for credit endpoints
 * PRD-002: Credits & Usage-Based Billing System
 */

import { z } from 'zod';

/**
 * Pool type enum
 */
export const poolTypeSchema = z.enum(['subscription', 'purchased']);
export type PoolType = z.infer<typeof poolTypeSchema>;

/**
 * Credit balance query schema
 */
export const creditBalanceQuerySchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditBalanceQuery = z.infer<typeof creditBalanceQuerySchema>;

/**
 * Credit consume request schema
 */
export const creditConsumeRequestSchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
  amount: z.number().int().positive('Amount must be a positive integer'),
  description: z.string().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditConsumeRequest = z.infer<typeof creditConsumeRequestSchema>;

/**
 * Credit grant request schema (admin only)
 */
export const creditGrantRequestSchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
  amount: z.number().int().positive('Amount must be a positive integer'),
  pool_type: poolTypeSchema,
  description: z.string().optional(),
  expires_at: z.string().datetime('Invalid expiry date format').optional(),
  idempotency_key: z.string().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditGrantRequest = z.infer<typeof creditGrantRequestSchema>;

/**
 * Credit reserve request schema
 */
export const creditReserveRequestSchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
  amount: z.number().int().positive('Amount must be a positive integer'),
  operation_id: z.string().min(1, 'Operation ID is required'),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditReserveRequest = z.infer<typeof creditReserveRequestSchema>;

/**
 * Credit release request schema
 */
export const creditReleaseRequestSchema = z.object({
  reservation_id: z.string().min(1, 'Reservation ID is required'),
  consume: z.boolean().default(false),
  reserved_from: z.array(z.object({
    pool_id: z.string().uuid('Invalid pool ID'),
    amount: z.number().int().positive(),
  })),
});

export type CreditReleaseRequest = z.infer<typeof creditReleaseRequestSchema>;

/**
 * Credit pools query schema
 */
export const creditPoolsQuerySchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditPoolsQuery = z.infer<typeof creditPoolsQuerySchema>;

/**
 * Credit transactions query schema
 */
export const creditTransactionsQuerySchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID format').optional(),
  external_id: z.string().optional(),
  pool_type: poolTypeSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  per_page: z.coerce.number().int().positive().max(100).default(20),
}).refine(
  (data) => data.customer_id || data.external_id,
  { message: 'Either customer_id or external_id is required' }
);

export type CreditTransactionsQuery = z.infer<typeof creditTransactionsQuerySchema>;

/**
 * Credit balance response schema
 */
export const creditBalanceResponseSchema = z.object({
  subscription_credits: z.number(),
  purchased_credits: z.number(),
  total_available: z.number(),
  total_reserved: z.number(),
  subscription_expires_at: z.string().datetime().nullable(),
});

export type CreditBalanceResponse = z.infer<typeof creditBalanceResponseSchema>;

/**
 * Credit consume response schema
 */
export const creditConsumeResponseSchema = z.object({
  success: z.boolean(),
  consumed: z.number(),
  consumed_from: z.array(z.object({
    pool_type: poolTypeSchema,
    pool_id: z.string().uuid(),
    amount: z.number(),
  })),
  remaining: creditBalanceResponseSchema,
});

export type CreditConsumeResponse = z.infer<typeof creditConsumeResponseSchema>;

/**
 * Credit grant response schema
 */
export const creditGrantResponseSchema = z.object({
  success: z.boolean(),
  granted: z.number(),
  pool_type: poolTypeSchema,
  pool_id: z.string().uuid(),
  new_balance: creditBalanceResponseSchema,
});

export type CreditGrantResponse = z.infer<typeof creditGrantResponseSchema>;

/**
 * Credit pool response schema
 */
export const creditPoolResponseSchema = z.object({
  id: z.string().uuid(),
  pool_type: poolTypeSchema,
  total_credits: z.number(),
  used_credits: z.number(),
  reserved_credits: z.number(),
  available_credits: z.number(),
  expires_at: z.string().datetime().nullable(),
  source_name: z.string().nullable(),
  created_at: z.string().datetime(),
});

export type CreditPoolResponse = z.infer<typeof creditPoolResponseSchema>;

/**
 * Credit transaction response schema
 */
export const creditTransactionResponseSchema = z.object({
  id: z.string().uuid(),
  pool_type: poolTypeSchema,
  amount: z.number(),
  balance_after: z.number(),
  total_balance_after: z.number(),
  type: z.string(),
  source: z.string(),
  description: z.string().nullable(),
  created_at: z.string().datetime(),
});

export type CreditTransactionResponse = z.infer<typeof creditTransactionResponseSchema>;

/**
 * Credit reserve response schema
 */
export const creditReserveResponseSchema = z.object({
  reservation_id: z.string(),
  expires_at: z.string().datetime(),
  reserved_from: z.array(z.object({
    pool_id: z.string().uuid(),
    pool_type: poolTypeSchema,
    amount: z.number(),
  })),
});

export type CreditReserveResponse = z.infer<typeof creditReserveResponseSchema>;

/**
 * Credit release response schema
 */
export const creditReleaseResponseSchema = z.object({
  released: z.number(),
  consumed: z.number().optional(),
});

export type CreditReleaseResponse = z.infer<typeof creditReleaseResponseSchema>;

/**
 * Helper function to format Zod errors
 */
export function formatZodError(error: z.ZodError): string {
  return error.errors
    .map((e) => {
      const path = e.path.join('.');
      return path ? `${path}: ${e.message}` : e.message;
    })
    .join(', ');
}
