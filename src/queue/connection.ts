import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Redis connection singleton for BullMQ
 * Handles connection errors and reconnection logic
 */
let redisConnection: Redis | null = null;

export function getRedisConnection(): Redis {
  if (!redisConnection) {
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
 * Get Redis connection options for BullMQ
 * Returns the connection object to be shared across queues and workers
 */
export function getRedisConnectionOptions() {
  const connection = getRedisConnection();
  return { connection };
}
