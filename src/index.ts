/**
 * LemonPay Microservice - Main Application Entry Point
 * Built with Fastify
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { createClient } from '@supabase/supabase-js';
import { Redis } from 'ioredis';
import { logger } from './utils/logger.js';
import { getSupabaseClient } from './db/client.js';
import { getRedisConnection, closeRedisConnection } from './queue/connection.js';
import {
  initializeQueues,
  closeQueues,
  getWebhookQueue,
  getQueueStats,
} from './queue/index.js';
import { Database } from './types/database.js';
import { authMiddleware } from './middleware/auth.js';

// Route modules
import { healthRoutes } from './routes/health.js';
import { checkoutRoutes } from './routes/checkout.js';
import { productRoutes } from './routes/products.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { transactionRoutes } from './routes/transactions.js';
import { customerRoutes } from './routes/customers.js';
import { registerWebhookRoutes } from './routes/webhooks/lemonsqueezy.js';
import projectRoutes from './routes/projects.js';

/**
 * Generate a unique request ID
 */
function generateRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Create and configure the Fastify application
 */
async function createApp() {
  const app = Fastify({
    logger: false, // We use our own pino logger
    trustProxy: true,
    requestIdHeader: 'x-request-id',
    genReqId: () => generateRequestId(),
    disableRequestLogging: true,
  });

  // Initialize Supabase client
  const supabase = getSupabaseClient() as unknown as Database;
  app.decorate('supabase', supabase);

  // Initialize Redis connection
  const redis = getRedisConnection();
  app.decorate('redis', redis);

  // Initialize webhook queue
  const webhookQueue = getWebhookQueue();
  app.decorate('webhookQueue', webhookQueue);

  // Register global plugins
  await app.register(cors, {
    origin: process.env.CORS_ORIGIN || '*',
    credentials: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    global: true,
  });

  /**
   * Register routes WITHOUT rate limiting FIRST
   *
   * In Fastify, plugins affect routes registered AFTER them.
   * To exclude routes from rate limiting, register them before the rate-limit plugin.
   *
   * Routes without rate limiting:
   * - Health check endpoints (for monitoring tools)
   * - Webhook endpoints (Lemon Squeezy webhooks with HMAC signature)
   */

  // Register health check routes (no authentication, no rate limiting)
  await app.register(healthRoutes, { prefix: '/' });

  // Register webhook routes (no authentication, no rate limiting - use HMAC signature)
  await registerWebhookRoutes(app as any, supabase);

  /**
   * Rate Limiting Configuration
   *
   * Per PRD Section 2.3 and Phase 3:
   * - Rate limiting should be per API key (100 req/min default)
   * - Uses Redis for distributed rate limiting
   * - Returns proper headers: X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset
   * - Health check endpoints are NOT rate limited (registered before this plugin)
   * - Webhook endpoints are NOT rate limited (registered before this plugin)
   *
   * All routes registered AFTER this point will be rate limited
   */
  await app.register(rateLimit, {
    max: 100, // requests per window (per API key)
    timeWindow: '1 minute',
    cache: 10000, // number of requests to remember
    allowList: ['127.0.0.1', '::1'], // whitelist localhost for development
    redis: redis, // use Redis for distributed rate limiting
    skipOnError: false, // throw error if Redis fails (fail secure)
    continueExceeding: true,

    // Use API key for rate limiting (per PRD requirement)
    keyGenerator: (request) => {
      // If request has authenticated API key, use it for rate limiting
      // This ensures rate limiting is per API key, not per IP
      if ((request as any).project?.id) {
        return `apikey:${(request as any).project.id}`;
      }
      // Fallback to IP address for unauthenticated requests
      return request.ip;
    },

    // Custom error response for rate limit exceeded
    errorResponseBuilder: (request, context) => {
      return {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Rate limit exceeded. Please try again later.',
        },
        meta: {
          requestId: request.id,
          timestamp: new Date(),
          rateLimit: {
            limit: context.limit,
            reset: new Date(Date.now() + context.ttl),
            retryAfter: Math.ceil(context.ttl / 1000), // seconds until reset
          },
        },
      };
    },

    // Add rate limit headers to all responses
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true, // timestamp when limit resets
      'retry-after': true,
    },
  });

  // Add custom request logging hook
  app.addHook('onRequest', async (request, reply) => {
    request.startTime = Date.now();
  });

  app.addHook('onResponse', async (request, reply) => {
    const duration = Date.now() - (request.startTime as number);
    logger.info({
      method: request.method,
      url: request.url,
      statusCode: reply.statusCode,
      duration: `${duration}ms`,
      requestId: request.id,
    });
  });

  /**
   * Register API routes WITH rate limiting and authentication
   *
   * All routes registered here will be:
   * 1. Rate limited (100 req/min per API key)
   * 2. Authenticated (require valid API key)
   */
  await app.register(async function (fastify) {
    fastify.addHook('onRequest', authMiddleware);

    // Checkout routes
    await fastify.register(checkoutRoutes);

    // Product routes
    await fastify.register(productRoutes);

    // Subscription routes
    await fastify.register(subscriptionRoutes);

    // Transaction routes
    await fastify.register(transactionRoutes);

    // Customer routes
    await fastify.register(customerRoutes);
  }, { prefix: '/' });

  // Register admin routes (separate authentication, with rate limiting)
  await app.register(async function (fastify) {
    // Convert Express router to Fastify routes
    fastify.all('/admin/*', async (request, reply) => {
      // For now, return a simple response
      // TODO: Convert Express routes to Fastify
      return reply.status(501).send({
        error: 'not_implemented',
        message: 'Admin routes are being migrated to Fastify',
      });
    });
  });

  // Set up error handler
  app.setErrorHandler((error, request, reply) => {
    logger.error({
      error: error.message,
      stack: error.stack,
      url: request.url,
      method: request.method,
      requestId: request.id,
    }, 'Unhandled error');

    reply.status(error.statusCode || 500).send({
      success: false,
      error: {
        code: error.code || 'INTERNAL_ERROR',
        message: error.message || 'An unexpected error occurred',
      },
      meta: {
        requestId: request.id,
        timestamp: new Date(),
      },
    });
  });

  // Set up 404 handler
  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint not found.',
      },
      meta: {
        requestId: request.id,
        timestamp: new Date(),
      },
    });
  });

  // Graceful shutdown handlers
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received');

    try {
      // Stop accepting new connections
      await app.close();
      logger.info('HTTP server closed');

      // Close queues and workers
      await closeQueues();
      logger.info('Queues and workers closed');

      // Close Redis connection
      await closeRedisConnection();
      logger.info('Redis connection closed');

      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error({ error }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Handle uncaught errors
  process.on('uncaughtException', (error) => {
    logger.error({ error }, 'Uncaught exception');
    shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason, promise) => {
    logger.error({ reason, promise }, 'Unhandled rejection');
    shutdown('unhandledRejection');
  });

  return app;
}

/**
 * Start the server
 */
async function startServer() {
  try {
    // Initialize queues and workers
    await initializeQueues();

    // Create Fastify app
    const app = await createApp();

    // Start listening
    const port = parseInt(process.env.PORT || '3000', 10);
    const host = process.env.HOST || '0.0.0.0';

    await app.listen({ port, host });

    logger.info({
      port,
      host,
      environment: process.env.NODE_ENV || 'development',
    }, 'LemonPay Microservice started');

    logger.info(`Health check: http://localhost:${port}/health`);
    logger.info(`Health ready: http://localhost:${port}/health/ready`);
    logger.info(`Health metrics: http://localhost:${port}/health/metrics`);
    logger.info(`Checkout API: POST http://localhost:${port}/v1/checkout`);
    logger.info(`Webhook endpoint: POST http://localhost:${port}/webhooks/lemonsqueezy`);

  } catch (error) {
    logger.error({ error }, 'Failed to start server');
    process.exit(1);
  }
}

// Start server if this file is run directly
// Handle both file:// protocol and direct paths for ES modules
const isMainModule = import.meta.url === new URL(process.argv[1], 'file://').href ||
                      import.meta.url === `file://${process.argv[1]}`;

if (isMainModule) {
  startServer();
}

export { createApp, startServer };
