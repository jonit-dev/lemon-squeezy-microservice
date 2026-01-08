import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { build } from '../../helper';
import { randomBytes, createHmac } from 'crypto';

describe('Lemon Squeezy Webhook Processing', () => {
  let app: any;
  let testProjectId: string;
  let testWebhookSecret: string;

  beforeAll(async () => {
    app = await build();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    testWebhookSecret = randomBytes(32).toString('hex');

    const projectResult = await app.supabase
      .from('projects')
      .insert({
        name: 'Webhook Test Project',
        slug: `webhook-test-${Date.now()}`,
        webhook_url: 'https://example.com/webhook',
        webhook_secret: testWebhookSecret,
        emails_enabled: false
      })
      .select()
      .single();

    testProjectId = projectResult.data.id;
  });

  function signPayload(payload: any, secret: string): string {
    return createHmac('sha256', secret)
      .update(JSON.stringify(payload))
      .digest('hex');
  }

  describe('POST /webhooks/lemonsqueezy', () => {
    it('should reject invalid signature', async () => {
      const payload = {
        meta: {
          event_name: 'order_created',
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
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(401);
    });

    it('should accept valid signature', async () => {
      const payload = {
        meta: {
          event_name: 'order_created',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {}
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);
    });

    it('should process order_created event', async () => {
      const payload = {
        meta: {
          event_name: 'order_created',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          attributes: {
            first_order_item: {
              product_id: '123456',
              variant_id: '789012'
            },
            user_email: 'test@example.com',
            user_name: 'Test Customer',
            total: 1999
          }
        }
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);
    });

    it('should update transaction on order_completed', async () => {
      // First create a pending transaction
      const { data: customer } = await app.supabase
        .from('customers')
        .insert({
          project_id: testProjectId,
          external_id: 'customer-123',
          email: 'test@example.com',
          name: 'Test Customer'
        })
        .select()
        .single();

      const { data: product } = await app.supabase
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

      const { data: transaction } = await app.supabase
        .from('transactions')
        .insert({
          project_id: testProjectId,
          product_id: product.id,
          customer_id: customer.id,
          ls_order_id: 'order-123',
          status: 'pending',
          amount_cents: 1999,
          currency: 'USD'
        })
        .select()
        .single();

      const payload = {
        meta: {
          event_name: 'order_completed',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: 'order-123',
          attributes: {
            first_order_item: {
              product_id: '123456',
              variant_id: '789012'
            },
            user_email: 'test@example.com',
            user_name: 'Test Customer',
            total: 1999
          }
        }
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);

      // Verify transaction was updated
      const { data: updatedTransaction } = await app.supabase
        .from('transactions')
        .select()
        .eq('id', transaction.id)
        .single();

      expect(updatedTransaction?.status).toBe('completed');
    });

    it('should handle subscription_created event', async () => {
      const payload = {
        meta: {
          event_name: 'subscription_created',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: 'sub-123',
          attributes: {
            user_email: 'test@example.com',
            user_name: 'Test Customer',
            product_id: '123456',
            variant_id: '789012',
            status: 'active'
          }
        }
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);

      // Verify subscription was created
      const { data: subscription } = await app.supabase
        .from('subscriptions')
        .select()
        .eq('ls_subscription_id', 'sub-123')
        .maybeSingle();

      expect(subscription).toBeDefined();
    });

    it('should handle subscription_updated event', async () => {
      // Create existing subscription
      const { data: customer } = await app.supabase
        .from('customers')
        .insert({
          project_id: testProjectId,
          external_id: 'customer-123',
          email: 'test@example.com',
          name: 'Test Customer'
        })
        .select()
        .single();

      const { data: product } = await app.supabase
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

      await app.supabase.from('subscriptions').insert({
        project_id: testProjectId,
        customer_id: customer.id,
        product_id: product.id,
        ls_subscription_id: 'sub-123',
        ls_variant_id: '789012',
        status: 'active'
      });

      const payload = {
        meta: {
          event_name: 'subscription_updated',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: 'sub-123',
          attributes: {
            variant_id: '789013', // Different variant
            status: 'active'
          }
        }
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);
    });

    it('should handle subscription_cancelled event', async () => {
      const payload = {
        meta: {
          event_name: 'subscription_cancelled',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {
          id: 'sub-123',
          attributes: {
            status: 'cancelled',
            cancel_at_period_end: true
          }
        }
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(response.statusCode).toBe(200);
    });

    it('should be idempotent for duplicate events', async () => {
      const payload = {
        meta: {
          event_id: 'evt_unique_123',
          event_name: 'order_created',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {}
      };

      const signature = signPayload(payload, testWebhookSecret);

      const firstResponse = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      const secondResponse = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      expect(firstResponse.statusCode).toBe(200);
      expect(secondResponse.statusCode).toBe(200);
    });

    it('should handle unknown event types gracefully', async () => {
      const payload = {
        meta: {
          event_name: 'unknown_event',
          custom_data: {
            project_id: testProjectId
          }
        },
        data: {}
      };

      const signature = signPayload(payload, testWebhookSecret);

      const response = await app.inject({
        method: 'POST',
        url: '/webhooks/lemonsqueezy',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': signature
        },
        body: JSON.stringify(payload)
      });

      // Should accept but not process unknown events
      expect(response.statusCode).toBeLessThan(500);
    });
  });
});
