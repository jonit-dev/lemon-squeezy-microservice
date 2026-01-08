import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { build } from '../helper';
import { randomBytes } from 'crypto';

describe('Subscription Management', () => {
  let app: any;
  let testProjectId: string;
  let testApiKey: string;
  let testCustomerId: string;
  let testSubscriptionId: string;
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
        name: 'Subscription Test Project',
        slug: `sub-test-${Date.now()}`,
        webhook_url: 'https://example.com/webhook',
        webhook_secret: randomBytes(32).toString('hex'),
        emails_enabled: false
      })
      .select()
      .single();

    testProjectId = projectResult.data.id;

    // Generate test API key
    const { createHash } = await import('crypto');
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

    // Create test customer
    const customerResult = await app.supabase
      .from('customers')
      .insert({
        project_id: testProjectId,
        external_id: `customer-${Date.now()}`,
        email: 'test@example.com',
        name: 'Test Customer'
      })
      .select()
      .single();

    testCustomerId = customerResult.data.id;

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

    // Create test subscription
    const subscriptionResult = await app.supabase
      .from('subscriptions')
      .insert({
        project_id: testProjectId,
        customer_id: testCustomerId,
        product_id: testProductId,
        ls_subscription_id: `ls_sub_${Date.now()}`,
        ls_variant_id: '789012',
        status: 'active',
        current_period_start: new Date().toISOString(),
        current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      })
      .select()
      .single();

    testSubscriptionId = subscriptionResult.data.id;
  });

  describe('GET /v1/subscriptions', () => {
    it('should list subscriptions for project', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/subscriptions',
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('subscriptions');
      expect(Array.isArray(payload.subscriptions)).toBe(true);
      expect(payload.subscriptions.length).toBeGreaterThan(0);
    });

    it('should filter subscriptions by customer', async () => {
      const { data: customer } = await app.supabase
        .from('customers')
        .select('external_id')
        .eq('id', testCustomerId)
        .single();

      const response = await app.inject({
        method: 'GET',
        url: `/v1/subscriptions?customer_id=${customer.external_id}`,
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload.subscriptions).toBeDefined();
      expect(payload.subscriptions.length).toBeGreaterThan(0);
    });

    it('should filter subscriptions by status', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/subscriptions?status=active',
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload.subscriptions).toBeDefined();
      if (payload.subscriptions.length > 0) {
        expect(payload.subscriptions[0].status).toBe('active');
      }
    });

    it('should not return subscriptions from other projects', async () => {
      // Create another project
      const otherProject = await app.supabase
        .from('projects')
        .insert({
          name: 'Other Project',
          slug: `other-${Date.now()}`,
          webhook_url: 'https://other.com/webhook',
          webhook_secret: randomBytes(32).toString('hex')
        })
        .select()
        .single();

      // This should return only subscriptions for testProjectId
      const response = await app.inject({
        method: 'GET',
        url: '/v1/subscriptions',
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      // All returned subscriptions should belong to the authenticated project
      payload.subscriptions.forEach((sub: any) => {
        expect(sub.project_id).toBe(testProjectId);
      });
    });
  });

  describe('POST /v1/subscriptions/:id/cancel', () => {
    it('should cancel subscription at period end', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          immediately: false
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('cancel_at_period_end', true);

      // Verify in database
      const { data: subscription } = await app.supabase
        .from('subscriptions')
        .select()
        .eq('id', testSubscriptionId)
        .single();

      expect(subscription.cancel_at_period_end).toBe(true);
    });

    it('should cancel subscription immediately', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/cancel`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          immediately: true
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('status');
    });

    it('should return error for non-existent subscription', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/subscriptions/00000000-0000-0000-0000-000000000000/cancel',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({})
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('POST /v1/subscriptions/:id/resume', () => {
    it('should resume cancelled subscription', async () => {
      // First cancel the subscription
      await app.supabase
        .from('subscriptions')
        .update({ cancel_at_period_end: true })
        .eq('id', testSubscriptionId);

      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/resume`,
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('cancel_at_period_end', false);
    });

    it('should return error for active subscription', async () => {
      // Subscription is already active (cancel_at_period_end = false)
      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/resume`,
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(400);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('error');
    });
  });

  describe('POST /v1/subscriptions/:id/pause', () => {
    it('should pause subscription', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/pause`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          resumes_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('status', 'paused');
    });
  });

  describe('POST /v1/subscriptions/:id/change', () => {
    it('should change subscription plan', async () => {
      // Create new product (different plan)
      const newProduct = await app.supabase
        .from('products')
        .insert({
          project_id: testProjectId,
          ls_product_id: '234567',
          ls_variant_id: '890123',
          name: 'Premium Subscription',
          type: 'subscription',
          is_active: true
        })
        .select()
        .single();

      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          new_product_id: newProduct.data.id,
          proration: 'immediate'
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('old_product');
      expect(payload).toHaveProperty('new_product');
    });

    it('should validate new_product_id', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/subscriptions/${testSubscriptionId}/change`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          new_product_id: '00000000-0000-0000-0000-000000000000',
          proration: 'immediate'
        })
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('Pagination', () => {
    it('should paginate subscriptions list', async () => {
      // Create multiple subscriptions
      for (let i = 0; i < 5; i++) {
        await app.supabase.from('subscriptions').insert({
          project_id: testProjectId,
          customer_id: testCustomerId,
          product_id: testProductId,
          ls_subscription_id: `ls_sub_${Date.now()}_${i}`,
          ls_variant_id: '789012',
          status: 'active'
        });
      }

      const response = await app.inject({
        method: 'GET',
        url: '/v1/subscriptions?per_page=2&page=1',
        headers: {
          'X-API-Key': testApiKey
        }
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload.subscriptions).toBeDefined();
      expect(payload.subscriptions.length).toBeLessThanOrEqual(2);
      expect(payload).toHaveProperty('pagination');
      expect(payload.pagination).toHaveProperty('page', 1);
      expect(payload.pagination).toHaveProperty('per_page', 2);
    });
  });
});
