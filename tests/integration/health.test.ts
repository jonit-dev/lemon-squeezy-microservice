/**
 * Health Check Integration Tests
 *
 * Tests the health check endpoints to verify:
 * - Basic health endpoint responds correctly
 * - Ready endpoint checks all dependencies
 * - Metrics endpoint returns proper format
 *
 * PRD Reference: Phase 1 - Project Scaffold & Core Infrastructure
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setupTestApp, teardownTestApp, type TestContext } from './setup.js';

describe('Health Check Integration Tests', () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await setupTestApp();
  });

  afterEach(async () => {
    await teardownTestApp(context.app);
  });

  describe('GET /health', () => {
    it('should return 200 and basic health status', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toHaveProperty('status', 'ok');
      expect(payload).toHaveProperty('timestamp');
      expect(payload).toHaveProperty('version');
    });

    it('should respond quickly (< 50ms as per PRD acceptance criteria)', async () => {
      const start = Date.now();
      await context.app.inject({
        method: 'GET',
        url: '/health',
      });
      const duration = Date.now() - start;

      expect(duration).toBeLessThan(50);
    });

    it('should not require authentication', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);
    });
  });

  describe('GET /health/ready', () => {
    it('should return 200 when all dependencies are healthy', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/ready',
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toHaveProperty('status', 'ready');
      expect(payload).toHaveProperty('checks');
      expect(payload.checks).toHaveProperty('database');
      expect(payload.checks).toHaveProperty('redis');
      expect(payload.checks).toHaveProperty('lemonSqueezy');
    });

    it('should include database connection status', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/ready',
      });

      const payload = JSON.parse(response.payload);
      expect(payload.checks.database).toHaveProperty('status');
      expect(payload.checks.database).toHaveProperty('latency');
    });

    it('should include Redis connection status', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/ready',
      });

      const payload = JSON.parse(response.payload);
      expect(payload.checks.redis).toHaveProperty('status');
      expect(payload.checks.redis).toHaveProperty('latency');
    });

    it('should not require authentication', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/ready',
      });

      expect(response.statusCode).not.toBe(401);
    });
  });

  describe('GET /health/metrics', () => {
    it('should return Prometheus-compatible metrics', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/metrics',
      });

      expect(response.statusCode).toBe(200);

      // Verify text/plain content type for Prometheus
      expect(response.headers['content-type']).toContain('text/plain');
    });

    it('should include request count metrics', async () => {
      // Make some requests first
      await context.app.inject({ method: 'GET', url: '/health' });
      await context.app.inject({ method: 'GET', url: '/health' });

      const response = await context.app.inject({
        method: 'GET',
        url: '/health/metrics',
      });

      const metrics = response.payload;
      expect(metrics).toContain('http_requests_total');
    });

    it('should include response time metrics', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/metrics',
      });

      const metrics = response.payload;
      expect(metrics).toContain('http_request_duration_seconds');
    });

    it('should include active connections gauge', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/metrics',
      });

      const metrics = response.payload;
      expect(metrics).toContain('active_connections');
    });

    it('should not require authentication', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health/metrics',
      });

      expect(response.statusCode).not.toBe(401);
    });
  });

  describe('Health Check Response Format', () => {
    it('should return JSON with correct structure', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health',
      });

      const payload = JSON.parse(response.payload);

      expect(payload).toMatchObject({
        status: 'ok',
        timestamp: expect.any(String),
        version: expect.any(String),
      });
    });

    it('should include ISO 8601 timestamp', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health',
      });

      const payload = JSON.parse(response.payload);
      const timestamp = new Date(payload.timestamp);

      // Verify it's a valid date
      expect(timestamp.toISOString()).toBeTruthy();
    });
  });

  describe('Health Check Performance', () => {
    it('should handle concurrent health check requests', async () => {
      const requests = Array.from({ length: 100 }, () =>
        context.app.inject({
          method: 'GET',
          url: '/health',
        })
      );

      const responses = await Promise.all(requests);

      responses.forEach(response => {
        expect(response.statusCode).toBe(200);
      });
    });

    it('should maintain response time under load', async () => {
      const start = Date.now();

      await Promise.all(
        Array.from({ length: 50 }, () =>
          context.app.inject({
            method: 'GET',
            url: '/health',
          })
        )
      );

      const duration = Date.now() - start;

      // Average should be less than 10ms per request
      expect(duration / 50).toBeLessThan(10);
    });
  });
});
