/**
 * Zod validators for authentication-related operations
 */

import { z } from 'zod';

/**
 * Schema for creating a new project
 */
export const createProjectSchema = z.object({
  name: z
    .string()
    .min(1, 'Project name is required')
    .max(100, 'Project name must be less than 100 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Project name can only contain letters, numbers, hyphens, and underscores'),
  userId: z
    .string()
    .min(1, 'User ID is required')
    .uuid('Invalid user ID format'),
  environment: z
    .enum(['test', 'live'], {
      errorMap: () => ({ message: 'Environment must be either "test" or "live"' })
    }),
  webhookUrl: z
    .string()
    .url('Invalid webhook URL format')
    .optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

/**
 * Schema for updating a project
 */
export const updateProjectSchema = z.object({
  name: z
    .string()
    .min(1, 'Project name is required')
    .max(100, 'Project name must be less than 100 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Project name can only contain letters, numbers, hyphens, and underscores')
    .optional(),
  status: z
    .enum(['active', 'suspended', 'deleted'])
    .optional(),
  webhookUrl: z
    .string()
    .url('Invalid webhook URL format')
    .nullable()
    .optional(),
});

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

/**
 * Schema for creating a new API key
 */
export const createApiKeySchema = z.object({
  name: z
    .string()
    .min(1, 'API key name is required')
    .max(100, 'API key name must be less than 100 characters'),
  expiresAt: z
    .string()
    .datetime('Invalid expiration date format')
    .optional()
    .transform(val => val ? new Date(val) : undefined)
    .refine(date => {
      if (!date) return true;
      return date > new Date();
    }, 'Expiration date must be in the future'),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

/**
 * Schema for updating an API key
 */
export const updateApiKeySchema = z.object({
  name: z
    .string()
    .min(1, 'API key name is required')
    .max(100, 'API key name must be less than 100 characters')
    .optional(),
  status: z
    .enum(['active', 'revoked', 'expired'])
    .optional(),
  expiresAt: z
    .string()
    .datetime('Invalid expiration date format')
    .optional()
    .transform(val => val ? new Date(val) : undefined)
    .refine(date => {
      if (!date) return true;
      return date > new Date();
    }, 'Expiration date must be in the future'),
});

export type UpdateApiKeyInput = z.infer<typeof updateApiKeySchema>;

/**
 * Schema for rate limit configuration
 */
export const rateLimitConfigSchema = z.object({
  maxRequests: z
    .number()
    .int('Must be an integer')
    .positive('Must be positive')
    .default(100),
  windowMs: z
    .number()
    .int('Must be an integer')
    .positive('Must be positive')
    .default(60000), // 1 minute
});

export type RateLimitConfigInput = z.infer<typeof rateLimitConfigSchema>;

/**
 * Schema for API key validation response
 */
export const apiKeyValidationSchema = z.object({
  isValid: z.boolean(),
  project: z.object({
    id: z.string(),
    name: z.string(),
    environment: z.enum(['test', 'live']),
    status: z.enum(['active', 'suspended', 'deleted']),
  }).optional(),
  apiKey: z.object({
    id: z.string(),
    name: z.string(),
    lastFour: z.string().optional(),
    lastUsedAt: z.date().optional(),
  }).optional(),
  error: z.string().optional(),
});

export type ApiKeyValidationResult = z.infer<typeof apiKeyValidationSchema>;

/**
 * Schema for project query parameters
 */
export const projectQuerySchema = z.object({
  userId: z.string().uuid('Invalid user ID format').optional(),
  status: z.enum(['active', 'suspended', 'deleted']).optional(),
  environment: z.enum(['test', 'live']).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export type ProjectQueryInput = z.infer<typeof projectQuerySchema>;

/**
 * Schema for API key query parameters
 */
export const apiKeyQuerySchema = z.object({
  status: z.enum(['active', 'revoked', 'expired']).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export type ApiKeyQueryInput = z.infer<typeof apiKeyQuerySchema>;

/**
 * Validation error response schema
 */
export const validationErrorResponseSchema = z.object({
  success: z.boolean().default(false),
  error: z.object({
    code: z.literal('VALIDATION_ERROR'),
    message: z.string(),
    details: z.array(z.object({
      field: z.string(),
      message: z.string(),
    })),
  }),
  meta: z.object({
    requestId: z.string(),
    timestamp: z.date(),
  }),
});

/**
 * Authentication error response schema
 */
export const authErrorResponseSchema = z.object({
  success: z.boolean().default(false),
  error: z.object({
    code: z.enum([
      'MISSING_API_KEY',
      'INVALID_API_KEY',
      'REVOKED_API_KEY',
      'EXPIRED_API_KEY',
      'SUSPENDED_PROJECT',
      'RATE_LIMIT_EXCEEDED',
    ]),
    message: z.string(),
  }),
  meta: z.object({
    requestId: z.string(),
    timestamp: z.date(),
  }),
});
