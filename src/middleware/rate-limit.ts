/**
 * Rate Limiting Middleware
 * Provides distributed rate limiting using Redis
 */

import { getRedisClient, generateRateLimitKey } from '../utils/redis';
import type { RateLimitConfig, RateLimitResult } from '../types';

/**
 * Rate limit error class
 */
export class RateLimitExceededError extends Error {
  constructor(
    public limit: number,
    public remaining: number,
    public reset: Date
  ) {
    super('Rate limit exceeded');
    this.name = 'RateLimitExceededError';
  }
}

/**
 * Rate Limiter class
 */
export class RateLimiter {
  private redis: ReturnType<typeof getRedisClient>;
  private defaultConfig: RateLimitConfig;

  constructor(config: Partial<RateLimitConfig> = {}) {
    this.redis = getRedisClient();
    this.defaultConfig = {
      windowMs: config.windowMs || 60000, // 1 minute
      maxRequests: config.maxRequests || 100,
    };
  }

  /**
   * Check if a request should be rate limited
   * @param identifier - Unique identifier (e.g., API key ID)
   * @param config - Optional custom rate limit config
   * @returns Rate limit result
   */
  async checkRateLimit(
    identifier: string,
    config?: Partial<RateLimitConfig>
  ): Promise<RateLimitResult> {
    const finalConfig = { ...this.defaultConfig, ...config };
    const windowSeconds = Math.floor(finalConfig.windowMs / 1000);

    // Generate Redis key for this window
    const key = generateRateLimitKey(identifier, finalConfig.windowMs);

    // Get current count
    const currentStr = await this.redis.get(key);
    let current = currentStr ? parseInt(currentStr, 10) : 0;

    // Increment counter
    current = await this.redis.incr(key);

    // Set expiration on first request in window
    if (current === 1) {
      await this.redis.expire(key, windowSeconds);
    }

    // Calculate window start and end
    const windowStart = Math.floor(Date.now() / finalConfig.windowMs) * finalConfig.windowMs;
    const windowEnd = windowStart + finalConfig.windowMs;

    const result: RateLimitResult = {
      success: current <= finalConfig.maxRequests,
      limit: finalConfig.maxRequests,
      remaining: Math.max(0, finalConfig.maxRequests - current),
      reset: new Date(windowEnd),
    };

    return result;
  }

  /**
   * Get rate limit info for a specific identifier
   * @param identifier - Unique identifier
   * @param config - Optional custom rate limit config
   * @returns Current rate limit info
   */
  async getRateLimitInfo(
    identifier: string,
    config?: Partial<RateLimitConfig>
  ): Promise<RateLimitResult> {
    const finalConfig = { ...this.defaultConfig, ...config };
    const key = generateRateLimitKey(identifier, finalConfig.windowMs);

    const currentStr = await this.redis.get(key);
    const current = currentStr ? parseInt(currentStr, 10) : 0;

    const windowStart = Math.floor(Date.now() / finalConfig.windowMs) * finalConfig.windowMs;
    const windowEnd = windowStart + finalConfig.windowMs;

    return {
      success: current < finalConfig.maxRequests,
      limit: finalConfig.maxRequests,
      remaining: Math.max(0, finalConfig.maxRequests - current),
      reset: new Date(windowEnd),
    };
  }

  /**
   * Reset rate limit for a specific identifier
   * @param identifier - Unique identifier
   * @param config - Optional custom rate limit config
   */
  async resetRateLimit(
    identifier: string,
    config?: Partial<RateLimitConfig>
  ): Promise<void> {
    const finalConfig = { ...this.defaultConfig, ...config };
    const key = generateRateLimitKey(identifier, finalConfig.windowMs);
    await this.redis.del(key);
  }
}

/**
 * Create a rate limiting middleware function
 * @param getConfig - Function to get rate limit config for a request
 * @returns Express middleware function
 */
export function createRateLimitMiddleware(
  getConfig?: (identifier: string) => Partial<RateLimitConfig>
) {
  const rateLimiter = new RateLimiter();

  return async (req: any, res: any, next: any) => {
    try {
      // Get API key from request (set by auth middleware)
      const apiKeyId = req.apiKey?.id;

      if (!apiKeyId) {
        // No API key, skip rate limiting
        return next();
      }

      // Get rate limit config
      const config = getConfig ? getConfig(apiKeyId) : undefined;

      // Check rate limit
      const result = await rateLimiter.checkRateLimit(apiKeyId, config);

      // Add rate limit headers
      res.setHeader('X-RateLimit-Limit', result.limit);
      res.setHeader('X-RateLimit-Remaining', result.remaining);
      res.setHeader('X-RateLimit-Reset', Math.floor(result.reset.getTime() / 1000));

      if (!result.success) {
        // Rate limit exceeded
        return res.status(429).json({
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Rate limit exceeded. Please try again later.',
          },
          meta: {
            requestId: req.id || 'unknown',
            timestamp: new Date(),
            rateLimit: {
              limit: result.limit,
              remaining: result.remaining,
              reset: result.reset,
            },
          },
        });
      }

      // Add rate limit info to request
      req.rateLimit = result;

      next();
    } catch (error) {
      console.error('Rate limiting error:', error);
      // On error, allow the request to proceed
      next();
    }
  };
}

/**
 * Default rate limiting middleware (100 requests per minute)
 */
export const rateLimitMiddleware = createRateLimitMiddleware();

/**
 * Create custom rate limiting middleware with specific config
 */
export function createCustomRateLimitMiddleware(config: RateLimitConfig) {
  return createRateLimitMiddleware(() => config);
}

/**
 * More permissive rate limiting for trusted clients
 * e.g., 1000 requests per minute
 */
export const permissiveRateLimitMiddleware = createCustomRateLimitMiddleware({
  windowMs: 60000,
  maxRequests: 1000,
});

/**
 * Stricter rate limiting for public endpoints
 * e.g., 20 requests per minute
 */
export const strictRateLimitMiddleware = createCustomRateLimitMiddleware({
  windowMs: 60000,
  maxRequests: 20,
});
