import { Redis } from 'ioredis';
import { env, isMockMode } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Mock Redis client for development/testing
 * Provides in-memory storage that mimics Redis API
 */
class MockRedis {
  private data: Map<string, any>;
  private expireTimers: Map<string, NodeJS.Timeout>;
  private commands: Map<string, any>;
  public status: string = 'ready';
  public rateLimit: any;

  constructor() {
    this.data = new Map();
    this.expireTimers = new Map();
    this.commands = new Map();
  }

  async ping(): Promise<'PONG'> {
    return 'PONG';
  }

  async get(key: string): Promise<string | null> {
    return this.data.get(key) || null;
  }

  async set(key: string, value: string): Promise<'OK'> {
    this.data.set(key, value);
    return 'OK';
  }

  async setex(key: string, seconds: number, value: string): Promise<'OK'> {
    this.data.set(key, value);
    this.scheduleExpiry(key, seconds * 1000);
    return 'OK';
  }

  async psetex(key: string, milliseconds: number, value: string): Promise<'OK'> {
    this.data.set(key, value);
    this.scheduleExpiry(key, milliseconds);
    return 'OK';
  }

  async del(key: string): Promise<number> {
    const existed = this.data.has(key);
    this.data.delete(key);
    // Clear any existing expiry timer
    const timer = this.expireTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.expireTimers.delete(key);
    }
    return existed ? 1 : 0;
  }

  async incr(key: string): Promise<number> {
    const current = parseInt(await this.get(key) || '0', 10);
    const newValue = current + 1;
    await this.set(key, newValue.toString());
    return newValue;
  }

  async incrby(key: string, increment: number): Promise<number> {
    const current = parseInt(await this.get(key) || '0', 10);
    const newValue = current + increment;
    await this.set(key, newValue.toString());
    return newValue;
  }

  async expire(key: string, seconds: number): Promise<boolean> {
    if (this.data.has(key)) {
      this.scheduleExpiry(key, seconds * 1000);
      return true;
    }
    return false;
  }

  async pexpire(key: string, milliseconds: number): Promise<boolean> {
    if (this.data.has(key)) {
      this.scheduleExpiry(key, milliseconds);
      return true;
    }
    return false;
  }

  // Get remaining TTL in milliseconds (for rate limiter)
  async pttl(key: string): Promise<number> {
    // Return -1 if key exists but has no expiry
    // Return -2 if key doesn't exist
    if (!this.data.has(key)) {
      return -2;
    }
    // For simplicity, return -1 (no expiry) if key exists
    // In a real implementation, we'd track the actual TTL
    return -1;
  }

  // Get remaining TTL in seconds
  async ttl(key: string): Promise<number> {
    return Math.ceil((await this.pttl(key)) / 1000);
  }

  private scheduleExpiry(key: string, timeoutMs: number): void {
    // Clear any existing timer
    const existingTimer = this.expireTimers.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    // Set new expiry timer
    const timer = setTimeout(() => {
      this.data.delete(key);
      this.expireTimers.delete(key);
    }, timeoutMs);

    this.expireTimers.set(key, timer);
  }

  async flushdb(): Promise<'OK'> {
    this.data.clear();
    // Clear all timers
    this.expireTimers.forEach(timer => clearTimeout(timer));
    this.expireTimers.clear();
    return 'OK';
  }

  on(event: string, callback: (...args: any[]) => void): this {
    // Mock event handlers - do nothing in mock mode
    if (event === 'ready') {
      // Simulate ready immediately
      setTimeout(() => callback(), 0);
    }
    return this;
  }

  async quit(): Promise<'OK'> {
    // Clear all timers on quit
    this.expireTimers.forEach(timer => clearTimeout(timer));
    this.expireTimers.clear();
    return 'OK';
  }

  defineCommand(name: string, definition: any) {
    // Store the command definition
    this.commands.set(name, definition);

    // Create a method for this command on the instance
    // This mimics how ioredis adds custom commands as methods
    // ioredis custom commands return Promises
    const commandFunction = async (key: string, ...args: any[]): Promise<any> => {
      // Special handling for the rateLimit command used by @fastify/rate-limit
      if (name === 'rateLimit') {
        const timeWindow = parseInt(args[0], 10) || 60000; // default 1 minute in ms
        const max = parseInt(args[1], 10) || 100;
        const ban = parseInt(args[2], 10);
        // args[3] would be continueExceeding

        // Increment the counter
        const current = parseInt((this.data.get(key) as string) || '0', 10) + 1;
        this.data.set(key, current.toString());

        // Set TTL if this is a new key
        if (current === 1) {
          this.scheduleExpiry(key, timeWindow);
        }

        // Return [current, ttl, isBanned]
        // TTL is the remaining time until the window expires
        const isBanned = ban > 0 && current - max > ban;
        return [current, timeWindow, isBanned ? 1 : 0];
      }

      // Default behavior for other commands
      return null;
    };

    // Add the command as a method
    (this as any)[name] = commandFunction;

    // Also store it as a named property for easy access
    if (name === 'rateLimit') {
      this.rateLimit = commandFunction;
    }

    return this;
  }

  async duplicate() {
    return new MockRedis();
  }

  // Multi/exec transaction support for rate limiter
  multi(): this {
    return this;
  }

  exec(callback?: (err: Error | null, replies: any[]) => void): Promise<any[]> {
    // Mock transaction - just return success
    if (callback) {
      callback(null, []);
    }
    return Promise.resolve([]);
  }

  // Pipeline support
  pipeline(): this {
    return this;
  }
}

/**
 * Redis connection singleton for BullMQ
 * Handles connection errors and reconnection logic
 */
let redisConnection: Redis | MockRedis | null = null;

export function getRedisConnection(): Redis | MockRedis {
  if (!redisConnection) {
    if (isMockMode()) {
      redisConnection = new MockRedis();
      logger.info('Mock Redis connection initialized (in-memory storage)');
    } else {
      if (!env.REDIS_URL) {
        throw new Error('REDIS_URL environment variable is required for queue functionality');
      }

      redisConnection = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null, // Required for BullMQ
        enableReadyCheck: false, // Required for BullMQ
        retryStrategy: (times) => {
          const delay = Math.min(times * 50, 2000);
          logger.warn(`Redis connection attempt ${times} failed. Retrying in ${delay}ms...`);
          return delay;
        },
      });

      // Handle connection events
      redisConnection.on('connect', () => {
        logger.info('Redis connection established');
      });

      redisConnection.on('ready', () => {
        logger.info('Redis connection ready');
      });

      redisConnection.on('error', (error) => {
        logger.error('Redis connection error:', error);
      });

      redisConnection.on('close', () => {
        logger.warn('Redis connection closed');
      });

      redisConnection.on('reconnecting', () => {
        logger.info('Redis reconnecting...');
      });
    }
  }

  return redisConnection;
}

/**
 * Close Redis connection gracefully
 */
export async function closeRedisConnection(): Promise<void> {
  if (redisConnection) {
    await redisConnection.quit();
    redisConnection = null;
    logger.info('Redis connection closed');
  }
}

/**
 * Reset Redis connection singleton (for testing purposes)
 * This allows tests to re-initialize Redis with different settings
 */
export function resetRedisConnection(): void {
  redisConnection = null;
}

/**
 * Get Redis connection options for BullMQ
 * Returns the connection object to be shared across queues and workers
 */
export function getRedisConnectionOptions() {
  const connection = getRedisConnection();
  return { connection };
}

// Export mock redis type
export { MockRedis };
