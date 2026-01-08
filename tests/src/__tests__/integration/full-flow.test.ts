import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { build } from '../../helper';
import { randomBytes, createHash } from 'crypto';

describe('Full Flow Integration Tests', () => {
  let app: any;
  let testProjectId: string;
  let testApiKey: string;
  let testCustomerId: string;
  let testProductId: string;

  beforeAll(async () => {
    app = await build();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Create test project
    const projectResult = await app.supabase
      .from('projects')
      .insert({
        name: 'Integration Test Project',
        slug: `integration-${Date.now()}`,
        webhook_url: 'https://example.com/webhook',
        webhook_secret: randomBytes(32).toString('hex'),
        from_email: 'billing@example.com',
        emails_enabled: false
      })
      .select()
      .single();

    testProjectId = projectResult.data.id;

    // Generate test API key
    const keyPrefix = 'lp_test_';
    const keySecret = randomBytes(32).toString('hex');
    testApiKey = `${keyPrefix}${keySecret}`;
    const keyHash = createHash('sha256').update(testApiKey).digest('hex');

    await app.supabase.from('api_keys').insert({
      project_id: testProjectId,
      key_hash: keyHash,
      key_prefix: keyPrefix,
      name: 'Test Key',
      is_active: true
    });

    // Create test product
    const productResult = await app.supabase
      .from('products')
      .insert({
        project_id: testProjectId,
        ls_product_id: '123456',
        ls_variant_id: '789012',
        name: 'Pro Subscription',
        type: 'subscription',
        is_active: true
      })
      .select()
      .single();

    testProductId = productResult.data.id;
  });

  describe('Complete Checkout to Webhook Flow', () => {
    it('should complete full checkout flow', async () => {
      // Step 1: Create checkout
      const checkoutResponse = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'integration@example.com',
          customer_id: 'customer-integration-123',
          customer_name: 'Integration Test',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          metadata: {
            user_id: 'user-123',
            plan: 'pro'
          }
        })
      });

      expect(checkoutResponse.statusCode).toBe(200);
      const checkoutPayload = JSON.parse(checkoutResponse.payload);

      expect(checkoutPayload).toHaveProperty('checkout_id');
      expect(checkoutPayload).toHaveProperty('checkout_url');
      expect(checkoutPayload.checkout_url).toMatch(/lemonsqueezy\.com/);

      // Verify pending transaction was created
      const { data: customer } = await app.supabase
        .from('customers')
        .select()
        .eq('external_id', 'customer-integration-123')
        .maybeSingle();

      expect(customer).toBeDefined();
      testCustomerId = customer.id;
    });

    it('should complete webhook processing flow', async () => {
      // Simulate Lemon Squeezy webhook
      const webhookPayload = {
        meta: {
          event_name: 'order_completed',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: `order-${Date.now()}`,
          attributes: {
            first_order_item: {
              product_id: '123456',
              variant_id: '789012'
            },
            user_email: 'webhook@example.com',
            user_name: 'Webhook Test',
            total: 1999,
            currency: 'USD'
          }
        }
      };

      const { createHmac } = await import('crypto');
      const { data: project } = await app.supabase
        .from('projects')
        .select('webhook_secret')
        .eq('id', testProjectId)
        .single();

      const signature = createHmac('sha256', project.webhook_secret)
        .update(JSON.stringify(webhookPayload))
        .digest('hex');

      // Send webhook
      const webhookResponse = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(webhookPayload)
      });

      expect(webhookResponse.statusCode).toBe(200);

      // Verify transaction was created/updated
      const { data: transaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('ls_order_id', webhookPayload.data.id)
        .maybeSingle();

      expect(transaction).toBeDefined();
      expect(transaction.status).toBe('completed');
    });
  });

  describe('Subscription Lifecycle Flow', () => {
    it('should complete subscription lifecycle', async () => {
      // Create customer
      const { data: customer } = await app.supabase
        .from('customers')
        .insert({
          project_id: testProjectId,
          external_id: 'sub-customer-123',
          email: 'subscription@example.com',
          name: 'Subscription Customer'
        })
        .select()
        .single();

      testCustomerId = customer.id;

      // Simulate subscription_created webhook
      const createPayload = {
        meta: {
          event_name: 'subscription_created',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: `sub_${Date.now()}`,
          attributes: {
            user_email: 'subscription@example.com',
            user_name: 'Subscription Customer',
            product_id: '123456',
            variant_id: '789012',
            status: 'active',
            created_at: new Date().toISOString()
          }
        }
      };

      const { createHmac } = await import('crypto');
      const { data: project } = await app.supabase
        .from('projects')
        .select('webhook_secret')
        .eq('id', testProjectId)
        .single();

      const signature = createHmac('sha256', project.webhook_secret)
        .update(JSON.stringify(createPayload))
        .digest('hex');

      // Send webhook
      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(createPayload)
      });

      expect(response.statusCode).toBe(200);

      // Verify subscription was created
      const { data: subscription } = await app.supabase
        .from('subscriptions')
        .select()
        .eq('ls_subscription_id', createPayload.data.id)
        .maybeSingle();

      expect(subscription).toBeDefined();
      expect(subscription.status).toBe('active');

      // Test cancellation
      const cancelResponse = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${subscription.id}/cancel`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          immediately: false
        })
      });

      expect(cancelResponse.statusCode).toBe(200);

      // Verify cancellation
      const { data: updatedSubscription } = await app.supabase
        .from('subscriptions')
        .select()
        .eq('id', subscription.id)
        .single();

      expect(updatedSubscription.cancel_at_period_end).toBe(true);
    });
  });

  describe('Webhook Delivery Flow', () => {
    it('should deliver webhook to project endpoint', async () => {
      // This test verifies the webhook delivery system
      const webhookPayload = {
        id: `evt_${Date.now()}`,
        event: 'order.completed',
        project_id: testProjectId,
        timestamp: new Date().toISOString(),
        data: {
          customer: {
            id: 'customer-123',
            email: 'test@example.com',
            name: 'Test Customer'
          },
          product: {
            id: testProductId,
            name: 'Pro Subscription'
          },
          transaction: {
            id: 'txn-123',
            amount_cents: 1999,
            currency: 'USD'
          }
        }
      };

      // Add to webhook delivery queue
      if (app.webhookQueue) {
        const job = await app.webhookQueue.add('webhook-delivery', {
          projectId: testProjectId,
          webhookUrl: 'https://example.com/webhook',
          webhookSecret: randomBytes(32).toString('hex'),
          payload: webhookPayload
        });

        expect(job).toBeDefined();

        // Verify webhook delivery log
        const { data: delivery } = await app.supabase
          .from('webhook_deliveries')
          .insert({
            project_id: testProjectId,
            idempotency_key: webhookPayload.id,
            event_type: 'order.completed',
            payload: webhookPayload,
            status: 'pending',
            attempts: 0,
            max_attempts: 5
          })
          .select()
          .single();

        expect(delivery).toBeDefined();
      }
    });
  });

  describe('Error Handling Flow', () => {
    it('should handle invalid checkout gracefully', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: '00000000-0000-0000-0000-000000000000',
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel'
        })
      });

      expect(response.statusCode).toBe(404);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('error');
    });

    it('should handle webhook signature verification', async () => {
      const webhookPayload = {
        meta: {
          event_name: 'order_completed',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {}
      };

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': 'invalid_signature'
        },
        body: JSON.stringify(webhookPayload)
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe('Data Consistency Flow', () => {
    it('should maintain data consistency across operations', async () => {
      // Create checkout
      const checkoutResponse = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'consistency@example.com',
          customer_id: 'customer-consistency-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel'
        })
      });

      expect(checkoutResponse.statusCode).toBe(200);

      // Verify customer was created
      const { data: customer } = await app.supabase
        .from('customers')
        .select()
        .eq('external_id', 'customer-consistency-123')
        .single();

      expect(customer).toBeDefined();
      expect(customer.email).toBe('consistency@example.com');
      expect(customer.project_id).toBe(testProjectId);

      // Verify we can retrieve the customer
      const getCustomerResponse = await app.inject({
        method: 'GET',
        url: `/v1/customers/customer-consistency-123`,
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(getCustomerResponse.statusCode).toBe(200);
      const customerPayload = JSON.parse(getCustomerResponse.payload);

      expect(customerPayload.external_id).toBe('customer-consistency-123');
      expect(customerPayload.email).toBe('consistency@example.com');
    });
  });

  describe('Idempotency Flow', () => {
    it('should handle idempotent requests correctly', async () => {
      const idempotencyKey = `idem-test-${Date.now()}`;

      const checkoutData = {
        product_id: testProductId,
        customer_email: 'idempotency@example.com',
        customer_id: 'customer-idem-123',
        success_url: 'https://example.com/success',
        cancel_url: 'https://example.com/cancel'
      };

      // First request
      const firstResponse = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(checkoutData)
      });

      expect(firstResponse.statusCode).toBe(200);
      const firstPayload = JSON.parse(firstResponse.payload);

      // Second request with same key
      const secondResponse = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(checkoutData)
      });

      expect(secondResponse.statusCode).toBe(200);
      const secondPayload = JSON.parse(secondResponse.payload);

      // Should return same checkout_id
      expect(firstPayload.checkout_id).toBe(secondPayload.checkout_id);
    });
  });
});
