import { Database } from '../types/database';
import { WebhookCustomerData } from '../types/lemonsqueezy';

/**
 * Customer service for managing customer records
 */
export class CustomerService {
  constructor(private db: Database) {}

  /**
   * Find or create a customer by email address
   * @param projectId - Project UUID
   * @param email - Customer email
   * @param name - Customer name (optional)
   * @param lsCustomerId - Lemon Squeezy customer ID
   * @param externalId - External system user ID (optional)
   * @param metadata - Additional metadata (optional)
   * @returns Customer record
   */
  async findOrCreateByEmail(
    projectId: string,
    email: string,
    name: string | null,
    lsCustomerId: string,
    externalId?: string,
    metadata?: Record<string, unknown>
  ): Promise<WebhookCustomerData> {
    // First, try to find by email within the project
    const { data: existingCustomer } = await this.db
      .from('customers')
      .select('*')
      .eq('project_id', projectId)
      .eq('email', email)
      .single();

    if (existingCustomer) {
      // Update LS customer ID if changed
      if (existingCustomer.ls_customer_id !== lsCustomerId) {
        const { data: updatedCustomer } = await this.db
          .from('customers')
          .update({
            ls_customer_id: lsCustomerId,
            name: name || existingCustomer.name,
            external_id: externalId || existingCustomer.external_id,
            metadata: metadata || existingCustomer.metadata,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingCustomer.id)
          .select()
          .single();

        return this.toWebhookCustomerData(updatedCustomer);
      }

      return this.toWebhookCustomerData(existingCustomer);
    }

    // Create new customer
    const { data: newCustomer, error } = await this.db
      .from('customers')
      .insert({
        project_id: projectId,
        email,
        name: name || null,
        ls_customer_id: lsCustomerId,
        external_id: externalId || null,
        metadata: metadata || {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to create customer: ${error.message}`);
    }

    return this.toWebhookCustomerData(newCustomer);
  }

  /**
   * Link a customer to an external user ID
   * @param customerId - Customer UUID
   * @param externalId - External system user ID
   * @returns Updated customer record
   */
  async linkExternalId(
    customerId: string,
    externalId: string
  ): Promise<WebhookCustomerData> {
    const { data, error } = await this.db
      .from('customers')
      .update({
        external_id: externalId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', customerId)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to link external ID: ${error.message}`);
    }

    return this.toWebhookCustomerData(data);
  }

  /**
   * Get customer by external user ID
   * @param projectId - Project UUID
   * @param externalId - External system user ID
   * @returns Customer record or null
   */
  async getCustomerByExternalId(
    projectId: string,
    externalId: string
  ): Promise<WebhookCustomerData | null> {
    const { data, error } = await this.db
      .from('customers')
      .select('*')
      .eq('project_id', projectId)
      .eq('external_id', externalId)
      .single();

    if (error || !data) {
      return null;
    }

    return this.toWebhookCustomerData(data);
  }

  /**
   * Get customer by Lemon Squeezy customer ID
   * @param projectId - Project UUID
   * @param lsCustomerId - Lemon Squeezy customer ID
   * @returns Customer record or null
   */
  async getCustomerByLsId(
    projectId: string,
    lsCustomerId: string
  ): Promise<WebhookCustomerData | null> {
    const { data, error } = await this.db
      .from('customers')
      .select('*')
      .eq('project_id', projectId)
      .eq('ls_customer_id', lsCustomerId)
      .single();

    if (error || !data) {
      return null;
    }

    return this.toWebhookCustomerData(data);
  }

  /**
   * Get customer by internal UUID
   * @param customerId - Customer UUID
   * @returns Customer record or null
   */
  async getCustomerById(customerId: string): Promise<WebhookCustomerData | null> {
    const { data, error } = await this.db
      .from('customers')
      .select('*')
      .eq('id', customerId)
      .single();

    if (error || !data) {
      return null;
    }

    return this.toWebhookCustomerData(data);
  }

  /**
   * Update customer metadata
   * @param customerId - Customer UUID
   * @param metadata - New metadata (will be merged)
   * @returns Updated customer record
   */
  async updateMetadata(
    customerId: string,
    metadata: Record<string, unknown>
  ): Promise<WebhookCustomerData> {
    // Get existing customer to merge metadata
    const existing = await this.getCustomerById(customerId);
    if (!existing) {
      throw new Error('Customer not found');
    }

    const mergedMetadata = {
      ...(existing.metadata || {}),
      ...metadata,
    };

    const { data, error } = await this.db
      .from('customers')
      .update({
        metadata: mergedMetadata,
        updated_at: new Date().toISOString(),
      })
      .eq('id', customerId)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to update customer metadata: ${error.message}`);
    }

    return this.toWebhookCustomerData(data);
  }

  /**
   * Convert database record to webhook customer data
   */
  private toWebhookCustomerData(
    customer: Record<string, unknown>
  ): WebhookCustomerData {
    return {
      id: customer.id as string,
      lsCustomerId: customer.ls_customer_id as string,
      email: customer.email as string,
      name: (customer.name as string) || '',
      externalId: (customer.external_id as string) || undefined,
      metadata: (customer.metadata as Record<string, unknown>) || undefined,
    };
  }
}
