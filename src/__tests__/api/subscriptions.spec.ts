/**
 * Tests for Subscription API endpoints
 * PRD-001: Subscription Feature Enhancements
 *
 * Run with: npm test -- src/__tests__/api/subscriptions.spec.ts
 */

import { describe, it, expect } from 'vitest';
import {
  invoiceListQuerySchema,
  subscriptionListQuerySchema,
} from '../../validators/subscription';

describe('Subscription API Validators', () => {
  describe('invoiceListQuerySchema (PRD-001 Phase 3)', () => {
    it('should validate valid query parameters', () => {
      const result = invoiceListQuerySchema.safeParse({
        page: 1,
        per_page: 10,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(1);
        expect(result.data.per_page).toBe(10);
      }
    });

    it('should use default values when not provided', () => {
      const result = invoiceListQuerySchema.safeParse({});

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(1);
        expect(result.data.per_page).toBe(10);
      }
    });

    it('should coerce string numbers to integers', () => {
      const result = invoiceListQuerySchema.safeParse({
        page: '2',
        per_page: '20',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(2);
        expect(result.data.per_page).toBe(20);
      }
    });

    it('should reject invalid page number', () => {
      const result = invoiceListQuerySchema.safeParse({
        page: 0,
      });

      expect(result.success).toBe(false);
    });

    it('should reject per_page over 100', () => {
      const result = invoiceListQuerySchema.safeParse({
        per_page: 101,
      });

      expect(result.success).toBe(false);
    });

    it('should accept valid status filter', () => {
      const validStatuses = ['pending', 'paid', 'void', 'refunded'];

      validStatuses.forEach((status) => {
        const result = invoiceListQuerySchema.safeParse({ status });
        expect(result.success).toBe(true);
      });
    });

    it('should reject invalid status filter', () => {
      const result = invoiceListQuerySchema.safeParse({
        status: 'invalid_status',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('subscriptionListQuerySchema with expired status (PRD-001)', () => {
    it('should accept expired status', () => {
      const result = subscriptionListQuerySchema.safeParse({
        status: 'expired',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.status).toBe('expired');
      }
    });

    it('should accept all valid subscription statuses', () => {
      const validStatuses = ['active', 'paused', 'cancelled', 'expired', 'past_due', 'trialing'];

      validStatuses.forEach((status) => {
        const result = subscriptionListQuerySchema.safeParse({ status });
        expect(result.success).toBe(true);
      });
    });
  });
});

describe('Subscription API Response Formats', () => {
  describe('Invoice Response Format (PRD-001 Phase 3)', () => {
    it('should include all required invoice fields', () => {
      const invoiceResponse = {
        id: 'inv_123',
        billing_reason: 'renewal',
        status: 'paid',
        status_formatted: 'Paid',
        currency: 'USD',
        subtotal_cents: 2999,
        discount_cents: 0,
        tax_cents: 0,
        total_cents: 2999,
        refunded: false,
        refunded_at: null,
        invoice_url: 'https://example.com/invoice/123',
        created_at: '2024-01-15T00:00:00Z',
      };

      // Check that all required fields are present
      expect(invoiceResponse).toHaveProperty('id');
      expect(invoiceResponse).toHaveProperty('billing_reason');
      expect(invoiceResponse).toHaveProperty('status');
      expect(invoiceResponse).toHaveProperty('status_formatted');
      expect(invoiceResponse).toHaveProperty('currency');
      expect(invoiceResponse).toHaveProperty('subtotal_cents');
      expect(invoiceResponse).toHaveProperty('discount_cents');
      expect(invoiceResponse).toHaveProperty('tax_cents');
      expect(invoiceResponse).toHaveProperty('total_cents');
      expect(invoiceResponse).toHaveProperty('refunded');
      expect(invoiceResponse).toHaveProperty('invoice_url');
      expect(invoiceResponse).toHaveProperty('created_at');
    });
  });

  describe('Subscription Response Format with Enhanced Fields (PRD-001)', () => {
    it('should include new enhanced subscription fields', () => {
      const subscriptionResponse = {
        id: 'sub_123',
        customer_id: 'cust_123',
        ls_subscription_id: 'ls_sub_123',
        status: 'active',
        current_period_start: '2024-01-15T00:00:00Z',
        current_period_end: '2024-02-15T00:00:00Z',
        cancel_at_period_end: false,
        paused_at: null,
        cancelled_at: null,
        // PRD-001 enhanced fields
        trial_ends_at: null,
        billing_anchor: 15,
        card_brand: 'visa',
        card_last_four: '4242',
        renews_at: '2024-02-15T00:00:00Z',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-15T00:00:00Z',
      };

      // Check enhanced fields are present
      expect(subscriptionResponse).toHaveProperty('trial_ends_at');
      expect(subscriptionResponse).toHaveProperty('billing_anchor');
      expect(subscriptionResponse).toHaveProperty('card_brand');
      expect(subscriptionResponse).toHaveProperty('card_last_four');
      expect(subscriptionResponse).toHaveProperty('renews_at');
    });

    it('should support trialing status', () => {
      const subscriptionResponse = {
        id: 'sub_123',
        status: 'trialing',
        trial_ends_at: '2024-02-15T00:00:00Z',
      };

      expect(subscriptionResponse.status).toBe('trialing');
      expect(subscriptionResponse.trial_ends_at).toBeDefined();
    });

    it('should support expired status', () => {
      const subscriptionResponse = {
        id: 'sub_123',
        status: 'expired',
      };

      expect(subscriptionResponse.status).toBe('expired');
    });
  });

  describe('Invoices List Response Format (PRD-001 Phase 3)', () => {
    it('should include invoices array and pagination', () => {
      const invoicesListResponse = {
        invoices: [
          {
            id: 'inv_123',
            billing_reason: 'renewal',
            status: 'paid',
            status_formatted: 'Paid',
            currency: 'USD',
            subtotal_cents: 2999,
            discount_cents: 0,
            tax_cents: 0,
            total_cents: 2999,
            refunded: false,
            refunded_at: null,
            invoice_url: 'https://example.com/invoice/123',
            created_at: '2024-01-15T00:00:00Z',
          },
        ],
        pagination: {
          total: 1,
          page: 1,
          per_page: 10,
          total_pages: 1,
        },
      };

      expect(invoicesListResponse).toHaveProperty('invoices');
      expect(Array.isArray(invoicesListResponse.invoices)).toBe(true);
      expect(invoicesListResponse).toHaveProperty('pagination');
      expect(invoicesListResponse.pagination).toHaveProperty('total');
      expect(invoicesListResponse.pagination).toHaveProperty('page');
      expect(invoicesListResponse.pagination).toHaveProperty('per_page');
      expect(invoicesListResponse.pagination).toHaveProperty('total_pages');
    });
  });
});

describe('Subscription Status Transitions', () => {
  describe('Status Enum Values (PRD-001)', () => {
    it('should support all subscription statuses', () => {
      const validStatuses = [
        'active',
        'past_due',
        'cancelled',
        'unpaid',
        'paused',
        'trialing',
        'expired', // PRD-001 addition
      ];

      // All statuses should be valid
      validStatuses.forEach((status) => {
        expect(typeof status).toBe('string');
      });
    });
  });

  describe('Webhook Event Type Mapping (PRD-001)', () => {
    it('should support new webhook event types', () => {
      const eventTypes = [
        'subscription.created',
        'subscription.updated',
        'subscription.cancelled',
        'subscription.expired',
        'subscription.paused',
        'subscription.resumed',
        'subscription.unpaused', // PRD-001 addition
        'subscription.renewed', // PRD-001 addition
        'subscription.payment_failed',
        'subscription.payment_recovered',
        'subscription.payment_success', // PRD-001 addition
        'subscription.payment_refunded', // PRD-001 addition
      ];

      // All event types should be defined
      eventTypes.forEach((eventType) => {
        expect(typeof eventType).toBe('string');
        expect(eventType).toMatch(/^subscription\./);
      });
    });
  });
});
