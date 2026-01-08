import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { build } from '../helper';
import { randomBytes } from 'crypto';

describe('Checkout Flow', () => {
  let app: any;
  let testProjectId: string;
  let testApiKey: string;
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
        name: 'Checkout Test Project',
        slug: `checkout-test-${Date.now()}`,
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

    // Create test product
    const productResult = await app.supabase
      .from('products')
      .insert({
        project_id: testProjectId,
        ls_product_id: '123456',
        ls_variant_id: '789012',
        name: 'Test Product',
        type: 'subscription',
        is_active: true
      })
      .select()
      .single();

    testProductId = productResult.data.id;
  });

  describe('POST /v1/checkout', () => {
    it('should create checkout with valid product', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          customer_name: 'Test Customer',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          metadata: {
            user_id: 'abc123',
            plan: 'pro'
          }
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('checkout_id');
      expect(payload).toHaveProperty('checkout_url');
      expect(payload.checkout_url).toMatch(/lemonsqueezy\.com/);
    });

    it('should reject unknown product_id', async () => {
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

    it('should reject inactive product', async () => {
      // Deactivate product
      await app.supabase
        .from('products')
        .update({ is_active: false })
        .eq('id', testProductId);

      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel'
        })
      });

      expect(response.statusCode).toBe(404);
    });

    it('should validate required fields', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          // Missing required fields
          product_id: testProductId
        })
      });

      expect(response.statusCode).toBe(400);
      const payload = JSON.parse(response.payload);
      expect(payload).toHaveProperty('error', 'validation_error');
    });

    it('should include metadata in checkout', async () => {
      const metadata = {
        user_id: 'user-123',
        plan: 'pro',
        source: 'upgrade_modal'
      };

      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          metadata
        })
      });

      expect(response.statusCode).toBe(200);
      // Metadata would be stored in the pending transaction
    });

    it('should handle custom pricing', async () => {
      // Update product to allow variable pricing
      await app.supabase
        .from('products')
        .update({
          metadata: { allows_custom_price: true }
        })
        .eq('id', testProductId);

      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          custom_price: 1999 // $19.99
        })
      });

      expect(response.statusCode).toBeLessThan(500);
    });

    it('should handle discount codes', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/checkout',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          product_id: testProductId,
          customer_email: 'test@example.com',
          customer_id: 'customer-123',
          success_url: 'https://example.com/success',
          cancel_url: 'https://example.com/cancel',
          discount_code: 'LAUNCH20'
        })
      });

      // Discount validation would be handled by Lemon Squeezy
      expect(response.statusCode).toBeLessThan(500);
    });
  });

  describe('Checkout Idempotency', () => {
    it('should return same result for duplicate idempotent requests', async () => {
      const idempotencyKey = 'test-idempotency-key-123';

      const checkoutData = {
        product_id: testProductId,
        customer_email: 'test@example.com',
        customer_id: 'customer-123',
        success_url: 'https://example.com/success',
        cancel_url: 'https://example.com/cancel'
      };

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

      expect(firstResponse.statusCode).toBe(secondResponse.statusCode);

      const firstPayload = JSON.parse(firstResponse.payload);
      const secondPayload = JSON.parse(secondResponse.payload);

      expect(firstPayload.checkout_id).toBe(secondPayload.checkout_id);
    });
  });
});
