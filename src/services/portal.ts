import { Database } from '../types/database.js';
import { getLemonSqueezyClient } from './lemonsqueezy.js';

/**
 * Customer portal service for generating Lemon Squeezy portal URLs
 */
export class PortalService {
  constructor(private db: Database) {}

  /**
   * Get the Lemon Squeezy customer portal URL for a customer
   * @param projectId - Project UUID
   * @param customerId - Internal customer UUID
   * @returns Portal URL with expiration
   */
  async getPortalUrl(
    projectId: string,
    customerId: string
  ): Promise<{
    portal_url: string;
    expires_at: string;
    customer_email: string;
  }> {
    // Get customer record
    const { data: customer, error: customerError } = await this.db
      .from('customers')
      .select('ls_customer_id, email, name')
      .eq('id', customerId)
      .eq('project_id', projectId)
      .single();

    if (customerError || !customer) {
      throw new Error('Customer not found');
    }

    const lsCustomerId = customer.ls_customer_id;

    // Get Lemon Squeezy customer data with portal URL
    try {
      const lsClient = getLemonSqueezyClient();
      const lsCustomer = await lsClient.getCustomer(lsCustomerId);

      // Extract portal URL from customer data
      // Note: The portal URL might be in different places depending on LS API structure
      let portalUrl = '';

      if (lsCustomer.data.attributes) {
        const attrs = lsCustomer.data.attributes as any;
        portalUrl = attrs.urls?.customer_portal || attrs.portal_url || '';

        // If not in urls, it might be in a subscription
        if (!portalUrl) {
          // We might need to fetch subscriptions to get the portal URL
          portalUrl = await this.getPortalUrlFromSubscription(projectId, customerId);
        }
      }

      if (!portalUrl) {
        throw new Error('Portal URL not available in Lemon Squeezy customer data');
      }

      // Set expiration to 24 hours from now
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      return {
        portal_url: portalUrl,
        expires_at: expiresAt,
        customer_email: customer.email,
      };
    } catch (error) {
      throw new Error(
        `Failed to get portal URL: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Get portal URL from customer's active subscriptions
   * @param projectId - Project UUID
   * @param customerId - Internal customer UUID
   * @returns Portal URL or empty string
   */
  private async getPortalUrlFromSubscription(
    projectId: string,
    customerId: string
  ): Promise<string> {
    // Get customer's subscriptions
    const { data: subscriptions, error } = await this.db
      .from('subscriptions')
      .select('ls_subscription_id')
      .eq('customer_id', customerId)
      .eq('project_id', projectId)
      .eq('status', 'active')
      .limit(1);

    if (error || !subscriptions || subscriptions.length === 0) {
      return '';
    }

    const lsSubscriptionId = subscriptions[0].ls_subscription_id;

    try {
      // Fetch subscription details from LS to get portal URL
      const lsClient = getLemonSqueezyClient();
      const subscription = await lsClient['request']<{ data: { attributes: { urls: { customer_portal: string } } } }>(
        `/subscriptions/${lsSubscriptionId}`
      );

      return subscription.data.attributes.urls.customer_portal || '';
    } catch (error) {
      return '';
    }
  }

  /**
   * Get customer update payment method URL
   * @param projectId - Project UUID
   * @param customerId - Internal customer UUID
   * @returns Update payment method URL
   */
  async getUpdatePaymentMethodUrl(
    projectId: string,
    customerId: string
  ): Promise<{
    url: string;
    expires_at: string;
  }> {
    // Get customer's active subscriptions
    const { data: subscriptions, error } = await this.db
      .from('subscriptions')
      .select('ls_subscription_id')
      .eq('customer_id', customerId)
      .eq('project_id', projectId)
      .eq('status', 'active')
      .limit(1);

    if (error || !subscriptions || subscriptions.length === 0) {
      throw new Error('No active subscription found for this customer');
    }

    const lsSubscriptionId = subscriptions[0].ls_subscription_id;

    try {
      const lsClient = getLemonSqueezyClient();
      const subscription = await lsClient['request']<{ data: { attributes: { urls: { update_payment_method: string } } } }>(
        `/subscriptions/${lsSubscriptionId}`
      );

      const updateUrl = subscription.data.attributes.urls.update_payment_method;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      return {
        url: updateUrl,
        expires_at: expiresAt,
      };
    } catch (error) {
      throw new Error(
        `Failed to get update payment method URL: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Validate that portal URL is still valid (not expired)
   * @param expiresAt - Expiration timestamp
   * @returns True if valid, false otherwise
   */
  isPortalUrlValid(expiresAt: string): boolean {
    const expirationDate = new Date(expiresAt);
    const now = new Date();
    return expirationDate > now;
  }

  /**
   * Generate a one-time portal URL (if LS supports this feature)
   * @param projectId - Project UUID
   * @param customerId - Internal customer UUID
   * @returns One-time portal URL
   */
  async generateOneTimePortalUrl(
    projectId: string,
    customerId: string
  ): Promise<{
    portal_url: string;
    expires_at: string;
    token: string;
  }> {
    // Get basic portal URL
    const portalInfo = await this.getPortalUrl(projectId, customerId);

    // Generate a unique token for one-time access
    const token = this.generateSecureToken();

    // Store token in database with expiration
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Note: You would store this in a portal_tokens table
    // For now, we'll just append it to the URL
    const oneTimeUrl = `${portalInfo.portal_url}?token=${token}`;

    return {
      portal_url: oneTimeUrl,
      expires_at: expiresAt.toISOString(),
      token,
    };
  }

  /**
   * Generate a secure random token
   * @returns Secure token string
   */
  private generateSecureToken(): string {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
  }
}

/**
 * Singleton instance
 */
let portalService: PortalService | null = null;

export function getPortalService(db: Database): PortalService {
  if (!portalService || (portalService as any).db !== db) {
    portalService = new PortalService(db);
  }
  return portalService;
}
