import { Database } from '../types/database';
import {
  SubscriptionData,
  LSSubscriptionAttributes,
} from '../types/lemonsqueezy';
import { LemonSqueezyClient, withRetry } from './lemonsqueezy.js';

/**
 * Subscription service for managing subscription records
 */
export class SubscriptionService {
  private lsClient: LemonSqueezyClient;

  constructor(private db: Database) {
    this.lsClient = new LemonSqueezyClient();
  }

  /**
   * Create a new subscription from Lemon Squeezy event
   * @param projectId - Project UUID
   * @param customerId - Customer UUID
   * @param productId - Product UUID (optional, can be looked up)
   * @param lsSubscriptionId - Lemon Squeezy subscription ID
   * @param subscriptionData - Subscription data from LS
   * @returns Created subscription record
   */
  async createSubscription(
    projectId: string,
    customerId: string,
    lsSubscriptionId: string,
    subscriptionData: SubscriptionData
  ): Promise<Record<string, unknown>> {
    // Look up product by LS variant ID if needed
    let productId: string | null = null;
    if (subscriptionData.lsVariantId) {
      const { data: product } = await this.db
        .from('products')
        .select('id')
        .eq('project_id', projectId)
        .eq('ls_variant_id', subscriptionData.lsVariantId)
        .single();

      productId = product?.id || null;
    }

    const { data, error } = await this.db
      .from('subscriptions')
      .insert({
        project_id: projectId,
        customer_id: customerId,
        product_id: productId,
        ls_subscription_id: lsSubscriptionId,
        status: subscriptionData.status,
        ls_variant_id: subscriptionData.lsVariantId,
        cancel_at_period_end: subscriptionData.cancelAtPeriodEnd,
        current_period_start: subscriptionData.currentPeriodStart?.toISOString() || null,
        current_period_end: subscriptionData.currentPeriodEnd?.toISOString() || null,
        paused_at: subscriptionData.pausedAt?.toISOString() || null,
        cancelled_at: subscriptionData.cancelledAt?.toISOString() || null,
        trial_ends_at: subscriptionData.trialEndsAt?.toISOString() || null,
        // PRD-001: Enhanced subscription fields
        billing_anchor: subscriptionData.billingAnchor || null,
        card_brand: subscriptionData.cardBrand || null,
        card_last_four: subscriptionData.cardLastFour || null,
        renews_at: subscriptionData.renewsAt?.toISOString() || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to create subscription: ${error.message}`);
    }

    return data;
  }

  /**
   * Update an existing subscription from Lemon Squeezy event
   * @param projectId - Project UUID
   * @param lsSubscriptionId - Lemon Squeezy subscription ID
   * @param subscriptionData - Updated subscription data
   * @returns Updated subscription record
   */
  async updateSubscription(
    projectId: string,
    lsSubscriptionId: string,
    subscriptionData: Partial<SubscriptionData>
  ): Promise<Record<string, unknown>> {
    // Build update object with only provided fields
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (subscriptionData.status !== undefined) {
      updateData.status = subscriptionData.status;
    }
    if (subscriptionData.lsVariantId !== undefined) {
      updateData.ls_variant_id = subscriptionData.lsVariantId;
    }
    if (subscriptionData.cancelAtPeriodEnd !== undefined) {
      updateData.cancel_at_period_end = subscriptionData.cancelAtPeriodEnd;
    }
    if (subscriptionData.currentPeriodStart !== undefined) {
      updateData.current_period_start = subscriptionData.currentPeriodStart.toISOString();
    }
    if (subscriptionData.currentPeriodEnd !== undefined) {
      updateData.current_period_end = subscriptionData.currentPeriodEnd.toISOString();
    }
    if (subscriptionData.pausedAt !== undefined) {
      updateData.paused_at = subscriptionData.pausedAt.toISOString();
    }
    if (subscriptionData.cancelledAt !== undefined) {
      updateData.cancelled_at = subscriptionData.cancelledAt.toISOString();
    }
    if (subscriptionData.trialEndsAt !== undefined) {
      updateData.trial_ends_at = subscriptionData.trialEndsAt.toISOString();
    }
    if (subscriptionData.metadata !== undefined) {
      updateData.metadata = subscriptionData.metadata;
    }
    // PRD-001: Enhanced subscription fields
    if (subscriptionData.billingAnchor !== undefined) {
      updateData.billing_anchor = subscriptionData.billingAnchor;
    }
    if (subscriptionData.cardBrand !== undefined) {
      updateData.card_brand = subscriptionData.cardBrand;
    }
    if (subscriptionData.cardLastFour !== undefined) {
      updateData.card_last_four = subscriptionData.cardLastFour;
    }
    if (subscriptionData.renewsAt !== undefined) {
      updateData.renews_at = subscriptionData.renewsAt.toISOString();
    }

    const { data, error } = await this.db
      .from('subscriptions')
      .update(updateData)
      .eq('project_id', projectId)
      .eq('ls_subscription_id', lsSubscriptionId)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to update subscription: ${error.message}`);
    }

    return data;
  }

  /**
   * Cancel a subscription by LS subscription ID
   * @param projectId - Project UUID
   * @param lsSubscriptionId - Lemon Squeezy subscription ID
   * @param cancelledAt - Cancellation timestamp
   * @returns Updated subscription record
   */
  async cancelSubscriptionByLsId(
    projectId: string,
    lsSubscriptionId: string,
    cancelledAt: Date = new Date()
  ): Promise<Record<string, unknown>> {
    return this.updateSubscription(projectId, lsSubscriptionId, {
      status: 'cancelled',
      cancelledAt,
      cancelAtPeriodEnd: false,
    });
  }

  /**
   * Get subscription by Lemon Squeezy subscription ID
   * @param projectId - Project UUID
   * @param lsSubscriptionId - Lemon Squeezy subscription ID
   * @returns Subscription record or null
   */
  async getSubscriptionByLsId(
    projectId: string,
    lsSubscriptionId: string
  ): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('project_id', projectId)
      .eq('ls_subscription_id', lsSubscriptionId)
      .single();

    if (error || !data) {
      return null;
    }

    return data;
  }

  /**
   * Get subscription by internal UUID
   * @param subscriptionId - Subscription UUID
   * @returns Subscription record or null
   */
  async getSubscriptionById(
    subscriptionId: string
  ): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .single();

    if (error || !data) {
      return null;
    }

    return data;
  }

  /**
   * Get all subscriptions for a customer
   * @param projectId - Project UUID
   * @param customerId - Customer UUID
   * @param status - Optional status filter
   * @returns Array of subscription records
   */
  async getCustomerSubscriptions(
    projectId: string,
    customerId: string,
    status?: string
  ): Promise<Record<string, unknown>[]> {
    let query = this.db
      .from('subscriptions')
      .select('*')
      .eq('project_id', projectId)
      .eq('customer_id', customerId);

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`Failed to get subscriptions: ${error.message}`);
    }

    return data || [];
  }

  /**
   * Parse subscription data from Lemon Squeezy attributes
   * @param attributes - LS subscription attributes
   * @returns Parsed subscription data
   */
  parseSubscriptionData(
    attributes: LSSubscriptionAttributes
  ): SubscriptionData {
    return {
      lsSubscriptionId: String(attributes.id),
      status: this.mapStatus(attributes.status),
      lsVariantId: String(attributes.variant_id),
      cancelAtPeriodEnd: attributes.cancelled,
      currentPeriodStart: attributes.created_at
        ? new Date(attributes.created_at)
        : undefined,
      currentPeriodEnd: attributes.updated_at
        ? new Date(attributes.updated_at)
        : undefined,
      pausedAt: attributes.pause?.resumes_at
        ? new Date(attributes.pause.resumes_at)
        : undefined,
      cancelledAt: attributes.cancelled ? new Date() : undefined,
      trialEndsAt: attributes.trial_ends_at
        ? new Date(attributes.trial_ends_at)
        : undefined,
      // PRD-001: Enhanced subscription fields
      billingAnchor: attributes.billing_anchor ?? undefined,
      cardBrand: attributes.card_brand || undefined,
      cardLastFour: attributes.card_last_four || undefined,
      renewsAt: attributes.renews_at
        ? new Date(attributes.renews_at)
        : undefined,
      metadata: {
        product_name: attributes.product_name,
        variant_name: attributes.variant_name,
        card_brand: attributes.card_brand,
        card_last_four: attributes.card_last_four,
        urls: attributes.urls,
      },
    };
  }

  /**
   * Map Lemon Squeezy status to internal status
   * @param lsStatus - LS status string
   * @returns Internal status
   */
  private mapStatus(lsStatus: string): SubscriptionData['status'] {
    const statusMap: Record<string, SubscriptionData['status']> = {
      active: 'active',
      paused: 'paused',
      cancelled: 'cancelled',
      expired: 'expired',
      past_due: 'past_due',
      unpaid: 'past_due',
      on_trial: 'trialing',
      trialing: 'trialing',
    };

    return statusMap[lsStatus] || 'active';
  }

  // ========================================================================
  // Subscription Management Methods (Phase 7)
  // ========================================================================

  /**
   * Get subscriptions with filters and pagination
   * @param projectId - Project UUID
   * @param filters - Optional filters (customer_id, status, product_id)
   * @param page - Page number (default 1)
   * @param perPage - Items per page (default 20, max 100)
   * @returns Subscriptions with pagination metadata
   */
  async getSubscriptions(
    projectId: string,
    filters: {
      customer_id?: string;
      status?: string;
      product_id?: string;
    } = {},
    page: number = 1,
    perPage: number = 20
  ): Promise<{
    subscriptions: Array<Record<string, unknown>>;
    pagination: {
      total: number;
      page: number;
      per_page: number;
      total_pages: number;
    };
  }> {
    // Build query
    let query = this.db
      .from('subscriptions')
      .select('*, customer:customers!inner(email, name, external_id), product:products!inner(id, name, type)', {
        count: 'exact',
      })
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });

    // Apply filters
    if (filters.customer_id) {
      query = query.eq('customer_id', filters.customer_id);
    }
    if (filters.status) {
      query = query.eq('status', filters.status);
    }
    if (filters.product_id) {
      query = query.eq('product_id', filters.product_id);
    }

    // Apply pagination
    const offset = (page - 1) * perPage;
    query = query.range(offset, offset + perPage - 1);

    const { data, error, count } = await query;

    if (error) {
      throw new Error(`Failed to get subscriptions: ${error.message}`);
    }

    const total = count || 0;
    const totalPages = Math.ceil(total / perPage);

    return {
      subscriptions: (data || []).map((sub: Record<string, unknown>) => this.formatSubscriptionResponse(sub)),
      pagination: {
        total,
        page,
        per_page: perPage,
        total_pages: totalPages,
      },
    };
  }

  /**
   * Cancel a subscription (immediately or at period end)
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @param immediately - Whether to cancel immediately or at period end
   * @returns Updated subscription record
   */
  async cancelSubscription(
    projectId: string,
    subscriptionId: string,
    immediately: boolean = false
  ): Promise<Record<string, unknown>> {
    // Get subscription record
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    // Check if already cancelled
    if (subscription.status === 'cancelled' || subscription.status === 'expired') {
      throw new Error('Subscription is already cancelled or expired');
    }

    try {
      if (immediately) {
        // Cancel immediately via LS API
        await withRetry(() =>
          this.lsClient['request'](`/subscriptions/${subscription.ls_subscription_id}`, {
            method: 'DELETE',
          })
        );

        // Update local record
        const { data: updatedSub, error: updateError } = await this.db
          .from('subscriptions')
          .update({
            status: 'cancelled',
            cancelled_at: new Date().toISOString(),
            cancel_at_period_end: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', subscriptionId)
          .select()
          .single();

        if (updateError || !updatedSub) {
          throw new Error(`Failed to update subscription: ${updateError?.message}`);
        }

        return this.formatSubscriptionResponse(updatedSub);
      } else {
        // Set cancel_at_period_end flag
        await withRetry(() =>
          this.lsClient['request'](`/subscriptions/${subscription.ls_subscription_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              data: {
                type: 'subscriptions',
                id: subscription.ls_subscription_id,
                attributes: {
                  cancelled: true,
                },
              },
            }),
          })
        );

        // Update local record
        const { data: updatedSub, error: updateError } = await this.db
          .from('subscriptions')
          .update({
            cancel_at_period_end: true,
            updated_at: new Date().toISOString(),
          })
          .eq('id', subscriptionId)
          .select()
          .single();

        if (updateError || !updatedSub) {
          throw new Error(`Failed to update subscription: ${updateError?.message}`);
        }

        return this.formatSubscriptionResponse({
          ...updatedSub,
          ends_at: subscription.current_period_end,
        });
      }
    } catch (error) {
      throw new Error(
        `Failed to cancel subscription: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Resume a cancelled subscription (before period end)
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @returns Updated subscription record
   */
  async resumeSubscription(
    projectId: string,
    subscriptionId: string
  ): Promise<Record<string, unknown>> {
    // Get subscription record
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    // Check if can be resumed
    if (!subscription.cancel_at_period_end) {
      throw new Error('Subscription is not scheduled for cancellation');
    }

    if (subscription.status === 'cancelled' || subscription.status === 'expired') {
      throw new Error('Cannot resume a cancelled or expired subscription');
    }

    try {
      // Resume via LS API
      await withRetry(() =>
        this.lsClient['request'](`/subscriptions/${subscription.ls_subscription_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            data: {
              type: 'subscriptions',
              id: subscription.ls_subscription_id,
              attributes: {
                cancelled: false,
              },
            },
          }),
        })
      );

      // Update local record
      const { data: updatedSub, error: updateError } = await this.db
        .from('subscriptions')
        .update({
          cancel_at_period_end: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscriptionId)
        .select()
        .single();

      if (updateError || !updatedSub) {
        throw new Error(`Failed to update subscription: ${updateError?.message}`);
      }

      return this.formatSubscriptionResponse(updatedSub);
    } catch (error) {
      throw new Error(
        `Failed to resume subscription: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Pause a subscription
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @param resumeAt - Optional ISO date string to auto-resume
   * @param mode - Pause mode ('void' or 'free')
   * @returns Updated subscription record
   */
  async pauseSubscription(
    projectId: string,
    subscriptionId: string,
    resumeAt?: string,
    mode: 'void' | 'free' = 'void'
  ): Promise<Record<string, unknown>> {
    // Get subscription record
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    // Check if already paused
    if (subscription.status === 'paused') {
      throw new Error('Subscription is already paused');
    }

    if (subscription.status !== 'active') {
      throw new Error('Can only pause active subscriptions');
    }

    try {
      // Pause via LS API
      await withRetry(() =>
        this.lsClient['request'](`/subscriptions/${subscription.ls_subscription_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            data: {
              type: 'subscriptions',
              id: subscription.ls_subscription_id,
              attributes: {
                pause: {
                  mode: mode,
                  resumes_at: resumeAt || null,
                },
              },
            },
          }),
        })
      );

      // Update local record
      const { data: updatedSub, error: updateError } = await this.db
        .from('subscriptions')
        .update({
          status: 'paused',
          paused_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscriptionId)
        .select()
        .single();

      if (updateError || !updatedSub) {
        throw new Error(`Failed to update subscription: ${updateError?.message}`);
      }

      return this.formatSubscriptionResponse({
        ...updatedSub,
        resumes_at: resumeAt || null,
      });
    } catch (error) {
      throw new Error(
        `Failed to pause subscription: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Change subscription plan (upgrade/downgrade)
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @param newProductId - New product UUID
   * @param proration - Proration mode ('immediate' or 'next_renewal')
   * @returns Updated subscription with proration info
   */
  async changeSubscriptionPlan(
    projectId: string,
    subscriptionId: string,
    newProductId: string,
    proration: 'immediate' | 'next_renewal' = 'immediate'
  ): Promise<{
    id: string;
    old_product: { id: string; name: string };
    new_product: { id: string; name: string };
    effective_at: string;
    proration_amount_cents: number;
  }> {
    // Get subscription record
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*, product:products!inner(*)')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    // Get old product info
    const oldProduct = subscription.product as { id: string; name: string; ls_variant_id: string };

    // Get new product info
    const { data: newProduct, error: productError } = await this.db
      .from('products')
      .select('*')
      .eq('id', newProductId)
      .eq('project_id', projectId)
      .eq('is_active', true)
      .single();

    if (productError || !newProduct) {
      throw new Error('New product not found or is inactive');
    }

    if (newProduct.type !== 'subscription') {
      throw new Error('New product must be a subscription type');
    }

    try {
      // Change plan via LS API
      const response = await withRetry(() =>
        this.lsClient['request']<{ data: { attributes: { price: number } } }>(
          `/subscriptions/${subscription.ls_subscription_id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              data: {
                type: 'subscriptions',
                id: subscription.ls_subscription_id,
                attributes: {
                  variant_id: newProduct.ls_variant_id,
                },
              },
            }),
          }
        )
      );

      // Calculate proration (simplified - in production, you'd get this from LS response)
      const oldPrice = oldProduct ? await this.getVariantPrice(oldProduct.ls_variant_id) : 0;
      const newPrice = response.data.attributes.price;
      const prorationAmount = newPrice - oldPrice;

      // Update local record
      const { data: updatedSub, error: updateError } = await this.db
        .from('subscriptions')
        .update({
          product_id: newProductId,
          ls_variant_id: newProduct.ls_variant_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscriptionId)
        .select()
        .single();

      if (updateError || !updatedSub) {
        throw new Error(`Failed to update subscription: ${updateError?.message}`);
      }

      return {
        id: updatedSub.id,
        old_product: {
          id: oldProduct.id,
          name: oldProduct.name,
        },
        new_product: {
          id: newProduct.id,
          name: newProduct.name,
        },
        effective_at: proration === 'immediate' ? new Date().toISOString() : (subscription.current_period_end || new Date().toISOString()),
        proration_amount_cents: prorationAmount,
      };
    } catch (error) {
      throw new Error(
        `Failed to change subscription plan: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Get variant price from Lemon Squeezy
   * @param variantId - LS variant ID
   * @returns Price in cents
   */
  private async getVariantPrice(variantId: string): Promise<number> {
    try {
      const variant = await withRetry(() =>
        this.lsClient['request']<{ data: { attributes: { price: number } } }>(
          `/variants/${variantId}`
        )
      );
      return variant.data.attributes.price;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Format subscription for API response
   * @param subscription - Subscription database record
   * @returns Formatted subscription response
   */
  private formatSubscriptionResponse(
    subscription: Record<string, unknown>
  ): Record<string, unknown> {
    return {
      id: subscription.id,
      customer_id: subscription.customer_id,
      product_id: subscription.product_id,
      ls_subscription_id: subscription.ls_subscription_id,
      product: subscription.product
        ? {
            id: (subscription.product as any).id,
            name: (subscription.product as any).name,
            type: (subscription.product as any).type,
          }
        : undefined,
      status: subscription.status,
      current_period_start: subscription.current_period_start,
      current_period_end: subscription.current_period_end,
      cancel_at_period_end: subscription.cancel_at_period_end,
      paused_at: subscription.paused_at,
      cancelled_at: subscription.cancelled_at,
      trial_ends_at: subscription.trial_ends_at,
      billing_anchor: subscription.billing_anchor,
      card_brand: subscription.card_brand,
      card_last_four: subscription.card_last_four,
      renews_at: subscription.renews_at,
      created_at: subscription.created_at,
      updated_at: subscription.updated_at,
      ...(subscription.ends_at ? { ends_at: subscription.ends_at } : {}),
      ...(subscription.resumes_at ? { resumes_at: subscription.resumes_at } : {}),
    };
  }

  // ========================================================================
  // Invoice Management Methods (Phase 3 - PRD-001)
  // ========================================================================

  /**
   * List invoices for a subscription
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @param page - Page number (default 1)
   * @param perPage - Items per page (default 10)
   * @returns List of invoices with pagination
   */
  async listSubscriptionInvoices(
    projectId: string,
    subscriptionId: string,
    page: number = 1,
    perPage: number = 10
  ): Promise<{
    invoices: Array<{
      id: string;
      billing_reason: string;
      status: string;
      status_formatted: string;
      currency: string;
      subtotal_cents: number;
      discount_cents: number;
      tax_cents: number;
      total_cents: number;
      refunded: boolean;
      refunded_at: string | null;
      invoice_url: string;
      created_at: string;
    }>;
    pagination: {
      total: number;
      page: number;
      per_page: number;
      total_pages: number;
    };
  }> {
    // Get subscription to verify ownership and get LS subscription ID
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    try {
      // Fetch invoices from Lemon Squeezy API
      const response = await withRetry(() =>
        this.lsClient.getSubscriptionInvoices(subscription.ls_subscription_id, {
          page,
          per_page: perPage,
        })
      );

      // Format invoices for response
      const invoices = response.data.map((invoice) => ({
        id: invoice.id,
        billing_reason: invoice.attributes.billing_reason,
        status: invoice.attributes.status,
        status_formatted: invoice.attributes.status_formatted,
        currency: invoice.attributes.currency,
        subtotal_cents: invoice.attributes.subtotal,
        discount_cents: invoice.attributes.discount_total,
        tax_cents: invoice.attributes.tax,
        total_cents: invoice.attributes.total,
        refunded: invoice.attributes.refunded,
        refunded_at: invoice.attributes.refunded_at,
        invoice_url: invoice.attributes.urls.invoice_url,
        created_at: invoice.attributes.created_at,
      }));

      return {
        invoices,
        pagination: {
          total: response.meta.page.total,
          page: response.meta.page.currentPage,
          per_page: response.meta.page.perPage,
          total_pages: response.meta.page.lastPage,
        },
      };
    } catch (error) {
      throw new Error(
        `Failed to list invoices: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Generate a new invoice for a subscription
   * @param projectId - Project UUID
   * @param subscriptionId - Internal subscription UUID
   * @returns Generated invoice data
   */
  async generateSubscriptionInvoice(
    projectId: string,
    subscriptionId: string
  ): Promise<{
    id: string;
    billing_reason: string;
    status: string;
    status_formatted: string;
    currency: string;
    subtotal_cents: number;
    discount_cents: number;
    tax_cents: number;
    total_cents: number;
    invoice_url: string;
    created_at: string;
  }> {
    // Get subscription to verify ownership and get LS subscription ID
    const { data: subscription, error: subError } = await this.db
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('project_id', projectId)
      .single();

    if (subError || !subscription) {
      throw new Error('Subscription not found');
    }

    // Check if subscription is active
    if (subscription.status !== 'active' && subscription.status !== 'past_due') {
      throw new Error('Can only generate invoices for active or past_due subscriptions');
    }

    try {
      // Generate invoice via Lemon Squeezy API
      const response = await withRetry(() =>
        this.lsClient.generateSubscriptionInvoice(subscription.ls_subscription_id)
      );

      const invoice = response.data;

      return {
        id: invoice.id,
        billing_reason: invoice.attributes.billing_reason,
        status: invoice.attributes.status,
        status_formatted: invoice.attributes.status_formatted,
        currency: invoice.attributes.currency,
        subtotal_cents: invoice.attributes.subtotal,
        discount_cents: invoice.attributes.discount_total,
        tax_cents: invoice.attributes.tax,
        total_cents: invoice.attributes.total,
        invoice_url: invoice.attributes.urls.invoice_url,
        created_at: invoice.attributes.created_at,
      };
    } catch (error) {
      throw new Error(
        `Failed to generate invoice: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }
}
