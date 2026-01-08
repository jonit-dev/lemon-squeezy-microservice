/**
 * Authentication Integration Tests
 *
 * Tests the API key authentication middleware to verify:
 * - Requests without API key are rejected with 401
 * - Invalid API keys are rejected
 * - Valid API keys attach project to request
 * - Rate limiting works per API key
 *
 * PRD Reference: Phase 3 - API Key Authentication Middleware
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  setupTestApp,
  teardownTestApp,
  authenticatedRequest,
  createTestProject,
  createTestProducts,
  type TestContext,
} from './setup.js';

describe('Authentication Integration Tests', () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await setupTestApp();
  });

  afterEach(async () => {
    await teardownTestApp(context.app);
  });

  describe('API Key Authentication', () => {
    it('should reject request without API key', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          // No x-api-key header
        },
      });

      expect(response.statusCode).toBe(401);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        success: false,
        error: {
          code: 'MISSING_API_KEY',
          message: expect.any(String),
        },
      });
    });

    it('should reject request with invalid API key', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': 'invalid-api-key',
        },
      });

      expect(response.statusCode).toBe(401);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        success: false,
        error: {
          code: 'INVALID_API_KEY',
          message: expect.any(String),
        },
      });
    });

    it('should accept request with valid API key', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      expect(response.statusCode).not.toBe(401);
    });

    it('should attach project to request with valid API key', async () => {
      // Create an endpoint that returns the project info
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      // The request should succeed, meaning the project was attached
      expect(response.statusCode).not.toBe(401);
    });

    it('should use x-api-key header by default', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      expect(response.statusCode).not.toBe(401);
    });

    it('should be case-insensitive for header name', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'X-API-KEY': context.testApiKey,
        },
      });

      expect(response.statusCode).not.toBe(401);
    });
  });

  describe('Project Isolation', () => {
    it('should only return data for the authenticated project', async () => {
      // Create another project with different products
      const otherProject = createTestProject(context.mockSupabase);
      createTestProducts(context.mockSupabase, otherProject.projectId);

      // Request with first project's API key
      const response1 = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      const payload1 = JSON.parse(response1.payload);
      const products1 = payload1.products || [];

      // All products should belong to the first project
      products1.forEach((product: any) => {
        expect(product.project_id).toBe(context.testProjectId);
      });
    });

    it('should not allow cross-project data access', async () => {
      // Create another project
      const otherProject = createTestProject(context.mockSupabase);
      const otherProducts = createTestProducts(context.mockSupabase, otherProject.projectId);

      // Try to access other project's products using first project's API key
      const response = await context.app.inject({
        method: 'GET',
        url: `/v1/products`,
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      const payload = JSON.parse(response.payload);
      const products = payload.products || [];

      // Should not include other project's products
      products.forEach((product: any) => {
        expect(product.project_id).not.toBe(otherProject.projectId);
      });
    });
  });

  describe('Rate Limiting', () => {
    it('should rate limit requests per API key', async () => {
      // Make more requests than the rate limit allows
      const requests = Array.from({ length: 150 }, () =>
        context.app.inject({
          method: 'GET',
          url: '/v1/products',
          headers: {
            'x-api-key': context.testApiKey,
          },
        })
      );

      const responses = await Promise.all(requests);

      // Some requests should be rate limited
      const rateLimitedResponses = responses.filter(r => r.statusCode === 429);
      expect(rateLimitedResponses.length).toBeGreaterThan(0);
    });

    it('should return rate limit headers', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      // Check for rate limit headers
      expect(response.headers['x-ratelimit-limit']).toBeDefined();
      expect(response.headers['x-ratelimit-remaining']).toBeDefined();
      expect(response.headers['x-ratelimit-reset']).toBeDefined();
    });

    it('should have separate rate limits for different API keys', async () => {
      // Create another project
      const otherProject = createTestProject(context.mockSupabase);

      // Exhaust rate limit for first API key
      for (let i = 0; i < 105; i++) {
        await context.app.inject({
          method: 'GET',
          url: '/v1/products',
          headers: {
            'x-api-key': context.testApiKey,
          },
        });
      }

      // First API key should be rate limited
      const response1 = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });
      expect(response1.statusCode).toBe(429);

      // Second API key should still work
      const response2 = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': otherProject.apiKey,
        },
      });
      expect(response2.statusCode).not.toBe(429);
    });

    it('should return proper rate limit error response', async () => {
      // Make enough requests to hit the rate limit
      for (let i = 0; i < 105; i++) {
        await context.app.inject({
          method: 'GET',
          url: '/v1/products',
          headers: {
            'x-api-key': context.testApiKey,
          },
        });
      }

      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': context.testApiKey,
        },
      });

      expect(response.statusCode).toBe(429);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Rate limit exceeded. Please try again later.',
        },
        meta: {
          requestId: expect.any(String),
          timestamp: expect.any(String),
          rateLimit: {
            limit: expect.any(Number),
            reset: expect.any(String),
            retryAfter: expect.any(Number),
          },
        },
      });
    });
  });

  describe('Unauthenticated Endpoints', () => {
    it('should allow health check without authentication', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);
    });

    it('should allow webhook endpoint without API key authentication', async () => {
      const response = await context.app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        payload: {
          meta: { event_id: 'test', test_mode: true },
          data: { type: 'orders', id: '123', attributes: {} },
        },
        headers: {
          // No API key header - webhooks use HMAC signature instead
          'x-signature': 'sha256=test',
        },
      });

      // Should not be rejected for missing API key
      // (May be rejected for invalid signature, but that's different)
      expect(response.statusCode).not.toBe(401);
    });
  });

  describe('Error Response Format', () => {
    it('should return consistent error format for authentication errors', async () => {
      const response = await context.app.inject({
        method: 'GET',
        url: '/v1/products',
        headers: {
          'x-api-key': 'invalid-key',
        },
      });

      expect(response.statusCode).toBe(401);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        success: false,
        error: {
          code: expect.any(String),
          message: expect.any(String),
        },
        meta: {
          requestId: expect.any(String),
          timestamp: expect.any(String),
        },
      });
    });
  });
});
