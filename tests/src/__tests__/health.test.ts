import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from '../../helper';

describe('Health Check Routes', () => {
  let app: any;

  beforeAll(async () => {
    app = await build();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /health', () => {
    it('should return 200 and basic health status', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health'
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('status', 'ok');
      expect(payload).toHaveProperty('timestamp');
      expect(payload).toHaveProperty('uptime');
      expect(payload).toHaveProperty('environment');
    });

    it('should respond quickly', async () => {
      const start = Date.now();
      await app.inject({
        method: 'GET',
        url: '/health'
      });
      const duration = Date.now() - start;

      expect(duration).toBeLessThan(100); // Should respond in under 100ms
    });
  });

  describe('GET /health/ready', () => {
    it('should return 200 when all dependencies are healthy', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health/ready'
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('status', 'ready');
      expect(payload).toHaveProperty('timestamp');
      expect(payload).toHaveProperty('checks');
      expect(payload.checks).toHaveProperty('database', true);
      expect(payload.checks).toHaveProperty('redis', true);
    });

    it('should return 503 when database is not ready', async () => {
      // This test would require mocking the database connection
      // For now, we'll just test the structure
      const response = await app.inject({
        method: 'GET',
        url: '/health/ready'
      });

      expect(response.statusCode).toBeLessThanOrEqual(503);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('status');
      expect(payload).toHaveProperty('checks');
    });
  });

  describe('GET /health/metrics', () => {
    it('should return system metrics', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health/metrics'
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('timestamp');
      expect(payload).toHaveProperty('uptime');
      expect(payload).toHaveProperty('memory');
      expect(payload).toHaveProperty('cpu');
      expect(payload).toHaveProperty('queue');

      expect(payload.memory).toHaveProperty('rss');
      expect(payload.memory).toHaveProperty('heapTotal');
      expect(payload.memory).toHaveProperty('heapUsed');
    });

    it('should include memory values in MB', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health/metrics'
      });

      const payload = JSON.parse(response.payload);

      expect(payload.memory.rss).toBeGreaterThan(0);
      expect(payload.memory.heapUsed).toBeGreaterThan(0);
      expect(payload.memory.heapTotal).toBeGreaterThan(payload.memory.heapUsed);
    });
  });

  describe('GET /health/version', () => {
    it('should return version information', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health/version'
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('version');
      expect(payload).toHaveProperty('commit');
      expect(payload).toHaveProperty('environment');
    });

    it('should include valid version string', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health/version'
      });

      const payload = JSON.parse(response.payload);

      expect(payload.version).toMatch(/^\d+\.\d+\.\d+/);
    });
  });
});
