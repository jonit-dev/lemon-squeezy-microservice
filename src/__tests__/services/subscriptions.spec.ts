/**
 * Tests for Subscription Service
 * PRD-001: Subscription Feature Enhancements
 *
 * Run with: npm test -- src/__tests__/services/subscriptions.spec.ts
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { SubscriptionService } from '../../services/subscriptions';
import type { LSSubscriptionAttributes } from '../../types/lemonsqueezy';

// Mock the LemonSqueezy client
vi.mock('../../services/lemonsqueezy.js', () => ({
  LemonSqueezyClient: vi.fn().mockImplementation(() => ({
    getSubscriptionInvoices: vi.fn().mockResolvedValue({
      data: [
        {
          id: 'inv_123',
          type: 'subscription-invoices',
          attributes: {
            subscription_id: 123456,
            store_id: 1,
            billing_reason: 'initial',
            card_brand: 'visa',
            card_last_four: '4242',
            currency: 'USD',
            currency_rate: '1.00',
            subtotal: 2999,
            discount_total: 0,
            tax: 0,
            total: 2999,
            subtotal_usd: 2999,
            discount_total_usd: 0,
            tax_usd: 0,
            total_usd: 2999,
            status: 'paid',
            status_formatted: 'Paid',
            refunded: false,
            refunded_at: null,
            urls: {
              invoice_url: 'https://example.com/invoice/123',
            },
            created_at: '2024-01-15T00:00:00Z',
            updated_at: '2024-01-15T00:00:00Z',
            test_mode: true,
          },
        },
      ],
      meta: {
        page: {
          currentPage: 1,
          from: 1,
          lastPage: 1,
          perPage: 10,
          to: 1,
          total: 1,
        },
      },
      links: {
        first: 'https://api.lemonsqueezy.com/v1/subscription-invoices?page=1',
        last: 'https://api.lemonsqueezy.com/v1/subscription-invoices?page=1',
      },
    }),
    generateSubscriptionInvoice: vi.fn().mockResolvedValue({
      data: {
        id: 'inv_new_123',
        type: 'subscription-invoices',
        attributes: {
          subscription_id: 123456,
          store_id: 1,
          billing_reason: 'renewal',
          card_brand: 'visa',
          card_last_four: '4242',
          currency: 'USD',
          currency_rate: '1.00',
          subtotal: 2999,
          discount_total: 0,
          tax: 0,
          total: 2999,
          subtotal_usd: 2999,
          discount_total_usd: 0,
          tax_usd: 0,
          total_usd: 2999,
          status: 'paid',
          status_formatted: 'Paid',
          refunded: false,
          refunded_at: null,
          urls: {
            invoice_url: 'https://example.com/invoice/new_123',
          },
          created_at: '2024-01-15T00:00:00Z',
          updated_at: '2024-01-15T00:00:00Z',
          test_mode: true,
        },
      },
    }),
  })),
  withRetry: vi.fn((fn) => fn()),
}));

// Create mock database client
const createMockDb = () => ({
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  insert: vi.fn().mockReturnThis(),
  upsert: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
});

describe('SubscriptionService', () => {
  let mockDb: ReturnType<typeof createMockDb>;
  let service: SubscriptionService;

  beforeEach(() => {
    mockDb = createMockDb();
    service = new SubscriptionService(mockDb as any);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('parseSubscriptionData (PRD-001)', () => {
    const createMockAttributes = (overrides: Partial<LSSubscriptionAttributes> = {}): LSSubscriptionAttributes => ({
      id: 123,
      customer_id: 456,
      order_id: 789,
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
      billing_anchor: null,
      renews_at: null,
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
      ...overrides,
    });

    it('should parse billing_anchor from webhook payload', () => {
      const attrs = createMockAttributes({ billing_anchor: 15 });

      const result = service.parseSubscriptionData(attrs);

      expect(result.billingAnchor).toBe(15);
    });

    it('should handle null billing_anchor', () => {
      const attrs = createMockAttributes({ billing_anchor: null });

      const result = service.parseSubscriptionData(attrs);

      expect(result.billingAnchor).toBeUndefined();
    });

    it('should parse card_brand from webhook payload', () => {
      const attrs = createMockAttributes({ card_brand: 'mastercard' });

      const result = service.parseSubscriptionData(attrs);

      expect(result.cardBrand).toBe('mastercard');
    });

    it('should parse card_last_four from webhook payload', () => {
      const attrs = createMockAttributes({ card_last_four: '5555' });

      const result = service.parseSubscriptionData(attrs);

      expect(result.cardLastFour).toBe('5555');
    });

    it('should parse trial_ends_at from webhook payload', () => {
      const trialEndsAt = '2024-02-15T00:00:00Z';
      const attrs = createMockAttributes({ trial_ends_at: trialEndsAt });

      const result = service.parseSubscriptionData(attrs);

      expect(result.trialEndsAt).toEqual(new Date(trialEndsAt));
    });

    it('should handle null trial_ends_at', () => {
      const attrs = createMockAttributes({ trial_ends_at: null });

      const result = service.parseSubscriptionData(attrs);

      expect(result.trialEndsAt).toBeUndefined();
    });

    it('should parse renews_at from webhook payload', () => {
      const renewsAt = '2024-02-15T00:00:00Z';
      const attrs = createMockAttributes({ renews_at: renewsAt });

      const result = service.parseSubscriptionData(attrs);

      expect(result.renewsAt).toEqual(new Date(renewsAt));
    });

    it('should handle null renews_at', () => {
      const attrs = createMockAttributes({ renews_at: null });

      const result = service.parseSubscriptionData(attrs);

      expect(result.renewsAt).toBeUndefined();
    });

    it('should map status correctly', () => {
      const testCases = [
        { input: 'active', expected: 'active' },
        { input: 'paused', expected: 'paused' },
        { input: 'cancelled', expected: 'cancelled' },
        { input: 'expired', expected: 'expired' },
        { input: 'past_due', expected: 'past_due' },
        { input: 'on_trial', expected: 'trialing' },
        { input: 'trialing', expected: 'trialing' },
      ];

      testCases.forEach(({ input, expected }) => {
        const attrs = createMockAttributes({ status: input });
        const result = service.parseSubscriptionData(attrs);
        expect(result.status).toBe(expected);
      });
    });

    it('should include all enhanced fields in parsed data', () => {
      const attrs = createMockAttributes({
        billing_anchor: 15,
        card_brand: 'visa',
        card_last_four: '4242',
        trial_ends_at: '2024-02-15T00:00:00Z',
        renews_at: '2024-03-15T00:00:00Z',
      });

      const result = service.parseSubscriptionData(attrs);

      expect(result.billingAnchor).toBe(15);
      expect(result.cardBrand).toBe('visa');
      expect(result.cardLastFour).toBe('4242');
      expect(result.trialEndsAt).toEqual(new Date('2024-02-15T00:00:00Z'));
      expect(result.renewsAt).toEqual(new Date('2024-03-15T00:00:00Z'));
    });
  });

  describe('listSubscriptionInvoices (PRD-001 Phase 3)', () => {
    it('should list subscription invoices', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
        },
        error: null,
      });

      const result = await service.listSubscriptionInvoices('proj_123', 'sub_uuid_123', 1, 10);

      expect(result.invoices).toBeDefined();
      expect(result.invoices.length).toBeGreaterThan(0);
      expect(result.invoices[0]).toHaveProperty('id');
      expect(result.invoices[0]).toHaveProperty('billing_reason');
      expect(result.invoices[0]).toHaveProperty('invoice_url');
      expect(result.pagination).toBeDefined();
      expect(result.pagination.total).toBeDefined();
    });

    it('should return array of invoices with correct structure', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
        },
        error: null,
      });

      const result = await service.listSubscriptionInvoices('proj_123', 'sub_uuid_123');

      expect(result.invoices[0]).toMatchObject({
        id: expect.any(String),
        billing_reason: expect.any(String),
        status: expect.any(String),
        status_formatted: expect.any(String),
        currency: expect.any(String),
        subtotal_cents: expect.any(Number),
        discount_cents: expect.any(Number),
        tax_cents: expect.any(Number),
        total_cents: expect.any(Number),
        refunded: expect.any(Boolean),
        invoice_url: expect.any(String),
        created_at: expect.any(String),
      });
    });

    it('should throw error when subscription not found', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: null,
        error: { message: 'Not found' },
      });

      await expect(
        service.listSubscriptionInvoices('proj_123', 'nonexistent_sub')
      ).rejects.toThrow('Subscription not found');
    });

    it('should support pagination parameters', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
        },
        error: null,
      });

      const result = await service.listSubscriptionInvoices('proj_123', 'sub_uuid_123', 2, 5);

      expect(result.pagination.page).toBeDefined();
      expect(result.pagination.per_page).toBeDefined();
    });
  });

  describe('generateSubscriptionInvoice (PRD-001 Phase 3)', () => {
    it('should generate subscription invoice', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
          status: 'active',
        },
        error: null,
      });

      const result = await service.generateSubscriptionInvoice('proj_123', 'sub_uuid_123');

      expect(result).toHaveProperty('id');
      expect(result).toHaveProperty('invoice_url');
      expect(result.invoice_url).toContain('https://');
    });

    it('should return invoice URL', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
          status: 'active',
        },
        error: null,
      });

      const result = await service.generateSubscriptionInvoice('proj_123', 'sub_uuid_123');

      expect(result.invoice_url).toBeDefined();
      expect(typeof result.invoice_url).toBe('string');
    });

    it('should throw error when subscription not found', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: null,
        error: { message: 'Not found' },
      });

      await expect(
        service.generateSubscriptionInvoice('proj_123', 'nonexistent_sub')
      ).rejects.toThrow('Subscription not found');
    });

    it('should throw error for non-active subscriptions', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
          status: 'cancelled',
        },
        error: null,
      });

      await expect(
        service.generateSubscriptionInvoice('proj_123', 'sub_uuid_123')
      ).rejects.toThrow('Can only generate invoices for active or past_due subscriptions');
    });

    it('should allow invoice generation for past_due subscriptions', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: {
          id: 'sub_uuid_123',
          project_id: 'proj_123',
          ls_subscription_id: 'ls_sub_123',
          status: 'past_due',
        },
        error: null,
      });

      const result = await service.generateSubscriptionInvoice('proj_123', 'sub_uuid_123');

      expect(result).toHaveProperty('id');
    });
  });

  describe('createSubscription with enhanced fields (PRD-001)', () => {
    it('should store billing_anchor when creating subscription', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'prod_123' },
        error: null,
      });
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', billing_anchor: 15 },
        error: null,
      });

      const subscriptionData = {
        lsSubscriptionId: 'ls_123',
        status: 'active' as const,
        lsVariantId: 'var_123',
        cancelAtPeriodEnd: false,
        billingAnchor: 15,
      };

      await service.createSubscription('proj_123', 'cust_123', 'ls_sub_123', subscriptionData);

      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('should store card_brand and card_last_four when creating subscription', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'prod_123' },
        error: null,
      });
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', card_brand: 'visa', card_last_four: '4242' },
        error: null,
      });

      const subscriptionData = {
        lsSubscriptionId: 'ls_123',
        status: 'active' as const,
        lsVariantId: 'var_123',
        cancelAtPeriodEnd: false,
        cardBrand: 'visa',
        cardLastFour: '4242',
      };

      await service.createSubscription('proj_123', 'cust_123', 'ls_sub_123', subscriptionData);

      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('should store renews_at when creating subscription', async () => {
      const renewsAt = new Date('2024-02-15T00:00:00Z');

      mockDb.single.mockResolvedValueOnce({
        data: { id: 'prod_123' },
        error: null,
      });
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', renews_at: renewsAt.toISOString() },
        error: null,
      });

      const subscriptionData = {
        lsSubscriptionId: 'ls_123',
        status: 'active' as const,
        lsVariantId: 'var_123',
        cancelAtPeriodEnd: false,
        renewsAt,
      };

      await service.createSubscription('proj_123', 'cust_123', 'ls_sub_123', subscriptionData);

      expect(mockDb.insert).toHaveBeenCalled();
    });
  });

  describe('updateSubscription with enhanced fields (PRD-001)', () => {
    it('should update billing_anchor', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', billing_anchor: 20 },
        error: null,
      });

      await service.updateSubscription('proj_123', 'ls_sub_123', {
        billingAnchor: 20,
      });

      expect(mockDb.update).toHaveBeenCalled();
    });

    it('should update card_brand and card_last_four', async () => {
      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', card_brand: 'mastercard', card_last_four: '5555' },
        error: null,
      });

      await service.updateSubscription('proj_123', 'ls_sub_123', {
        cardBrand: 'mastercard',
        cardLastFour: '5555',
      });

      expect(mockDb.update).toHaveBeenCalled();
    });

    it('should update renews_at', async () => {
      const renewsAt = new Date('2024-03-15T00:00:00Z');

      mockDb.single.mockResolvedValueOnce({
        data: { id: 'sub_123', renews_at: renewsAt.toISOString() },
        error: null,
      });

      await service.updateSubscription('proj_123', 'ls_sub_123', {
        renewsAt,
      });

      expect(mockDb.update).toHaveBeenCalled();
    });
  });
});
