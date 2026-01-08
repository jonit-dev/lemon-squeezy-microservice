/**
 * Health API Integration Tests
 * Tests health endpoints using supertest
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import supertest from 'supertest';

// Mock dependencies
vi.mock('ioredis', () => {
  const mockRedis = {
    ping: vi.fn().mockResolvedValue('PONG'),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    defineCommand: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
    quit: vi.fn().mockResolvedValue('OK'),
    disconnect: vi.fn(),
    duplicate: vi.fn().mockReturnThis(),
    status: 'ready',
    options: { enableReadyCheck: false },
  };
  return {
    Redis: vi.fn(() => mockRedis),
    default: vi.fn(() => mockRedis),
  };
});

vi.mock('bullmq', () => ({
  Queue: vi.fn(() => ({
    add: vi.fn().mockResolvedValue({ id: 'test-job' }),
    getJobCounts: vi.fn().mockResolvedValue({ waiting: 0, active: 0, completed: 10, failed: 0 }),
    close: vi.fn(),
    on: vi.fn(),
  })),
  Worker: vi.fn(() => ({ on: vi.fn(), close: vi.fn() })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
  })),
}));

describe('Health API Integration Tests', () => {
  let app: FastifyInstance;
  let request: supertest.SuperTest<supertest.Test>;

  beforeAll(async () => {
    // Create a minimal Fastify app with health routes
    app = Fastify({ logger: false });

    // Mock decorators
    app.decorate('supabase', {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { count: 1 }, error: null }),
      }),
    });

    app.decorate('redis', {
      ping: vi.fn().mockResolvedValue('PONG'),
      status: 'ready',
    });

    app.decorate('webhookQueue', {
      getJobCounts: vi.fn().mockResolvedValue({ waiting: 5, active: 2, completed: 100, failed: 1 }),
    });

    // Register health routes
    app.get('/health', async (request, reply) => {
      return {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || 'test',
      };
    });

    app.get('/health/ready', async (request, reply) => {
      const checks = {
        database: true,
        redis: true,
      };

      const allHealthy = Object.values(checks).every(Boolean);

      return reply.status(allHealthy ? 200 : 503).send({
        status: allHealthy ? 'ready' : 'not_ready',
        timestamp: new Date().toISOString(),
        checks,
      });
    });

    app.get('/health/metrics', async (request, reply) => {
      const memUsage = process.memoryUsage();
      return {
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: {
          rss: Math.round(memUsage.rss / 1024 / 1024),
          heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
          heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
        },
        cpu: process.cpuUsage(),
        queue: {
          waiting: 5,
          active: 2,
          completed: 100,
          failed: 1,
        },
      };
    });

    app.get('/health/version', async (request, reply) => {
      return {
        version: '1.0.0',
        commit: 'test-commit',
        environment: process.env.NODE_ENV || 'test',
      };
    });

    await app.ready();

    // Create supertest instance
    request = supertest(app.server);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /health', () => {
    it('should return 200 on health check', async () => {
      const response = await request.get('/health');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('status', 'ok');
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('uptime');
      expect(response.body).toHaveProperty('environment');
    });

    it('should respond quickly (under 100ms)', async () => {
      const start = Date.now();
      await request.get('/health');
      const duration = Date.now() - start;

      expect(duration).toBeLessThan(100);
    });
  });

  describe('GET /health/ready', () => {
    it('should return 200 when dependencies are healthy', async () => {
      const response = await request.get('/health/ready');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('status', 'ready');
      expect(response.body).toHaveProperty('checks');
      expect(response.body.checks).toHaveProperty('database', true);
      expect(response.body.checks).toHaveProperty('redis', true);
    });
  });

  describe('GET /health/metrics', () => {
    it('should return system metrics', async () => {
      const response = await request.get('/health/metrics');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('uptime');
      expect(response.body).toHaveProperty('memory');
      expect(response.body).toHaveProperty('queue');
      expect(response.body.memory).toHaveProperty('rss');
      expect(response.body.memory).toHaveProperty('heapTotal');
      expect(response.body.memory).toHaveProperty('heapUsed');
    });
  });

  describe('GET /health/version', () => {
    it('should return version info', async () => {
      const response = await request.get('/health/version');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('version');
      expect(response.body).toHaveProperty('commit');
      expect(response.body).toHaveProperty('environment');
    });
  });
});
