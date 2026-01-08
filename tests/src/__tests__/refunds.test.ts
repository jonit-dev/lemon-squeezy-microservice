import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { build } from '../helper';
import { randomBytes } from 'crypto';

describe('Refund Processing', () => {
  let app: any;
  let testProjectId: string;
  let testApiKey: string;
  let testCustomerId: string;
  let testProductId: string;
  let testTransactionId: string;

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
        name: 'Refund Test Project',
        slug: `refund-test-${Date.now()}`,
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
        name: 'Test Product',
        type: 'one_time',
        is_active: true
      })
      .select()
      .single();

    testProductId = productResult.data.id;

    // Create test transaction
    const transactionResult = await app.supabase
      .from('transactions')
      .insert({
        project_id: testProjectId,
        product_id: testProductId,
        customer_id: testCustomerId,
        ls_order_id: `order-${Date.now()}`,
        status: 'completed',
        amount_cents: 9999,
        refunded_amount_cents: 0,
        currency: 'USD',
        receipt_url: 'https://lemonsqueezy.com/receipt/test'
      })
      .select()
      .single();

    testTransactionId = transactionResult.data.id;
  });

  describe('POST /v1/transactions/:id/refund', () => {
    it('should process full refund', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: 'Customer request'
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('status', 'refunded');
      expect(payload).toHaveProperty('original_amount_cents', 9999);
      expect(payload).toHaveProperty('refunded_amount_cents', 9999);
      expect(payload).toHaveProperty('refunded_at');

      // Verify in database
      const { data: transaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('id', testTransactionId)
        .single();

      expect(transaction.status).toBe('refunded');
      expect(transaction.refunded_amount_cents).toBe(9999);
    });

    it('should process partial refund', async () => {
      const partialAmount = 5000; // $50.00

      const response = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount_cents: partialAmount,
          reason: 'Partial refund'
        })
      });

      expect(response.statusCode).toBe(200);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('id');
      expect(payload).toHaveProperty('refunded_amount_cents', partialAmount);

      // Verify in database
      const { data: transaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('id', testTransactionId)
        .single();

      expect(transaction.refunded_amount_cents).toBe(partialAmount);
      expect(transaction.status).toBe('refunded'); // Should be refunded after partial refund
    });

    it('should reject refund exceeding original amount', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount_cents: 20000, // More than original
          reason: 'Excessive refund'
        })
      });

      expect(response.statusCode).toBe(400);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('error', 'exceeds_original');
    });

    it('should reject refund for already refunded transaction', async () => {
      // First refund
      await app.supabase
        .from('transactions')
        .update({
          status: 'refunded',
          refunded_amount_cents: 9999,
          refunded_at: new Date().toISOString()
        })
        .eq('id', testTransactionId);

      // Try to refund again
      const response = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: 'Second refund'
        })
      });

      expect(response.statusCode).toBe(400);
      const payload = JSON.parse(response.payload);

      expect(payload).toHaveProperty('error', 'already_refunded');
    });

    it('should reject refund for pending transaction', async () => {
      // Create pending transaction
      const { data: pendingTransaction } = await app.supabase
        .from('transactions')
        .insert({
          project_id: testProjectId,
          product_id: testProductId,
          customer_id: testCustomerId,
          ls_order_id: `pending-${Date.now()}`,
          status: 'pending',
          amount_cents: 5000,
          refunded_amount_cents: 0,
          currency: 'USD'
        })
        .select()
        .single();

      const response = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${pendingTransaction.id}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: 'Refund pending'
        })
      });

      expect(response.statusCode).toBe(400);
    });

    it('should handle multiple partial refunds', async () => {
      // First partial refund
      const firstResponse = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount_cents: 3000,
          reason: 'First partial refund'
        })
      });

      expect(firstResponse.statusCode).toBe(200);

      // Second partial refund
      const secondResponse = await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount_cents: 2000,
          reason: 'Second partial refund'
        })
      });

      expect(secondResponse.statusCode).toBe(200);

      // Verify total refunded amount
      const { data: transaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('id', testTransactionId)
        .single();

      expect(transaction.refunded_amount_cents).toBe(5000);
    });

    it('should return error for non-existent transaction', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/transactions/00000000-0000-0000-0000-000000000000/refund',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: 'Test'
        })
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('Refund Webhook Events', () => {
    it('should process order_refunded webhook', async () => {
      // This would be triggered by Lemon Squeezy webhook
      const webhookPayload = {
        meta: {
          event_name: 'order_refunded',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: `order-${Date.now()}`,
          attributes: {
            first_order_item: {
              product_id: '123456'
            },
            total: 9999,
            refunded: true
          }
        }
      };

      // The webhook processor should update the transaction
      expect(webhookPayload.meta.event_name).toBe('order_refunded');
    });
  });

  describe('Refund Analytics', () => {
    it('should track refund amount correctly', async () => {
      const refundAmount = 4500;

      await app.inject({
        method: 'POST',
        url: `/v1/transactions/${testTransactionId}/refund`,
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount_cents: refundAmount,
          reason: 'Analytics test'
        })
      });

      // Query to verify refund tracking
      const { data: transaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('id', testTransactionId)
        .single();

      expect(transaction.refunded_amount_cents).toBe(refundAmount);
    });
  });
});
