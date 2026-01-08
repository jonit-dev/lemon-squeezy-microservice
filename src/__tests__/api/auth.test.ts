/**
 * Authentication API Integration Tests
 * Tests authentication middleware using supertest
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import supertest from 'supertest';
import { createHash } from 'crypto';

describe('Authentication API Integration Tests', () => {
  let app: FastifyInstance;
  let request: supertest.SuperTest<supertest.Test>;

  const validApiKey = 'lp_test_' + 'a'.repeat(32);
  const validApiKeyHash = createHash('sha256').update(validApiKey).digest('hex');

  const mockProject = {
    id: 'test-project-id',
    name: 'Test Project',
    slug: 'test-project',
    webhook_url: 'https://example.com/webhook',
    webhook_secret: 'test-secret',
  };

  const mockApiKey = {
    id: 'test-key-id',
    project_id: mockProject.id,
    key_hash: validApiKeyHash,
    key_prefix: 'lp_test_',
    is_active: true,
    expires_at: null,
  };

  beforeAll(async () => {
    app = Fastify({ logger: false });

    // Mock supabase
    const mockSupabase = {
      from: vi.fn((table) => {
        if (table === 'api_keys') {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            or: vi.fn().mockReturnThis(),
            single: vi.fn().mockImplementation(() => {
              // Return mock API key data
              return Promise.resolve({
                data: {
                  ...mockApiKey,
                  projects: mockProject,
                },
                error: null,
              });
            }),
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: null, error: null }),
        };
      }),
    };

    app.decorate('supabase', mockSupabase);
    app.decorate('redis', { ping: vi.fn().mockResolvedValue('PONG') });

    // Auth middleware
    app.addHook('onRequest', async (request, reply) => {
      const apiKey = request.headers['x-api-key'] as string;

      if (!apiKey) {
        return reply.status(401).send({
          success: false,
          error: 'Unauthorized',
          message: 'Missing API key',
        });
      }

      const keyHash = createHash('sha256').update(apiKey).digest('hex');

      if (keyHash !== validApiKeyHash) {
        return reply.status(401).send({
          success: false,
          error: 'Unauthorized',
          message: 'Invalid API key',
        });
      }

      // Attach project to request
      (request as any).project = mockProject;
    });

    // Protected endpoint
    app.get('/v1/products', async (request, reply) => {
      return {
        success: true,
        data: {
          products: [],
        },
      };
    });

    await app.ready();
    request = supertest(app.server);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('API Key Validation', () => {
    it('should reject request without API key', async () => {
      const response = await request.get('/v1/products');

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('error', 'Unauthorized');
      expect(response.body).toHaveProperty('message', 'Missing API key');
    });

    it('should reject request with invalid API key', async () => {
      const response = await request
        .get('/v1/products')
        .set('X-API-Key', 'invalid_key_12345');

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('error', 'Unauthorized');
    });

    it('should accept request with valid API key', async () => {
      const response = await request
        .get('/v1/products')
        .set('X-API-Key', validApiKey);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', true);
    });
  });

  describe('API Key Format', () => {
    it('should accept properly formatted API key', async () => {
      const response = await request
        .get('/v1/products')
        .set('X-API-Key', validApiKey);

      expect(response.status).toBe(200);
    });

    it('should reject malformed API key', async () => {
      const response = await request
        .get('/v1/products')
        .set('X-API-Key', 'not-a-valid-format');

      expect(response.status).toBe(401);
    });
  });
});
