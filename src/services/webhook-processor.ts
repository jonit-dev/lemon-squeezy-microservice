import { Database } from '../types/database';
import {
  LSWebhookPayload,
  LSOrderAttributes,
  LSSubscriptionAttributes,
} from '../types/lemonsqueezy';
import { CustomerService } from './customers';
import { SubscriptionService } from './subscriptions';
import { CreditService } from './credits.js';
import { handleWebhookEmailNotification } from './email-notifications.js';
import { logger } from '../utils/logger.js';

/**
 * Webhook processor for handling Lemon Squeezy events
 */
export class WebhookProcessor {
  private customerService: CustomerService;
  private subscriptionService: SubscriptionService;
  private creditService: CreditService;

  constructor(private db: Database) {
    this.customerService = new CustomerService(db);
    this.subscriptionService = new SubscriptionService(db);
    this.creditService = new CreditService(db);
  }

  /**
   * Process order.completed event
   * Handles both regular orders and credit pack purchases
   */
  async processOrderCompleted(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; transactionId?: string; creditsGranted?: number; error?: string }> {
    try {
      const data = payload.data.attributes as LSOrderAttributes;
      const meta = payload.meta;
      const projectId = this.extractProjectId(meta.custom_data);

      // Extract customer data
      const customerData = await this.customerService.findOrCreateByEmail(
        projectId,
        data.user_email,
        data.user_name,
        String(data.user_id),
        this.extractExternalId(meta.custom_data),
        meta.custom_data
      );

      // Create/update transaction record
      const { data: transaction, error } = await this.db
        .from('transactions')
        .upsert(
          {
            project_id: projectId,
            customer_id: customerData.id,
            ls_order_id: data.identifier,
            status: 'paid',
            amount_cents: Math.round(data.total * 100),
            refunded_amount_cents: 0,
            currency: data.currency,
            receipt_url: null, // LS doesn't provide this in webhook
            ls_payload: payload,
            metadata: meta.custom_data || {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: 'ls_order_id',
          }
        )
        .select()
        .single();

      if (error) {
        throw error;
      }

      let creditsGranted: number | undefined;

      // Check if this is a credit pack purchase
      // Credits can be specified in custom_data or via product lookup
      const creditsFromMeta = meta.custom_data?.credits_amount as number | undefined;
      const productId = (data as any).first_order_item?.product_id || meta.custom_data?.product_id;

      if (creditsFromMeta && creditsFromMeta > 0) {
        // Credits explicitly specified in custom_data
        try {
          const result = await this.creditService.grantCredits({
            projectId,
            customerId: customerData.id,
            amount: creditsFromMeta,
            poolType: 'purchased',
            source: 'credit_pack',
            sourceId: data.identifier,
            sourceName: 'Credit Pack Purchase',
            idempotencyKey: `order:${data.identifier}`,
            description: `Credit pack purchase - Order ${data.identifier}`,
          });
          creditsGranted = result.granted;
          logger.info({ projectId, customerId: customerData.id, credits: creditsGranted }, 'Purchased credits granted from order');
        } catch (creditError) {
          // Log but don't fail the order processing
          logger.error({ error: creditError, orderId: data.identifier }, 'Failed to grant credits for order');
        }
      } else if (productId) {
        // Look up product to check if it's a credit pack
        const { data: product } = await this.db
          .from('products')
          .select('is_credits_pack, credits_amount')
          .eq('ls_product_id', String(productId))
          .eq('project_id', projectId)
          .single();

        if (product?.is_credits_pack && product.credits_amount && product.credits_amount > 0) {
          try {
            const result = await this.creditService.grantCredits({
              projectId,
              customerId: customerData.id,
              amount: product.credits_amount,
              poolType: 'purchased',
              source: 'credit_pack',
              sourceId: data.identifier,
              sourceName: 'Credit Pack Purchase',
              idempotencyKey: `order:${data.identifier}`,
              description: `Credit pack purchase - Order ${data.identifier}`,
            });
            creditsGranted = result.granted;
            logger.info({ projectId, customerId: customerData.id, credits: creditsGranted }, 'Purchased credits granted from credit pack product');
          } catch (creditError) {
            logger.error({ error: creditError, orderId: data.identifier }, 'Failed to grant credits for credit pack');
          }
        }
      }

      // Trigger payment success email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send payment success email:', emailError);
      });

      return {
        success: true,
        transactionId: transaction.id as string,
        creditsGranted,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process order.refunded event
   */
  async processOrderRefunded(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSOrderAttributes;
      const projectId = this.extractProjectId(payload.meta.custom_data);

      // Update transaction status
      const { error } = await this.db
        .from('transactions')
        .update({
          status: 'refunded',
          refunded_amount_cents: Math.round(_data.total * 100),
          refunded_at: _data.refunded_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('ls_order_id', _data.identifier);

      if (error) {
        throw error;
      }

      // Trigger refund email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send refund email:', emailError);
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.created event
   * Also grants subscription credits if configured for the plan
   */
  async processSubscriptionCreated(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; subscriptionId?: string; creditsGranted?: number; error?: string }> {
    try {
      const data = payload.data.attributes as LSSubscriptionAttributes;
      const meta = payload.meta;
      const projectId = this.extractProjectId(meta.custom_data);

      // Extract customer data
      const customerData = await this.customerService.findOrCreateByEmail(
        projectId,
        data.user_email,
        data.user_name,
        String(data.customer_id),
        this.extractExternalId(meta.custom_data),
        meta.custom_data
      );

      // Parse subscription data
      const subscriptionData =
        this.subscriptionService.parseSubscriptionData(data);

      // Create subscription (use payload.data.id for the LS subscription ID)
      const subscription = await this.subscriptionService.createSubscription(
        projectId,
        customerData.id,
        String(payload.data.id),
        subscriptionData
      );

      let creditsGranted: number | undefined;

      // Grant subscription credits if configured
      // Check custom_data first, then look up product/variant
      const creditsFromMeta = meta.custom_data?.credits_amount as number | undefined;
      const variantId = data.variant_id;
      const productId = data.product_id;

      if (creditsFromMeta && creditsFromMeta > 0) {
        // Credits explicitly specified in custom_data
        try {
          const result = await this.creditService.grantCredits({
            projectId,
            customerId: customerData.id,
            amount: creditsFromMeta,
            poolType: 'subscription',
            source: 'subscription_created',
            sourceId: String(payload.data.id),
            sourceName: data.product_name || 'Subscription',
            expiresAt: subscriptionData.currentPeriodEnd,
            idempotencyKey: `sub:${payload.data.id}:created`,
            description: `Subscription credits - ${data.product_name || 'Subscription'}`,
          });
          creditsGranted = result.granted;
          logger.info({ projectId, customerId: customerData.id, credits: creditsGranted }, 'Subscription credits granted on creation');
        } catch (creditError) {
          logger.error({ error: creditError, subscriptionId: payload.data.id }, 'Failed to grant subscription credits');
        }
      } else if (variantId || productId) {
        // Look up product to get credits configuration
        const { data: product } = await this.db
          .from('products')
          .select('credits_amount')
          .eq('project_id', projectId)
          .or(`ls_variant_id.eq.${variantId},ls_product_id.eq.${productId}`)
          .single();

        if (product?.credits_amount && product.credits_amount > 0) {
          try {
            const result = await this.creditService.grantCredits({
              projectId,
              customerId: customerData.id,
              amount: product.credits_amount,
              poolType: 'subscription',
              source: 'subscription_created',
              sourceId: String(payload.data.id),
              sourceName: data.product_name || 'Subscription',
              expiresAt: subscriptionData.currentPeriodEnd,
              idempotencyKey: `sub:${payload.data.id}:created`,
              description: `Subscription credits - ${data.product_name || 'Subscription'}`,
            });
            creditsGranted = result.granted;
            logger.info({ projectId, customerId: customerData.id, credits: creditsGranted }, 'Subscription credits granted from product config');
          } catch (creditError) {
            logger.error({ error: creditError, subscriptionId: payload.data.id }, 'Failed to grant subscription credits');
          }
        }
      }

      // Trigger subscription created email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send subscription created email:', emailError);
      });

      return {
        success: true,
        subscriptionId: subscription.id as string,
        creditsGranted,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.updated event
   */
  async processSubscriptionUpdated(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSSubscriptionAttributes;

      // Parse subscription data
      const subscriptionData =
        this.subscriptionService.parseSubscriptionData(_data);

      // Update subscription
      await this.subscriptionService.updateSubscription(
        this.extractProjectId(payload.meta.custom_data),
        String(payload.data.id),
        subscriptionData
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.cancelled event
   */
  async processSubscriptionCancelled(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const data = payload.data.attributes as LSSubscriptionAttributes;
      const projectId = this.extractProjectId(payload.meta.custom_data);

      await this.subscriptionService.cancelSubscription(
        projectId,
        String(payload.data.id)
      );

      // Trigger subscription cancelled email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send subscription cancelled email:', emailError);
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.expired event
   */
  async processSubscriptionExpired(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSSubscriptionAttributes;

      await this.subscriptionService.updateSubscription(
        this.extractProjectId(payload.meta.custom_data),
        String(payload.data.id),
        {
          status: 'expired',
        }
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.paused event
   */
  async processSubscriptionPaused(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const data = payload.data.attributes as LSSubscriptionAttributes;

      await this.subscriptionService.updateSubscription(
        this.extractProjectId(payload.meta.custom_data),
        String(payload.data.id),
        {
          status: 'paused',
          pausedAt: data.pause?.resumes_at
            ? new Date(data.pause.resumes_at)
            : new Date(),
        }
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.resumed event
   */
  async processSubscriptionResumed(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSSubscriptionAttributes;

      await this.subscriptionService.updateSubscription(
        this.extractProjectId(payload.meta.custom_data),
        String(payload.data.id),
        {
          status: 'active',
          pausedAt: undefined,
        }
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.payment_failed event
   */
  async processSubscriptionPaymentFailed(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSSubscriptionAttributes;
      const projectId = this.extractProjectId(payload.meta.custom_data);

      await this.subscriptionService.updateSubscription(
        projectId,
        String(payload.data.id),
        {
          status: 'past_due',
        }
      );

      // Trigger payment failed email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send payment failed email:', emailError);
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.payment_recovered event
   */
  async processSubscriptionPaymentRecovered(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const _data = payload.data.attributes as LSSubscriptionAttributes;

      await this.subscriptionService.updateSubscription(
        this.extractProjectId(payload.meta.custom_data),
        String(payload.data.id),
        {
          status: 'active',
        }
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.unpaused event
   * Triggered when a paused subscription is unpaused and payment collection resumes
   */
  async processSubscriptionUnpaused(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const projectId = this.extractProjectId(payload.meta.custom_data);

      await this.subscriptionService.updateSubscription(
        projectId,
        String(payload.data.id),
        {
          status: 'active',
          pausedAt: undefined,
        }
      );

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.payment_success event
   * Triggered when a subscription payment is successful (distinct from renewed)
   */
  async processSubscriptionPaymentSuccess(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const data = payload.data.attributes as LSSubscriptionAttributes;
      const projectId = this.extractProjectId(payload.meta.custom_data);

      // Parse subscription data to get updated status and period info
      const subscriptionData = this.subscriptionService.parseSubscriptionData(data);

      // Update subscription with latest data
      await this.subscriptionService.updateSubscription(
        projectId,
        String(payload.data.id),
        {
          status: subscriptionData.status,
          currentPeriodStart: subscriptionData.currentPeriodStart,
          currentPeriodEnd: subscriptionData.currentPeriodEnd,
          renewsAt: subscriptionData.renewsAt,
        }
      );

      // Trigger payment success email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send subscription payment success email:', emailError);
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.payment_refunded event
   * Triggered when a subscription payment is refunded
   */
  async processSubscriptionPaymentRefunded(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const projectId = this.extractProjectId(payload.meta.custom_data);

      // Note: Refund of a subscription payment may or may not affect the subscription status
      // The subscription might remain active if it's a partial refund or a goodwill refund
      // We log the event but don't automatically cancel the subscription

      // Trigger refund email notification (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send subscription payment refunded email:', emailError);
      });

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Process subscription.renewed event
   * Triggered when a subscription renews successfully
   * Also grants new subscription credits for the new billing period
   */
  async processSubscriptionRenewed(
    payload: LSWebhookPayload
  ): Promise<{ success: boolean; subscriptionId?: string; creditsGranted?: number; error?: string }> {
    try {
      const data = payload.data.attributes as LSSubscriptionAttributes;
      const meta = payload.meta;
      const projectId = this.extractProjectId(meta.custom_data);

      // Update subscription with renewed status and period dates
      const subscriptionData = this.subscriptionService.parseSubscriptionData(data);

      await this.subscriptionService.updateSubscription(
        projectId,
        String(payload.data.id),
        {
          status: subscriptionData.status,
          currentPeriodStart: subscriptionData.currentPeriodStart,
          currentPeriodEnd: subscriptionData.currentPeriodEnd,
        }
      );

      let creditsGranted: number | undefined;

      // Get customer from subscription
      const { data: subscription } = await this.db
        .from('subscriptions')
        .select('customer_id')
        .eq('ls_subscription_id', String(payload.data.id))
        .eq('project_id', projectId)
        .single();

      if (subscription) {
        // Grant new subscription credits for the renewal period
        const creditsFromMeta = meta.custom_data?.credits_amount as number | undefined;
        const variantId = data.variant_id;
        const productId = data.product_id;
        // Use period start date for idempotency to allow one grant per billing period
        const periodKey = subscriptionData.currentPeriodStart?.toISOString().split('T')[0] || Date.now();

        if (creditsFromMeta && creditsFromMeta > 0) {
          try {
            const result = await this.creditService.grantCredits({
              projectId,
              customerId: subscription.customer_id,
              amount: creditsFromMeta,
              poolType: 'subscription',
              source: 'subscription_renewal',
              sourceId: String(payload.data.id),
              sourceName: data.product_name || 'Subscription Renewal',
              expiresAt: subscriptionData.currentPeriodEnd,
              idempotencyKey: `sub:${payload.data.id}:renewed:${periodKey}`,
              description: `Subscription renewal credits - ${data.product_name || 'Subscription'}`,
            });
            creditsGranted = result.granted;
            logger.info({ projectId, customerId: subscription.customer_id, credits: creditsGranted }, 'Subscription credits granted on renewal');
          } catch (creditError) {
            logger.error({ error: creditError, subscriptionId: payload.data.id }, 'Failed to grant renewal credits');
          }
        } else if (variantId || productId) {
          // Look up product to get credits configuration
          const { data: product } = await this.db
            .from('products')
            .select('credits_amount')
            .eq('project_id', projectId)
            .or(`ls_variant_id.eq.${variantId},ls_product_id.eq.${productId}`)
            .single();

          if (product?.credits_amount && product.credits_amount > 0) {
            try {
              const result = await this.creditService.grantCredits({
                projectId,
                customerId: subscription.customer_id,
                amount: product.credits_amount,
                poolType: 'subscription',
                source: 'subscription_renewal',
                sourceId: String(payload.data.id),
                sourceName: data.product_name || 'Subscription Renewal',
                expiresAt: subscriptionData.currentPeriodEnd,
                idempotencyKey: `sub:${payload.data.id}:renewed:${periodKey}`,
                description: `Subscription renewal credits - ${data.product_name || 'Subscription'}`,
              });
              creditsGranted = result.granted;
              logger.info({ projectId, customerId: subscription.customer_id, credits: creditsGranted }, 'Subscription credits granted on renewal from product config');
            } catch (creditError) {
              logger.error({ error: creditError, subscriptionId: payload.data.id }, 'Failed to grant renewal credits');
            }
          }
        }
      }

      // Trigger subscription renewed email (non-blocking)
      handleWebhookEmailNotification(payload as any, projectId).catch((emailError) => {
        console.error('Failed to send subscription renewed email:', emailError);
      });

      return {
        success: true,
        subscriptionId: String(payload.data.id),
        creditsGranted,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Extract project ID from custom data
   * In production, this would be derived from the API key or product lookup
   */
  private extractProjectId(
    customData: Record<string, unknown> | undefined
  ): string {
    // For now, return a default project ID
    // In production, this should be validated against the API key
    const projectId = (customData?.project_id as string);
    if (projectId) {
      return projectId;
    }

    // Fallback: try to find a project from the database
    // For testing purposes, use the first active project found
    const { data: project } = this.db
      .from('projects')
      .select('id')
      .limit(1)
      .single();

    return (project as any)?.id || 'default-project';
  }

  /**
   * Extract external customer ID from custom data
   */
  private extractExternalId(
    customData: Record<string, unknown> | undefined
  ): string | undefined {
    return customData?.customer_id as string | undefined;
  }

  /**
   * Main entry point for processing webhook events
   */
  async processEvent(
    payload: LSWebhookPayload,
    eventType: string
  ): Promise<{ success: boolean; data?: unknown; error?: string }> {
    try {
      let result;

      switch (eventType) {
        case 'order.completed':
          result = await this.processOrderCompleted(payload);
          break;
        case 'order.refunded':
          result = await this.processOrderRefunded(payload);
          break;
        case 'subscription.created':
          result = await this.processSubscriptionCreated(payload);
          break;
        case 'subscription.updated':
          result = await this.processSubscriptionUpdated(payload);
          break;
        case 'subscription.cancelled':
          result = await this.processSubscriptionCancelled(payload);
          break;
        case 'subscription.expired':
          result = await this.processSubscriptionExpired(payload);
          break;
        case 'subscription.paused':
          result = await this.processSubscriptionPaused(payload);
          break;
        case 'subscription.resumed':
          result = await this.processSubscriptionResumed(payload);
          break;
        case 'subscription.unpaused':
          result = await this.processSubscriptionUnpaused(payload);
          break;
        case 'subscription.payment_failed':
          result = await this.processSubscriptionPaymentFailed(payload);
          break;
        case 'subscription.payment_recovered':
          result = await this.processSubscriptionPaymentRecovered(payload);
          break;
        case 'subscription.payment_success':
          result = await this.processSubscriptionPaymentSuccess(payload);
          break;
        case 'subscription.payment_refunded':
          result = await this.processSubscriptionPaymentRefunded(payload);
          break;
        case 'subscription.renewed':
          result = await this.processSubscriptionRenewed(payload);
          break;
        default:
          return {
            success: false,
            error: `Unhandled event type: ${eventType}`,
          };
      }

      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
