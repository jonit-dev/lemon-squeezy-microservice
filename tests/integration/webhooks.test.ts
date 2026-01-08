/**
 * Webhook Processing Integration Tests
 *
 * Tests the Lemon Squeezy webhook handling to verify:
 * - Signature verification
 * - Order events processing
 * - Subscription events processing
 * - Idempotency handling
 * - Webhook delivery to projects
 *
 * PRD Reference: Phase 5 - Webhook Ingestion & Processing
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createSignature } from '../../src/utils/signature.js';
import { v4 as uuidv4 } from 'uuid';
import {
  setupTestApp,
  teardownTestApp,
  type TestContext,
} from './setup.js';

describe('Webhook Processing Integration Tests', () => {
  let context: TestContext;
  let testCustomerId: string;
  let testProductId: string;
  const webhookSecret = 'test-webhook-secret';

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

    // Update project webhook secret
    const project = context.mockSupabase._mockData.projects.get(context.testProjectId);
    if (project) {
      project.webhook_secret = webhookSecret;
    }
  });

  afterEach(async () => {
    await teardownTestApp(context.app);
  });

  describe('POST /webhooks/lemonsqueezy', () => {
    describe('Signature Verification', () => {
      it('should reject webhook with invalid signature', async () => {
        const payload = {
          meta: {
            event_id: 'evt_123',
            test_mode: true,
          },
          data: {
            type: 'orders',
            id: 'order_123',
            attributes: {},
          },
        };

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': 'invalid_signature',
          },
        });

        expect(response.statusCode).toBe(403);
      });

      it('should accept webhook with valid signature', async () => {
        const payload = {
          meta: {
            event_id: 'evt_123',
            test_mode: true,
          },
          data: {
            type: 'orders',
            id: 'order_123',
            attributes: {},
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).not.toBe(401);
      });

      it('should handle sha256= signature format', async () => {
        const payload = {
          meta: {
            event_id: 'evt_123',
            test_mode: true,
          },
          data: {
            type: 'orders',
            id: 'order_123',
            attributes: {},
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).not.toBe(401);
      });
    });

    describe('Order Events', () => {
      const createOrderPayload = (status: string, projectId?: string) => ({
        meta: {
          event_id: `evt_${uuidv4()}`,
          test_mode: true,
          custom_data: {
            project_id: projectId || context.testProjectId,
          },
        },
        data: {
          type: 'orders',
          id: `order_${uuidv4()}`,
          attributes: {
            identifier: 'TEST-001',
            user_id: '12345',
            user_name: 'Test User',
            user_email: 'test@example.com',
            currency: 'USD',
            total: 19.99,
            status: status,
            refunded: false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            subtotal: 19.99,
            discount_total: 0,
            tax: 0,
            status_formatted: status === 'completed' ? 'Completed' : 'Pending',
            refunded_at: null,
            test_mode: true,
            first_order_item: {
              id: '1',
              product_id: '123',
              variant_id: '456',
              price: 19.99,
              quantity: 1,
            },
          },
        },
      });

      it('should process order.completed event', async () => {
        const payload = createOrderPayload('completed');
        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);

        // Check that transaction was created
        const transactions = Array.from(context.mockSupabase._mockData.transactions.values());
        expect(transactions.length).toBeGreaterThan(0);
      });

      it('should process order.refunded event', async () => {
        const payload = createOrderPayload('refunded');
        (payload.data.attributes as any).refunded = true;
        (payload.data.attributes as any).refunded_at = new Date().toISOString();

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should handle order.created event', async () => {
        const payload = createOrderPayload('pending');
        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });
    });

    describe('Subscription Events', () => {
      const createSubscriptionPayload = (status: string, eventName?: string) => ({
        meta: {
          event_id: `evt_${uuidv4()}`,
          event_name: eventName || `subscription.${status}`,
          test_mode: true,
          custom_data: {
            project_id: context.testProjectId,
          },
        },
        data: {
          type: 'subscriptions',
          id: `sub_${uuidv4()}`,
          attributes: {
            customer_id: 12345,
            order_id: 456,
            product_id: 789,
            variant_id: 'ls_var_456',
            product_name: 'Pro Monthly',
            variant_name: 'Pro Monthly - Monthly',
            user_id: 12345,
            user_name: 'Test User',
            user_email: 'test@example.com',
            status: status,
            status_formatted: status.charAt(0).toUpperCase() + status.slice(1),
            card_brand: 'visa',
            card_last_four: '4242',
            pause: null,
            cancelled: false,
            cancellation_reason: null,
            trial_ends_at: null,
            first_subscription_item: {
              id: 1,
              subscription_id: 12345,
              price_id: 'ls_var_456',
              quantity: 1,
              price: 19.99,
              setup_fee: 0,
              is_usage_based: false,
            },
            urls: {
              update_payment_method: 'https://lemonsqueezy.com/my-orders/123',
              customer_portal: 'https://lemonsqueezy.com/portal',
            },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            test_mode: true,
          },
        },
      });

      it('should process subscription.created event', async () => {
        const payload = createSubscriptionPayload('active', 'subscription.created');
        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);

        // Check that subscription was created
        const subscriptions = Array.from(context.mockSupabase._mockData.subscriptions.values());
        expect(subscriptions.length).toBeGreaterThan(0);
      });

      it('should process subscription.updated event', async () => {
        const payload = createSubscriptionPayload('active', 'subscription.updated');
        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should process subscription.cancelled event', async () => {
        const payload = createSubscriptionPayload('cancelled');
        (payload.data.attributes as any).cancelled = true;
        (payload.data.attributes as any).ends_at = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should process subscription.paused event', async () => {
        const payload = createSubscriptionPayload('paused');
        (payload.data.attributes as any).pause = {
          renew_at: null,
          resumes_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should process subscription.expired event', async () => {
        const payload = createSubscriptionPayload('expired');
        (payload.data.attributes as any).ends_at = new Date().toISOString();

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });

      it('should process subscription.payment_failed event', async () => {
        const payload = {
          meta: {
            event_id: `evt_${uuidv4()}`,
            test_mode: true,
          },
          data: {
            type: 'subscriptions',
            id: `sub_${uuidv4()}`,
            attributes: {
              customer_id: 12345,
              order_id: 456,
              product_id: 789,
              variant_id: 101112,
              status: 'past_due',
              status_formatted: 'Past Due',
              error_message: 'Payment failed: Insufficient funds',
              test_mode: true,
            },
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);
      });
    });

    describe('Idempotency', () => {
      it('should handle duplicate webhooks with same event ID', async () => {
        const payload = {
          meta: {
            event_id: `evt_dup_${uuidv4()}`,
            test_mode: true,
            custom_data: {
              project_id: context.testProjectId,
            },
          },
          data: {
            type: 'orders',
            id: `order_${uuidv4()}`,
            attributes: {
              identifier: 'TEST-001',
              user_id: '12345',
              user_name: 'Test User',
              user_email: 'test@example.com',
              currency: 'USD',
              total: 19.99,
              status: 'completed',
              refunded: false,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              subtotal: 19.99,
              discount_total: 0,
              tax: 0,
              status_formatted: 'Completed',
              refunded_at: null,
              test_mode: true,
              first_order_item: {
                id: '1',
                product_id: '123',
                variant_id: '456',
                price: 19.99,
                quantity: 1,
              },
            },
          },
        };

        const signature = createSignature(payload, webhookSecret);

        // Send webhook twice
        const response1 = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        const response2 = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response1.statusCode).toBe(200);
        expect(response2.statusCode).toBe(200);

        // Should only create one transaction
        const transactions = Array.from(context.mockSupabase._mockData.transactions.values());
        const transactionsForOrder = transactions.filter((t: any) =>
          t.ls_order_id === (payload.data.attributes as any).identifier
        );
        expect(transactionsForOrder.length).toBe(1);
      });
    });

    describe('Webhook Delivery', () => {
      it('should queue webhook for delivery to project', async () => {
        const payload = {
          meta: {
            event_id: `evt_${uuidv4()}`,
            test_mode: true,
            custom_data: {
              project_id: context.testProjectId,
            },
          },
          data: {
            type: 'orders',
            id: `order_${uuidv4()}`,
            attributes: {
              identifier: 'TEST-001',
              user_id: '12345',
              user_name: 'Test User',
              user_email: 'test@example.com',
              currency: 'USD',
              total: 19.99,
              status: 'completed',
              refunded: false,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              subtotal: 19.99,
              discount_total: 0,
              tax: 0,
              status_formatted: 'Completed',
              refunded_at: null,
              test_mode: true,
              first_order_item: {
                id: '1',
                product_id: '123',
                variant_id: '456',
                price: 19.99,
                quantity: 1,
              },
            },
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(200);

        // Check that webhook delivery was queued
        const deliveries = Array.from(context.mockSupabase._mockData.webhook_deliveries.values());
        expect(deliveries.length).toBeGreaterThan(0);
      });
    });

    describe('Error Handling', () => {
      it('should handle malformed payload gracefully', async () => {
        // Calculate signature on the raw string (not JSON object)
        const payload = 'invalid json';
        const hmac = require('crypto').createHmac('sha256', webhookSecret);
        hmac.update(payload);
        const signature = hmac.digest('hex');

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload: payload,
          headers: {
            'x-signature': signature,
            'content-type': 'text/plain',
          },
        });

        expect(response.statusCode).toBe(400);
      });

      it('should handle missing meta field', async () => {
        const payload = {
          data: {
            type: 'orders',
            id: 'order_123',
            attributes: {},
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        expect(response.statusCode).toBe(400);
      });

      it('should handle unknown event types', async () => {
        const payload = {
          meta: {
            event_id: `evt_${uuidv4()}`,
            test_mode: true,
          },
          data: {
            type: 'unknown_type',
            id: 'unknown_123',
            attributes: {},
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });

        // Should accept but maybe not process
        expect([200, 202]).toContain(response.statusCode);
      });
    });

    describe('Performance', () => {
      it('should process webhooks quickly', async () => {
        const payload = {
          meta: {
            event_id: `evt_${uuidv4()}`,
            test_mode: true,
          },
          data: {
            type: 'orders',
            id: `order_${uuidv4()}`,
            attributes: {
              identifier: 'TEST-001',
              user_id: '12345',
              user_name: 'Test User',
              user_email: 'test@example.com',
              currency: 'USD',
              total: 19.99,
              status: 'completed',
              refunded: false,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              subtotal: 19.99,
              discount_total: 0,
              tax: 0,
              status_formatted: 'Completed',
              refunded_at: null,
              test_mode: true,
              first_order_item: {
                id: '1',
                product_id: '123',
                variant_id: '456',
                price: 19.99,
                quantity: 1,
              },
            },
          },
        };

        const signature = createSignature(payload, webhookSecret);

        const start = Date.now();
        const response = await context.app.inject({
          method: 'POST',
          url: '/webhooks/lemonsqueezy',
          payload,
          headers: {
            'x-signature': `sha256=${signature}`,
          },
        });
        const duration = Date.now() - start;

        expect(response.statusCode).toBe(200);
        expect(duration).toBeLessThan(500);
      });
    });
  });
});
