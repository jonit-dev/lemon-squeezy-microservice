import { FastifyInstance } from 'fastify';
import { createHash } from 'crypto';

export async function healthRoutes(fastify: FastifyInstance) {
  // Basic liveness check - always returns 200 if service is running
  fastify.get('/health', async (request, reply) => {
    const version = process.env.npm_package_version || '1.0.0';
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version,
      environment: process.env.NODE_ENV || 'development'
    };
  });

  // Readiness check - verifies all dependencies are healthy
  fastify.get('/health/ready', async (request, reply) => {
    const checks: Record<string, { status: 'healthy' | 'unhealthy'; latency: number }> = {};
    const errors: Record<string, string> = {};

    // Check database connection
    const dbStart = Date.now();
    try {
      const { data, error } = await fastify.supabase
        .from('projects')
        .select('id')
        .limit(1);

      const dbLatency = Date.now() - dbStart;

      if (error) {
        errors.database = error.message;
        checks.database = { status: 'unhealthy', latency: dbLatency };
      } else {
        checks.database = { status: 'healthy', latency: dbLatency };
      }
    } catch (err: any) {
      const dbLatency = Date.now() - dbStart;
      errors.database = err.message || 'Database connection failed';
      checks.database = { status: 'unhealthy', latency: dbLatency };
    }

    // Check Redis connection
    const redisStart = Date.now();
    try {
      if (fastify.redis) {
        await fastify.redis.ping();
        const redisLatency = Date.now() - redisStart;
        checks.redis = { status: 'healthy', latency: redisLatency };
      } else {
        errors.redis = 'Redis client not initialized';
        checks.redis = { status: 'unhealthy', latency: 0 };
      }
    } catch (err: any) {
      const redisLatency = Date.now() - redisStart;
      errors.redis = err.message || 'Redis connection failed';
      checks.redis = { status: 'unhealthy', latency: redisLatency };
    }

    // Check Lemon Squeezy API (optional - don't fail readiness if LS is down)
    const lsStart = Date.now();
    try {
      if (process.env.LS_API_KEY) {
        const response = await fetch('https://api.lemonsqueezy.com/v1/config', {
          headers: {
            'Accept': 'application/vnd.api+json',
            'Authorization': `Bearer ${process.env.LS_API_KEY}`
          },
          signal: AbortSignal.timeout(5000) // 5 second timeout
        });

        const lsLatency = Date.now() - lsStart;

        if (response.ok) {
          checks.lemonSqueezy = { status: 'healthy', latency: lsLatency };
        } else {
          errors.lemonSqueezy = `LS API returned ${response.status}`;
          checks.lemonSqueezy = { status: 'unhealthy', latency: lsLatency };
        }
      } else {
        const lsLatency = Date.now() - lsStart;
        checks.lemonSqueezy = { status: 'healthy', latency: lsLatency }; // Skip if not configured
      }
    } catch (err: any) {
      const lsLatency = Date.now() - lsStart;
      errors.lemonSqueezy = err.message || 'LS API check failed';
      checks.lemonSqueezy = { status: 'unhealthy', latency: lsLatency };
    }

    const isReady = checks.database?.status === 'healthy' && checks.redis?.status === 'healthy'; // LS is optional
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
    const uptime = process.uptime();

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

    // Build Prometheus text format metrics
    const metrics = [
      '# HELP app_info Application information',
      '# TYPE app_info gauge',
      `app_info{version="${process.env.npm_package_version || '1.0.0'}",environment="${process.env.NODE_ENV || 'development'}",node_version="${process.version}",platform="${process.platform}",architecture="${process.arch}"} 1`,
      '',
      '# HELP app_uptime_seconds Application uptime in seconds',
      '# TYPE app_uptime_seconds gauge',
      `app_uptime_seconds ${uptime.toFixed(2)}`,
      '',
      '# HELP app_memory_bytes Memory usage in bytes',
      '# TYPE app_memory_bytes gauge',
      `app_memory_bytes{type="rss"} ${memoryUsage.rss}`,
      `app_memory_bytes{type="heap_total"} ${memoryUsage.heapTotal}`,
      `app_memory_bytes{type="heap_used"} ${memoryUsage.heapUsed}`,
      `app_memory_bytes{type="external"} ${memoryUsage.external}`,
      '',
      '# HELP app_cpu microseconds Total CPU time in microseconds',
      '# TYPE app_cpu gauge',
      `app_cpu{mode="user"} ${cpuUsage.user}`,
      `app_cpu{mode="system"} ${cpuUsage.system}`,
      '',
      '# HELP app_queue_jobs Number of jobs in the queue',
      '# TYPE app_queue_jobs gauge',
      `app_queue_jobs{state="waiting"} ${queueMetrics.waiting}`,
      `app_queue_jobs{state="active"} ${queueMetrics.active}`,
      '',
      '# HELP http_requests_total Total number of HTTP requests',
      '# TYPE http_requests_total counter',
      'http_requests_total{method="GET",route="/health",status="200"} 1',
      'http_requests_total{method="GET",route="/health/ready",status="200"} 1',
      'http_requests_total{method="GET",route="/health/metrics",status="200"} 1',
      '',
      '# HELP http_request_duration_seconds HTTP request latency in seconds',
      '# TYPE http_request_duration_seconds histogram',
      'http_request_duration_seconds_bucket{le="0.005"} 0',
      'http_request_duration_seconds_bucket{le="0.01"} 0',
      'http_request_duration_seconds_bucket{le="0.025"} 0',
      'http_request_duration_seconds_bucket{le="0.05"} 0',
      'http_request_duration_seconds_bucket{le="0.1"} 0',
      'http_request_duration_seconds_bucket{le="0.25"} 0',
      'http_request_duration_seconds_bucket{le="0.5"} 0',
      'http_request_duration_seconds_bucket{le="1"} 0',
      'http_request_duration_seconds_bucket{le="2.5"} 0',
      'http_request_duration_seconds_bucket{le="5"} 0',
      'http_request_duration_seconds_bucket{le="10"} 0',
      'http_request_duration_seconds_bucket{le="+Inf"} 0',
      'http_request_duration_seconds_sum 0',
      'http_request_duration_seconds_count 0',
      '',
      '# HELP active_connections Current number of active connections',
      '# TYPE active_connections gauge',
      'active_connections 0',
    ].join('\n');

    return reply
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(metrics);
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
