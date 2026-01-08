import { z } from 'zod';

/**
 * Zod validation schemas for checkout endpoints
 */

/**
 * Metadata schema - flexible key-value pairs
 */
export const metadataSchema = z
  .record(z.string(), z.any())
  .optional()
  .default({});

/**
 * Checkout creation request schema
 */
export const checkoutCreateRequestSchema = z.object({
  product_id: z.string().min(1, 'Product ID is required'),
  customer_email: z.string().email('Invalid customer email'),
  customer_id: z.string().min(1, 'Customer ID is required'),
  customer_name: z.string().optional(),
  success_url: z.string().url('Invalid success URL'),
  cancel_url: z.string().url('Invalid cancel URL'),
  discount_code: z.string().optional(),
  custom_price: z
    .number()
    .int('Custom price must be in cents (integer)')
    .positive('Custom price must be positive')
    .optional(),
  quantity: z
    .number()
    .int('Quantity must be an integer')
    .positive('Quantity must be positive')
    .default(1),
  metadata: metadataSchema,
});

/**
 * Type for validated checkout creation request
 */
export type CheckoutCreateRequest = z.infer<typeof checkoutCreateRequestSchema>;

/**
 * Checkout response schema
 */
export const checkoutResponseSchema = z.object({
  checkout_id: z.string().uuid(),
  checkout_url: z.string().url(),
  expires_at: z.string().datetime(),
});

/**
 * Type for checkout response
 */
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/**
 * Product list query schema
 */
export const productListQuerySchema = z.object({
  active_only: z.coerce.boolean().optional().default(true),
  type: z.enum(['subscription', 'one_time', 'credits']).optional(),
});

/**
 * Type for product list query
 */
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

/**
 * Product response schema
 */
export const productResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: z.enum(['subscription', 'one_time', 'credits']),
  ls_product_id: z.string(),
  ls_variant_id: z.string(),
  credits_amount: z.number().nullable(),
  is_active: z.boolean(),
  metadata: z.record(z.string(), z.any()).nullable(),
  project_id: z.string().uuid(),
});

/**
 * Type for product response
 */
export type ProductResponse = z.infer<typeof productResponseSchema>;

/**
 * Products list response schema
 */
export const productsListResponseSchema = z.object({
  products: z.array(productResponseSchema),
});

/**
 * Type for products list response
 */
export type ProductsListResponse = z.infer<typeof productsListResponseSchema>;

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
