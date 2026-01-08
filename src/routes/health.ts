import { FastifyInstance } from 'fastify';
import { createHash } from 'crypto';

export async function healthRoutes(fastify: FastifyInstance) {
  // Basic liveness check - always returns 200 if service is running
  fastify.get('/health', async (request, reply) => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || 'development'
    };
  });

  // Readiness check - verifies all dependencies are healthy
  fastify.get('/health/ready', async (request, reply) => {
    const checks = {
      database: false,
      redis: false,
      lemonSqueezy: false
    };

    const errors: Record<string, string> = {};

    // Check database connection
    try {
      const { data, error } = await fastify.supabase
        .from('projects')
        .select('id')
        .limit(1);

      if (error) {
        errors.database = error.message;
      } else {
        checks.database = true;
      }
    } catch (err: any) {
      errors.database = err.message || 'Database connection failed';
    }

    // Check Redis connection
    try {
      if (fastify.redis) {
        await fastify.redis.ping();
        checks.redis = true;
      } else {
        errors.redis = 'Redis client not initialized';
      }
    } catch (err: any) {
      errors.redis = err.message || 'Redis connection failed';
    }

    // Check Lemon Squeezy API (optional - don't fail readiness if LS is down)
    try {
      if (process.env.LS_API_KEY) {
        const response = await fetch('https://api.lemonsqueezy.com/v1/config', {
          headers: {
            'Accept': 'application/vnd.api+json',
            'Authorization': `Bearer ${process.env.LS_API_KEY}`
          },
          signal: AbortSignal.timeout(5000) // 5 second timeout
        });

        if (response.ok) {
          checks.lemonSqueezy = true;
        } else {
          errors.lemonSqueezy = `LS API returned ${response.status}`;
        }
      } else {
        checks.lemonSqueezy = true; // Skip if not configured
      }
    } catch (err: any) {
      errors.lemonSqueezy = err.message || 'LS API check failed';
    }

    const isReady = checks.database && checks.redis; // LS is optional
    const statusCode = isReady ? 200 : 503;

    return reply.code(statusCode).send({
      status: isReady ? 'ready' : 'not_ready',
      timestamp: new Date().toISOString(),
      checks,
      errors: Object.keys(errors).length > 0 ? errors : undefined
    });
  });

  // Metrics endpoint for monitoring
  fastify.get('/health/metrics', async (request, reply) => {
    const memoryUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();

    // Get basic metrics from the application
    let queueMetrics = { waiting: 0, active: 0 };
    try {
      if (fastify.webhookQueue) {
        const counts = await fastify.webhookQueue.getJobCounts();
        queueMetrics = {
          waiting: counts.waiting || 0,
          active: counts.active || 0
        };
      }
    } catch (err) {
      // Queue metrics are optional
    }

    return {
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: {
        rss: Math.round(memoryUsage.rss / 1024 / 1024), // MB
        heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024), // MB
        heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024), // MB
        external: Math.round(memoryUsage.external / 1024 / 1024) // MB
      },
      cpu: {
        user: cpuUsage.user,
        system: cpuUsage.system
      },
      queue: queueMetrics,
      environment: process.env.NODE_ENV || 'development',
      nodeVersion: process.version,
      platform: process.platform,
      architecture: process.arch
    };
  });

  // Version endpoint
  fastify.get('/health/version', async (request, reply) => {
    const version = process.env.npm_package_version || '1.0.0';
    const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || 'unknown';

    return {
      version,
      commit,
      buildTime: process.env.BUILD_TIME || new Date().toISOString(),
      environment: process.env.NODE_ENV || 'development'
    };
  });
}
