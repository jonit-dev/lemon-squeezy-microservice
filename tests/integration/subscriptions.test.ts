/**
 * Subscription Lifecycle Integration Tests
 *
 * Tests the subscription management endpoints to verify:
 * - List subscriptions with filters
 * - Cancel subscription (immediately and at period end)
 * - Resume subscription
 * - Pause subscription
 * - Change subscription plan
 *
 * PRD Reference: Phase 7 - Subscription & Transaction Management
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import {
  setupTestApp,
  teardownTestApp,
  authenticatedRequest,
  type TestContext,
} from './setup.js';

describe('Subscription Lifecycle Integration Tests', () => {
  let context: TestContext;
  let testProductId: string;
  let testCustomerId: string;
  let testSubscriptionId: string;

  beforeEach(async () => {
    context = await setupTestApp();

    // Get test product
    const products = Array.from(context.mockSupabase._mockData.products.values());
    testProductId = products.find((p: any) => p.type === 'subscription')?.id || '';

    // Create test customer
    testCustomerId = uuidv4();
    context.mockSupabase._mockData.customers.set(testCustomerId, {
      id: testCustomerId,
      project_id: context.testProjectId,
      external_id: 'user_123',
      ls_customer_id: 'ls_cust_123',
      email: 'test@example.com',
      name: 'Test User',
      metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    // Create test subscription
    testSubscriptionId = uuidv4();
    context.mockSupabase._mockData.subscriptions.set(testSubscriptionId, {
      id: testSubscriptionId,
      project_id: context.testProjectId,
      customer_id: testCustomerId,
      product_id: testProductId,
      ls_subscription_id: 'ls_sub_123',
      ls_variant_id: 'ls_var_456',
      status: 'active',
      cancel_at_period_end: false,
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      paused_at: null,
      cancelled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  });

  afterEach(async () => {
    await teardownTestApp(context.app);
  });

  describe('GET /v1/subscriptions', () => {
    it('should list subscriptions for authenticated project', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions',
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toHaveProperty('subscriptions');
      expect(Array.isArray(payload.subscriptions)).toBe(true);
    });

    it('should filter subscriptions by customer_id', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: `/v1/subscriptions?customer_id=${testCustomerId}`,
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload.subscriptions).toHaveLength(1);
      expect(payload.subscriptions[0].customer_id).toBe(testCustomerId);
    });

    it('should filter subscriptions by status', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions?status=active',
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      payload.subscriptions.forEach((sub: any) => {
        expect(sub.status).toBe('active');
      });
    });

    it('should filter subscriptions by product_id', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: `/v1/subscriptions?product_id=${testProductId}`,
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload.subscriptions).toHaveLength(1);
      expect(payload.subscriptions[0].product_id).toBe(testProductId);
    });

    it('should support pagination', async () => {
      // Create additional subscriptions
      for (let i = 0; i < 5; i++) {
        const subId = uuidv4();
        context.mockSupabase._mockData.subscriptions.set(subId, {
          id: subId,
          project_id: context.testProjectId,
          customer_id: testCustomerId,
          product_id: testProductId,
          ls_subscription_id: `ls_sub_${i}`,
          ls_variant_id: 'ls_var_456',
          status: 'active',
          cancel_at_period_end: false,
          current_period_start: new Date().toISOString(),
          current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          paused_at: null,
          cancelled_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions?page=1&per_page=3',
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload.subscriptions).toHaveLength(3);
      expect(payload.pagination).toMatchObject({
        total: 6,
        page: 1,
        per_page: 3,
        total_pages: 2,
      });
    });

    it('should only return subscriptions for authenticated project', async () => {
      // Create subscription for another project
      const { createTestProject } = await import('./setup.js');
      const otherProject = createTestProject(context.mockSupabase);
      const otherCustomerId = uuidv4();
      const otherSubId = uuidv4();

      context.mockSupabase._mockData.customers.set(otherCustomerId, {
        id: otherCustomerId,
        project_id: otherProject.projectId,
        external_id: 'other_user',
        ls_customer_id: 'ls_cust_other',
        email: 'other@example.com',
        name: 'Other User',
        metadata: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      context.mockSupabase._mockData.subscriptions.set(otherSubId, {
        id: otherSubId,
        project_id: otherProject.projectId,
        customer_id: otherCustomerId,
        product_id: testProductId,
        ls_subscription_id: 'ls_sub_other',
        ls_variant_id: 'ls_var_456',
        status: 'active',
        cancel_at_period_end: false,
        current_period_start: new Date().toISOString(),
        current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        paused_at: null,
        cancelled_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions',
      });

      const payload = JSON.parse(response.payload);
      expect(payload.subscriptions).toHaveLength(1); // Only our test subscription
      expect(payload.subscriptions[0].id).toBe(testSubscriptionId);
    });
  });

  describe('POST /v1/subscriptions/:id/cancel', () => {
    it('should cancel subscription at period end', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        payload: {
          immediately: false,
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        id: testSubscriptionId,
        status: 'active', // Still active until period end
        cancel_at_period_end: true,
      });
      expect(payload.ends_at).toBeDefined();
    });

    it('should cancel subscription immediately', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        payload: {
          immediately: true,
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        id: testSubscriptionId,
        status: 'cancelled',
        cancel_at_period_end: false,
      });
    });

    it('should default to cancelling at period end', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        payload: {}, // No immediately specified
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload.cancel_at_period_end).toBe(true);
    });

    it('should return 404 for non-existent subscription', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${uuidv4()}/cancel`,
        payload: {},
      });

      expect(response.statusCode).toBe(404);

      const payload = JSON.parse(response.payload);
      expect(payload.error).toBe('not_found');
    });

    it('should not allow cancelling already cancelled subscription', async () => {
      // Update subscription to already cancelled
      const cancelledSub = {
        ...context.mockSupabase._mockData.subscriptions.get(testSubscriptionId),
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
      };
      context.mockSupabase._mockData.subscriptions.set(testSubscriptionId, cancelledSub);

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        payload: {},
      });

      expect(response.statusCode).toBe(400);

      const payload = JSON.parse(response.payload);
      expect(payload.error).toBe('invalid_state');
    });
  });

  describe('POST /v1/subscriptions/:id/resume', () => {
    beforeEach(() => {
      // Set subscription to cancelled but not yet expired
      const resumeableSub = {
        ...context.mockSupabase._mockData.subscriptions.get(testSubscriptionId),
        cancel_at_period_end: true,
      };
      context.mockSupabase._mockData.subscriptions.set(testSubscriptionId, resumeableSub);
    });

    it('should resume subscription scheduled for cancellation', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/resume`,
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        id: testSubscriptionId,
        status: 'active',
        cancel_at_period_end: false,
      });
    });

    it('should return 404 for non-existent subscription', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${uuidv4()}/resume`,
      });

      expect(response.statusCode).toBe(404);
    });

    it('should not resume already expired subscription', async () => {
      // Update subscription to expired
      const expiredSub = {
        ...context.mockSupabase._mockData.subscriptions.get(testSubscriptionId),
        status: 'expired',
        current_period_end: new Date(Date.now() - 1000).toISOString(),
      };
      context.mockSupabase._mockData.subscriptions.set(testSubscriptionId, expiredSub);

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/resume`,
      });

      expect(response.statusCode).toBe(400);

      const payload = JSON.parse(response.payload);
      expect(payload.error).toBe('invalid_state');
    });
  });

  describe('POST /v1/subscriptions/:id/pause', () => {
    it('should pause subscription', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/pause`,
        payload: {
          mode: 'void',
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        id: testSubscriptionId,
        status: 'paused',
      });
      expect(payload.paused_at).toBeDefined();
    });

    it('should pause subscription with resume date', async () => {
      const resumeDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/pause`,
        payload: {
          resumes_at: resumeDate,
          mode: 'void',
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload.resumes_at).toBe(resumeDate);
    });

    it('should not pause already paused subscription', async () => {
      // Update subscription to paused
      const pausedSub = {
        ...context.mockSupabase._mockData.subscriptions.get(testSubscriptionId),
        status: 'paused',
        paused_at: new Date().toISOString(),
      };
      context.mockSupabase._mockData.subscriptions.set(testSubscriptionId, pausedSub);

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/pause`,
        payload: {},
      });

      expect(response.statusCode).toBe(400);

      const payload = JSON.parse(response.payload);
      expect(payload.error).toBe('invalid_state');
    });
  });

  describe('POST /v1/subscriptions/:id/change', () => {
    let newProductId: string;

    beforeEach(() => {
      // Create another subscription product
      newProductId = uuidv4();
      context.mockSupabase._mockData.products.set(newProductId, {
        id: newProductId,
        project_id: context.testProjectId,
        ls_product_id: 'ls_prod_789',
        ls_variant_id: 'ls_var_012',
        name: 'Enterprise Monthly',
        type: 'subscription',
        credits_amount: null,
        is_active: true,
        metadata: {},
        created_at: new Date().toISOString(),
      });
    });

    it('should change subscription plan', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        payload: {
          new_product_id: newProductId,
          proration: 'immediate',
        },
      });

      expect(response.statusCode).toBe(200);

      const payload = JSON.parse(response.payload);
      expect(payload).toMatchObject({
        id: testSubscriptionId,
        old_product: { id: testProductId, name: 'Pro Monthly' },
        new_product: { id: newProductId, name: 'Enterprise Monthly' },
      });
      expect(payload.effective_at).toBeDefined();
    });

    it('should support next_renewal proration', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        payload: {
          new_product_id: newProductId,
          proration: 'next_renewal',
        },
      });

      expect(response.statusCode).toBe(200);
    });

    it('should reject changing to non-subscription product', async () => {
      const creditsProductId = uuidv4();
      context.mockSupabase._mockData.products.set(creditsProductId, {
        id: creditsProductId,
        project_id: context.testProjectId,
        ls_product_id: 'ls_prod_credits',
        ls_variant_id: 'ls_var_credits',
        name: '100 Credits',
        type: 'credits',
        credits_amount: 100,
        is_active: true,
        metadata: {},
        created_at: new Date().toISOString(),
      });

      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        payload: {
          new_product_id: creditsProductId,
          proration: 'immediate',
        },
      });

      expect(response.statusCode).toBe(400);

      const payload = JSON.parse(response.payload);
      expect(payload.error).toBe('invalid_product');
    });

    it('should return 404 for non-existent subscription', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${uuidv4()}/change`,
        payload: {
          new_product_id: newProductId,
          proration: 'immediate',
        },
      });

      expect(response.statusCode).toBe(404);
    });

    it('should return 404 for non-existent product', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        payload: {
          new_product_id: uuidv4(),
          proration: 'immediate',
        },
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('Subscription Response Format', () => {
    it('should include all required fields', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions',
      });

      const payload = JSON.parse(response.payload);
      if (payload.subscriptions.length > 0) {
        const sub = payload.subscriptions[0];
        expect(sub).toMatchObject({
          id: expect.any(String),
          customer_id: expect.any(String),
          ls_subscription_id: expect.any(String),
          product: expect.any(Object),
          status: expect.any(String),
          current_period_start: expect.any(String),
          current_period_end: expect.any(String),
          cancel_at_period_end: expect.any(Boolean),
          created_at: expect.any(String),
        });
      }
    });

    it('should include nested product information', async () => {
      const response = await authenticatedRequest(context.app, context.testApiKey, {
        method: 'GET',
        url: '/v1/subscriptions',
      });

      const payload = JSON.parse(response.payload);
      if (payload.subscriptions.length > 0) {
        const sub = payload.subscriptions[0];
        expect(sub.product).toMatchObject({
          id: expect.any(String),
          name: expect.any(String),
          type: expect.any(String),
        });
      }
    });
  });
});
