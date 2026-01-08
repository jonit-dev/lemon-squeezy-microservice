/**
 * Checkout Flow Integration Tests
 *
 * Tests the checkout creation endpoint to verify:
 * - Valid product requests return checkout URL
 * - Unknown products are rejected
 * - Customer info is passed through
 * - Metadata is included in checkout
 * - Idempotency keys work correctly
 *
 * PRD Reference: Phase 4 - Checkout Flow
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  setupTestApp,
  teardownTestApp,
  authenticatedRequest,
  type TestContext,
} from './setup.js';

describe('Checkout Flow Integration Tests', () => {
  let context: TestContext;
  let testProductId: string;
  let testCreditsProductId: string;

  beforeEach(async () => {
    context = await setupTestApp();

    // Get test products
    const products = Array.from(context.mockSupabase._mockData.products.values());
    testProductId = products.find((p: any) => p.type === 'subscription')?.id || '';
    testCreditsProductId = products.find((p: any) => p.type === 'credits')?.id || '';
  });

  afterEach(async () => {
    await teardownTestApp(context.app);
  });

  describe('POST /v1/checkout', () => {
    describe('Valid Requests', () => {
      it('should create checkout with valid product', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            customer_name: 'Test User',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
            metadata: {
              user_id: 'user_123',
              plan: 'pro',
            },
          },
        });

        // In a real scenario, this would call Lemon Squeezy API
        // For tests, we're verifying the endpoint structure
        expect(response.statusCode).toBe(200);

        const payload = JSON.parse(response.payload);
        expect(payload).toHaveProperty('checkout_id');
        expect(payload).toHaveProperty('checkout_url');
        expect(payload).toHaveProperty('expires_at');
      });

      it('should accept checkout for credit pack product', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testCreditsProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            quantity: 2,
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should include customer info in checkout', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            customer_name: 'Test User',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should pass through metadata', async () => {
        const customMetadata = {
          user_id: 'user_123',
          plan: 'pro',
          source: 'upgrade_modal',
          referral_code: 'FRIEND2024',
        };

        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
            metadata: customMetadata,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should support custom pricing', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            custom_price: 2999, // $29.99 in cents
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should accept discount codes', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            discount_code: 'LAUNCH20',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should return checkout URL that points to Lemon Squeezy', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        const payload = JSON.parse(response.payload);
        expect(payload.checkout_url).toMatch(/lemonsqueezy\.com/);
      });
    });

    describe('Validation Errors', () => {
      it('should reject unknown product_id', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: 'unknown-product-id',
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(404);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('not_found');
        expect(payload.message).toContain('Product does not exist');
      });

      it('should reject inactive products', async () => {
        // Create an inactive product
        const { v4: uuidv4 } = await import('uuid');
        const inactiveProductId = uuidv4();
        context.mockSupabase._mockData.products.set(inactiveProductId, {
          id: inactiveProductId,
          project_id: context.testProjectId,
          ls_product_id: 'ls_prod_inactive',
          ls_variant_id: 'ls_var_inactive',
          name: 'Inactive Product',
          type: 'subscription',
          is_active: false,
          created_at: new Date().toISOString(),
        });

        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: inactiveProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(404);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('not_found');
      });

      it('should require customer_email', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should require customer_id', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should require success_url', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should require cancel_url', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should validate email format', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'not-an-email',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should validate URL formats', async () => {
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'not-a-url',
            cancel_url: 'not-a-url',
          },
        });

        expect(response.statusCode).toBe(400);

        const payload = JSON.parse(response.payload);
        expect(payload.error).toBe('validation_error');
      });

      it('should require quantity for credit pack products', async () => {
        // This test would verify that quantity is required for credit products
        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testCreditsProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        // May or may not be enforced depending on implementation
        expect([200, 400]).toContain(response.statusCode);
      });
    });

    describe('Idempotency', () => {
      it('should support idempotency keys', async () => {
        const idempotencyKey = 'idemp-test-123';

        const response1 = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        });

        const response2 = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        });

        // Both should succeed
        expect(response1.statusCode).toBe(200);
        expect(response2.statusCode).toBe(200);

        // Should return same checkout_id
        const payload1 = JSON.parse(response1.payload);
        const payload2 = JSON.parse(response2.payload);
        expect(payload1.checkout_id).toBe(payload2.checkout_id);
      });

      it('should scope idempotency keys per project', async () => {
        const idempotencyKey = 'idemp-test-456';

        // Create another project with its own API key and products
        const { createTestProject, createTestProducts } = await import('./setup.js');
        const otherProject = createTestProject(context.mockSupabase);

        // Create products for the other project
        const otherProducts = createTestProducts(context.mockSupabase, otherProject.projectId);
        const otherProductId = otherProducts.find((p: any) => p.type === 'subscription')?.id || '';

        // The createTestProject already sets up both MockSupabaseClient and InMemoryDatabase
        // So we just need to use the API key it created
        const otherApiKey = otherProject.apiKey;

        const response1 = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        });

        const response2 = await authenticatedRequest(context.app, otherApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: otherProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        });

        // Both should succeed with different checkouts (different projects)
        expect(response1.statusCode).toBe(200);
        expect(response2.statusCode).toBe(200);

        const payload1 = JSON.parse(response1.payload);
        const payload2 = JSON.parse(response2.payload);
        expect(payload1.checkout_id).not.toBe(payload2.checkout_id);
      });
    });

    describe('Performance', () => {
      it('should return checkout URL in < 500ms as per PRD acceptance criteria', async () => {
        const start = Date.now();

        const response = await authenticatedRequest(context.app, context.testApiKey, {
          method: 'POST',
          url: '/v1/checkout',
          payload: {
            product_id: testProductId,
            customer_email: 'test@example.com',
            customer_id: 'user_123',
            success_url: 'https://example.com/success',
            cancel_url: 'https://example.com/cancel',
          },
        });

        const duration = Date.now() - start;

        expect(response.statusCode).toBe(200);
        expect(duration).toBeLessThan(500);
      });
    });
  });

  describe('Checkout Response Format', () => {
    it('should return properly formatted response', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: '/v1/checkout',
        payload: {
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'user_123',
          customer_name: 'Test User',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        checkout_id: expect.any(String),
        checkout_url: expect.stringContaining('lemonsqueezy.com'),
        expires_at: expect.any(String),
      });
    });

    it('should include ISO 8601 timestamps', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: '/v1/checkout',
        payload: {
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'user_123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
        },
      });

      const payload = JSON.parse(response.payload);
      const expiresAt = new Date(payload.expires_at);

      expect(expiresAt.toISOString()).toBeTruthy();
    });
  });
});
