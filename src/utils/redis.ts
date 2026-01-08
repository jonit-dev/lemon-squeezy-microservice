/**
 * Redis client implementation for distributed rate limiting
 * This is a mock implementation for development
 * In production, replace with actual Redis client (ioredis or redis)
 */

import { RedisClient } from '../types';

/**
 * In-memory Redis mock for development
 */
class MockRedisClient implements RedisClient {
  private store: Map<string, { value: string; expiresAt?: number }>;
  private counters: Map<string, number>;

  constructor() {
    this.store = new Map();
    this.counters = new Map();
  }

  /**
   * Get a value from Redis
   */
  async get(key: string): Promise<string | null> {
    const item = this.store.get(key);

    if (!item) {
      return null;
    }

    // Check if expired
    if (item.expiresAt && Date.now() > item.expiresAt) {
      this.store.delete(key);
      return null;
    }

    return item.value;
  }

  /**
   * Set a value in Redis with optional expiration
   */
  async set(key: string, value: string, options?: { EX?: number }): Promise<void> {
    const expiresAt = options?.EX
      ? Date.now() + (options.EX * 1000)
      : undefined;

    this.store.set(key, { value, expiresAt });
  }

  /**
   * Increment a counter in Redis
   */
  async incr(key: string): Promise<number> {
    const current = this.counters.get(key) || 0;
    const newValue = current + 1;
    this.counters.set(key, newValue);
    return newValue;
  }

  /**
   * Set expiration on a key
   */
  async expire(key: string, seconds: number): Promise<void> {
    const item = this.store.get(key);
    if (item) {
      item.expiresAt = Date.now() + (seconds * 1000);
    }
  }

  /**
   * Delete a key
   */
  async del(key: string): Promise<void> {
    this.store.delete(key);
    this.counters.delete(key);
  }

  /**
   * Clear all data (useful for testing)
   */
  clear(): void {
    this.store.clear();
    this.counters.clear();
  }
}

/**
 * Get the Redis client instance
 * In production, this would return an actual Redis client
 */
export function getRedisClient(): RedisClient {
  // In production, return actual Redis client:
  // return new Redis(process.env.REDIS_URL);

  // For development, return mock client
  return new MockRedisClient();
}

/**
 * Rate limit key generator
 */
export function generateRateLimitKey(apiKeyId: string, window: number): string {
  const windowStart = Math.floor(Date.now() / window) * window;
  return `ratelimit:${apiKeyId}:${windowStart}`;
}

/**
 * Rate limit info key for storing metadata
 */
export function generateRateLimitInfoKey(apiKeyId: string, window: number): string {
  const windowStart = Math.floor(Date.now() / window) * window;
  return `ratelimit:info:${apiKeyId}:${windowStart}`;
}
