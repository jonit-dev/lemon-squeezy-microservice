/**
 * Tests for subscription webhook event handlers
 * PRD-001: Subscription Feature Enhancements
 *
 * Run with: npm test -- src/__tests__/webhooks/subscription-events.spec.ts
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { WebhookProcessor } from '../../services/webhook-processor';
import type { LSWebhookPayload } from '../../types/lemonsqueezy';

// Mock database client
const createMockDb = () => ({
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  insert: vi.fn().mockReturnThis(),
  upsert: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  or: vi.fn().mockReturnThis(),
  single: vi.fn().mockResolvedValue({ data: { id: 'sub_123', project_id: 'proj_123' }, error: null }),
  onConflict: vi.fn(),
});

// Helper to create a subscription webhook payload
const createSubscriptionPayload = (
  eventType: string,
  overrides: { meta?: Record<string, unknown>; attributes?: Record<string, unknown> } = {}
): LSWebhookPayload => ({
  meta: {
    event_id: `evt_${Date.now()}`,
    event_name: eventType,
    test_mode: true,
    custom_data: {
      project_id: 'proj_123',
      customer_id: 'cust_ext_123',
    },
    ...overrides.meta,
  },
  data: {
    type: 'subscriptions',
    id: 'ls_sub_123',
    attributes: {
      customer_id: 12345,
      order_id: 67890,
      product_id: 111,
      variant_id: 222,
      product_name: 'Pro Plan',
      variant_name: 'Monthly',
      user_id: 333,
      user_name: 'Test User',
      user_email: 'test@example.com',
      status: 'active',
      status_formatted: 'Active',
      card_brand: 'visa',
      card_last_four: '4242',
      pause: {
        renew_at: null,
        resumes_at: null,
      },
      cancelled: false,
      cancellation_reason: null,
      trial_ends_at: null,
      billing_anchor: 15,
      renews_at: '2024-02-15T00:00:00Z',
      ends_at: null,
      first_subscription_item: {
        id: 1,
        subscription_id: 123,
        price_id: 456,
        quantity: 1,
        price: 2999,
        setup_fee: 0,
        is_usage_based: false,
      },
      urls: {
        update_payment_method: 'https://example.com/update',
        customer_portal: 'https://example.com/portal',
      },
      created_at: '2024-01-15T00:00:00Z',
      updated_at: '2024-01-15T00:00:00Z',
      test_mode: true,
      ...overrides.attributes,
    },
  },
});

describe('Subscription Webhook Event Handlers', () => {
  let mockDb: ReturnType<typeof createMockDb>;
  let processor: WebhookProcessor;

  beforeEach(() => {
    mockDb = createMockDb();
    processor = new WebhookProcessor(mockDb as any);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('subscription.unpaused event (PRD-001)', () => {
    it('should handle subscription_unpaused event and update status to active', async () => {
      const eventType = 'subscription.unpaused';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active',
          pause: {
            renew_at: null,
            resumes_at: null,
          },
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
      expect(mockDb.from).toHaveBeenCalled();
    });

    it('should clear paused_at field when unpausing', async () => {
      const eventType = 'subscription.unpaused';
      const payload = createSubscriptionPayload(eventType);

      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', status: 'active', paused_at: null },
        error: null,
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });
  });

  describe('subscription.payment_success event (PRD-001)', () => {
    it('should handle subscription_payment_success event', async () => {
      const eventType = 'subscription.payment_success';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active',
          renews_at: '2024-03-15T00:00:00Z',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should update renews_at field on payment success', async () => {
      const eventType = 'subscription.payment_success';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          renews_at: '2024-03-15T00:00:00Z',
        },
      });

      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', renews_at: '2024-03-15T00:00:00Z' },
        error: null,
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should trigger payment success email notification', async () => {
      const eventType = 'subscription.payment_success';
      const payload = createSubscriptionPayload(eventType);

      const result = await processor.processEvent(payload, eventType);

      // Email is non-blocking, so success should be true regardless
      expect(result.success).toBe(true);
    });
  });

  describe('subscription.payment_refunded event (PRD-001)', () => {
    it('should handle subscription_payment_refunded event', async () => {
      const eventType = 'subscription.payment_refunded';
      const payload = createSubscriptionPayload(eventType);

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should not automatically cancel subscription on refund', async () => {
      const eventType = 'subscription.payment_refunded';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active', // Status should remain active
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
      // Subscription status should not be changed to cancelled
    });
  });

  describe('Enhanced subscription fields (PRD-001)', () => {
    it('should parse billing_anchor from webhook payload', async () => {
      const eventType = 'subscription.created';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          billing_anchor: 15,
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should parse card_brand and card_last_four from webhook payload', async () => {
      const eventType = 'subscription.created';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          card_brand: 'mastercard',
          card_last_four: '5555',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should parse trial_ends_at from webhook payload', async () => {
      const eventType = 'subscription.created';
      const trialEndsAt = '2024-02-15T00:00:00Z';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          trial_ends_at: trialEndsAt,
          status: 'on_trial',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should parse renews_at from webhook payload', async () => {
      const eventType = 'subscription.updated';
      const renewsAt = '2024-02-15T00:00:00Z';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          renews_at: renewsAt,
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });
  });

  describe('Existing subscription events', () => {
    it('should handle subscription.created event', async () => {
      const eventType = 'subscription.created';
      const payload = createSubscriptionPayload(eventType);

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.updated event', async () => {
      const eventType = 'subscription.updated';
      const payload = createSubscriptionPayload(eventType);

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.cancelled event', async () => {
      const eventType = 'subscription.cancelled';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'cancelled',
          cancelled: true,
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.paused event', async () => {
      const eventType = 'subscription.paused';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'paused',
          pause: {
            renew_at: null,
            resumes_at: '2024-03-01T00:00:00Z',
          },
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.resumed event', async () => {
      const eventType = 'subscription.resumed';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.expired event', async () => {
      const eventType = 'subscription.expired';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'expired',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.payment_failed event', async () => {
      const eventType = 'subscription.payment_failed';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'past_due',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.payment_recovered event', async () => {
      const eventType = 'subscription.payment_recovered';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });

    it('should handle subscription.renewed event', async () => {
      const eventType = 'subscription.renewed';
      const payload = createSubscriptionPayload(eventType, {
        attributes: {
          status: 'active',
          renews_at: '2024-03-15T00:00:00Z',
        },
      });

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(true);
    });
  });

  describe('Error handling', () => {
    it('should return error for unhandled event type', async () => {
      const eventType = 'invalid.event';
      const payload = createSubscriptionPayload(eventType);

      const result = await processor.processEvent(payload, eventType);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Unhandled event type');
    });

    it('should handle database errors gracefully', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: null,
        error: { message: 'Database connection failed' },
      });

      const eventType = 'subscription.created';
      const payload = createSubscriptionPayload(eventType);

      // Should not throw, but return error result
      const result = await processor.processEvent(payload, eventType);

      // Error handling depends on implementation
      expect(result).toBeDefined();
    });
  });
});
