/**
 * Idempotency Middleware
 * Prevents duplicate request processing using idempotency keys
 * Similar to Stripe's idempotency mechanism
 */

import { getIdempotencyKey, cacheResult } from '../services/idempotency.js';
import { logger } from '../utils/logger.js';

/**
 * Idempotency middleware options
 */
export interface IdempotencyOptions {
  /**
   * Custom header name for idempotency key
   * @default 'Idempotency-Key'
   */
  headerName?: string;

  /**
   * Time to live for cached results in seconds
   * @default 86400 (24 hours)
   */
  ttlSeconds?: number;

  /**
   * HTTP methods to apply idempotency to
   * @default ['POST', 'PUT', 'PATCH', 'DELETE']
   */
  methods?: string[];
}

/**
 * Default idempotency options
 */
const DEFAULT_OPTIONS: Required<IdempotencyOptions> = {
  headerName: 'Idempotency-Key',
  ttlSeconds: 86400, // 24 hours
  methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
};

/**
 * Extended request interface with idempotency metadata
 */
export interface IdempotentRequest {
  idempotencyKey?: string;
  idempotencyProjectId?: string;
  idempotencyProcessed?: boolean;
}

/**
 * Create idempotency middleware
 *
 * This middleware:
 * 1. Extracts the Idempotency-Key header from requests
 * 2. Checks if the key was already used (scoped per project)
 * 3. Returns cached response if key exists and is within TTL
 * 4. Stores reference for caching if key is new
 *
 * @param options - Middleware configuration options
 * @returns Express middleware function
 *
 * @example
 * ```typescript
 * import { idempotencyMiddleware } from './middleware/idempotency.js';
 *
 * app.use(idempotencyMiddleware());
 *
 * // In your route handler:
 * export async function createCheckout(req: any, res: any) {
 *   const result = await lemonSqueezy.createCheckout(...);
 *
 *   // Cache result if idempotency key was present
 *   if (req.idempotencyKey) {
 *     await cacheIdempotencyResult(
 *       req.idempotencyProjectId,
 *       req.idempotencyKey,
 *       'checkout.created',
 *       result
 *     );
 *   }
 *
 *   res.json(result);
 * }
 * ```
 */
export function idempotencyMiddleware(options: IdempotencyOptions = {}) {
  const config = { ...DEFAULT_OPTIONS, ...options };

  return async (req: any, res: any, next: any) => {
    // Only apply to configured HTTP methods
    if (!config.methods.includes(req.method)) {
      return next();
    }

    // Extract idempotency key from header
    const headerName = config.headerName.toLowerCase();
    const key = req.headers[headerName] as string | undefined;

    if (!key) {
      // No idempotency key - let request proceed normally
      return next();
    }

    // Validate idempotency key format
    if (typeof key !== 'string' || key.length === 0 || key.length > 255) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_IDEMPOTENCY_KEY',
          message: 'Idempotency-Key must be a string between 1 and 255 characters.',
        },
        meta: {
          requestId: req.id || 'unknown',
          timestamp: new Date(),
        },
      });
    }

    // Get project ID from authenticated request
    const projectId = req.project?.id;
    if (!projectId) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required for idempotency.',
        },
        meta: {
          requestId: req.id || 'unknown',
          timestamp: new Date(),
        },
      });
    }

    // Create scoped key (per project)
    const scopedKey = `${projectId}:${key}`;

    try {
      // Check if this key was already used
      const existing = await getIdempotencyKey(scopedKey);

      if (existing) {
        // Key exists - check if still valid (within TTL)
        const createdAt = new Date(existing.created_at as string);
        const expiresAt = new Date(createdAt.getTime() + config.ttlSeconds * 1000);
        const now = new Date();

        if (now < expiresAt) {
          // Key is still valid - return cached response
          logger.info({
            scopedKey,
            projectId,
            originalCreatedAt: existing.created_at,
            expiresAt: expiresAt.toISOString(),
          }, 'Returning cached idempotent response');

          // Add header to indicate this is a replayed request
          res.setHeader('Idempotency-Replayed', 'true');
          res.setHeader('Idempotency-Key', key);

          return res.status(200).json(existing.result);
        } else {
          // Key expired - log and proceed to create new entry
          logger.info({
            scopedKey,
            projectId,
            expiredAt: expiresAt.toISOString(),
          }, 'Idempotency key expired, processing new request');
        }
      }

      // New idempotency key - store reference for later caching
      req.idempotencyKey = scopedKey;
      req.idempotencyOriginalKey = key;
      req.idempotencyProjectId = projectId;
      req.idempotencyTtl = config.ttlSeconds;

      logger.debug({
        scopedKey,
        projectId,
        method: req.method,
        path: req.path,
      }, 'Storing idempotency metadata on request');

      next();
    } catch (error) {
      // Log error but allow request to proceed (fail open)
      logger.error({
        error,
        scopedKey,
        projectId,
      }, 'Error checking idempotency key, allowing request to proceed');

      next();
    }
  };
}

/**
 * Cache the result of an idempotent request
 * Call this in your route handler after processing the request
 *
 * @param projectId - Project ID
 * @param key - Idempotency key (scoped or original)
 * @param eventType - Type of event (e.g., 'checkout.created', 'customer.updated')
 * @param result - Result to cache
 * @param ttlSeconds - Optional custom TTL (overrides middleware default)
 *
 * @example
 * ```typescript
 * import { cacheIdempotencyResult } from './middleware/idempotency.js';
 *
 * export async function createCustomer(req: any, res: any) {
 *   const customer = await createCustomerInLemonSqueezy(req.body);
 *
 *   // Cache the result
 *   if (req.idempotencyKey) {
 *     await cacheIdempotencyResult(
 *       req.idempotencyProjectId,
 *       req.idempotencyKey,
 *       'customer.created',
 *       customer
 *     );
 *   }
 *
 *   res.json(customer);
 * }
 * ```
 */
export async function cacheIdempotencyResult(
  projectId: string,
  key: string,
  eventType: string,
  result: Record<string, unknown>,
  ttlSeconds?: number
): Promise<void> {
  try {
    // Ensure key is scoped
    const scopedKey = key.startsWith(`${projectId}:`) ? key : `${projectId}:${key}`;

    logger.debug({
      scopedKey,
      projectId,
      eventType,
      ttlSeconds,
    }, 'Caching idempotency result');

    await cacheResult(scopedKey, eventType, result, ttlSeconds);
  } catch (error) {
    // Log error but don't throw (caching failure shouldn't break the request)
    logger.error({
      error,
      projectId,
      key,
      eventType,
    }, 'Failed to cache idempotency result');
  }
}

/**
 * Helper to cache result from request object
 * Use this in route handlers for convenience
 *
 * @param req - Request object with idempotency metadata
 * @param eventType - Type of event
 * @param result - Result to cache
 *
 * @example
 * ```typescript
 * import { cacheRequestResult } from './middleware/idempotency.js';
 *
 * export async function handleWebhook(req: any, res: any) {
 *   const result = await processWebhook(req.body);
 *
 *   // Automatically cache using metadata from request
 *   await cacheRequestResult(req, 'webhook.processed', result);
 *
 *   res.json(result);
 * }
 * ```
 */
export async function cacheRequestResult(
  req: any,
  eventType: string,
  result: Record<string, unknown>
): Promise<void> {
  if (!req.idempotencyKey || !req.idempotencyProjectId) {
    return;
  }

  await cacheIdempotencyResult(
    req.idempotencyProjectId,
    req.idempotencyKey,
    eventType,
    result,
    req.idempotencyTtl
  );
}

/**
 * Default idempotency middleware instance
 */
export const defaultIdempotencyMiddleware = idempotencyMiddleware();

/**
 * Stricter idempotency middleware with shorter TTL (1 hour)
 * Useful for operations that shouldn't be cached too long
 */
export const shortLivedIdempotencyMiddleware = idempotencyMiddleware({
  ttlSeconds: 3600, // 1 hour
});

/**
 * Extended idempotency middleware with longer TTL (7 days)
 * Useful for operations where results should be stable for longer
 */
export const longLivedIdempotencyMiddleware = idempotencyMiddleware({
  ttlSeconds: 604800, // 7 days
});
