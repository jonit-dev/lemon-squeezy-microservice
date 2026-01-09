import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getSupabaseClient } from '../db/client.js';
import { CustomerService } from '../services/customers.js';
import { getPortalService } from '../services/portal.js';
import { logger } from '../utils/logger.js';

/**
 * Customer routes
 * - GET /v1/customers/:external_id - Get or create customer
 * - GET /v1/customers/:external_id/portal - Get customer portal URL
 */

/**
 * Register customer routes
 */
export async function customerRoutes(fastify: FastifyInstance) {
  /**
   * GET /v1/customers/:external_id
   * Get or create customer by external ID
   */
  fastify.get(
    '/v1/customers/:external_id',
    async (
      request: FastifyRequest<{
        Params: { external_id: string };
        Querystring: {
          create_if_not_found?: string;
          email?: string;
          name?: string;
        };
      }>,
      reply: FastifyReply
    ) => {
      try {
        // Get authenticated project from request
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const projectId = project.id;
        const externalId = request.params.external_id;
        const createIfNotFound = request.query.create_if_not_found === 'true';

        // Get customer
        const db = getSupabaseClient();
        const customerService = new CustomerService(db);

        let customer = await customerService.getCustomerByExternalId(projectId, externalId);

        // If not found and create_if_not_found is true, create new customer
        if (!customer && createIfNotFound) {
          // Validate required fields for creation
          if (!request.query.email) {
            return reply.status(400).send({
              error: 'validation_error',
              message: 'Email is required when creating a new customer',
            });
          }

          // Note: This creates a customer record without LS integration
          // In production, you'd want to create them in LS first
          try {
            const { data: newCustomer, error } = await db
              .from('customers')
              .insert({
                project_id: projectId,
                email: request.query.email,
                name: request.query.name || null,
                external_id: externalId,
                ls_customer_id: '', // Will be set when first purchase is made
                metadata: {},
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .select()
              .single();

            if (error) {
              throw new Error(`Failed to create customer: ${error.message}`);
            }

            customer = {
              id: newCustomer.id as string,
              lsCustomerId: newCustomer.ls_customer_id,
              email: newCustomer.email,
              name: newCustomer.name || '',
              externalId: newCustomer.external_id || undefined,
              metadata: (newCustomer.metadata as Record<string, unknown>) || undefined,
            };

            logger.info(
              { projectId, externalId, email: request.query.email },
              'Customer created successfully'
            );
          } catch (error) {
            logger.error({ error, externalId }, 'Failed to create customer');
            return reply.status(500).send({
              error: 'internal_error',
              message: 'Failed to create customer',
            });
          }
        }

        if (!customer) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found. Use ?create_if_not_found=true to create.',
          });
        }

        // Get customer's subscriptions and transactions
        const { data: subscriptions } = await db
          .from('subscriptions')
          .select('*, product:products!inner(name, type)')
          .eq('customer_id', await getCustomerIdByExternalId(db, projectId, externalId))
          .order('created_at', { ascending: false });

        const { data: transactions } = await db
          .from('transactions')
          .select('*, product:products!inner(name, type, credits_amount)')
          .eq('customer_id', await getCustomerIdByExternalId(db, projectId, externalId))
          .order('created_at', { ascending: false });

        // Format response
        const response = {
          id: await getCustomerIdByExternalId(db, projectId, externalId),
          external_id: externalId,
          email: customer.email,
          name: customer.name || null,
          ls_customer_id: customer.lsCustomerId,
          created_at: new Date().toISOString(), // In production, fetch from actual record
          updated_at: new Date().toISOString(),
          subscriptions: (subscriptions || []).map((sub: any) => ({
            id: sub.id,
            customer_id: sub.customer_id,
            ls_subscription_id: sub.ls_subscription_id,
            product: sub.product ? {
              id: sub.product.id,
              name: sub.product.name,
              type: sub.product.type,
            } : undefined,
            status: sub.status,
            current_period_start: sub.current_period_start,
            current_period_end: sub.current_period_end,
            cancel_at_period_end: sub.cancel_at_period_end,
            paused_at: sub.paused_at,
            cancelled_at: sub.cancelled_at,
            created_at: sub.created_at,
            updated_at: sub.updated_at,
          })),
          transactions: (transactions || []).map((tx: any) => ({
            id: tx.id,
            customer_id: tx.customer_id,
            product: tx.product ? {
              id: tx.product.id,
              name: tx.product.name,
              type: tx.product.type,
              credits_amount: tx.product.credits_amount,
            } : undefined,
            amount_cents: tx.amount_cents,
            refunded_amount_cents: tx.refunded_amount_cents || 0,
            currency: tx.currency,
            status: tx.status,
            receipt_url: tx.receipt_url,
            metadata: tx.metadata,
            created_at: tx.created_at,
            refunded_at: tx.refunded_at,
          })),
        };

        logger.info({ projectId, externalId }, 'Customer retrieved successfully');

        return reply.status(200).send(response);
      } catch (error) {
        logger.error({ error, externalId: request.params.external_id }, 'Error getting customer');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * GET /v1/customers/:external_id/portal
   * Get customer portal URL
   */
  fastify.get(
    '/v1/customers/:external_id/portal',
    async (
      request: FastifyRequest<{
        Params: { external_id: string };
      }>,
      reply: FastifyReply
    ) => {
      try {
        // Get authenticated project from request
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const projectId = project.id;
        const externalId = request.params.external_id;

        // Get customer
        const db = getSupabaseClient();
        const customerService = new CustomerService(db);

        const customer = await customerService.getCustomerByExternalId(projectId, externalId);

        if (!customer) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        // Get customer's internal ID
        const customerId = await getCustomerIdByExternalId(db, projectId, externalId);

        // Get portal URL
        const portalService = getPortalService(db);
        const portalInfo = await portalService.getPortalUrl(projectId, customerId);

        logger.info({ projectId, externalId }, 'Customer portal URL retrieved successfully');

        return reply.status(200).send({
          portal_url: portalInfo.portal_url,
          expires_at: portalInfo.expires_at,
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        if (errorMessage.includes('No active subscription')) {
          return reply.status(400).send({
            error: 'no_active_subscription',
            message: 'Customer must have an active subscription to access the portal',
          });
        }

        logger.error({ error, externalId: request.params.external_id }, 'Error getting portal URL');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * PATCH /v1/customers/:external_id
   * Update customer metadata
   */
  fastify.patch(
    '/v1/customers/:external_id',
    async (
      request: FastifyRequest<{
        Params: { external_id: string };
        Body: {
          email?: string;
          name?: string;
          metadata?: Record<string, unknown>;
        };
      }>,
      reply: FastifyReply
    ) => {
      try {
        // Get authenticated project from request
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const projectId = project.id;
        const externalId = request.params.external_id;

        // Get customer
        const db = getSupabaseClient();
        const customerService = new CustomerService(db);

        const customer = await customerService.getCustomerByExternalId(projectId, externalId);

        if (!customer) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        // Get customer's internal ID
        const customerId = await getCustomerIdByExternalId(db, projectId, externalId);

        // Update customer
        const updateData: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        };

        if (request.body.email) {
          updateData.email = request.body.email;
        }

        if (request.body.name !== undefined) {
          updateData.name = request.body.name;
        }

        if (request.body.metadata) {
          // Merge with existing metadata
          const mergedMetadata = {
            ...(customer.metadata || {}),
            ...request.body.metadata,
          };
          updateData.metadata = mergedMetadata;
        }

        const { data: updatedCustomer, error } = await db
          .from('customers')
          .update(updateData)
          .eq('id', customerId)
          .select()
          .single();

        if (error) {
          throw new Error(`Failed to update customer: ${error.message}`);
        }

        logger.info({ projectId, externalId }, 'Customer updated successfully');

        return reply.status(200).send({
          id: updatedCustomer.id,
          external_id: updatedCustomer.external_id,
          email: updatedCustomer.email,
          name: updatedCustomer.name,
          ls_customer_id: updatedCustomer.ls_customer_id,
          created_at: updatedCustomer.created_at,
          updated_at: updatedCustomer.updated_at,
        });
      } catch (error) {
        logger.error({ error, externalId: request.params.external_id }, 'Error updating customer');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );
}

/**
 * Helper function to get customer ID by external ID
 */
async function getCustomerIdByExternalId(
  db: any,
  projectId: string,
  externalId: string
): Promise<string> {
  const { data } = await db
    .from('customers')
    .select('id')
    .eq('project_id', projectId)
    .eq('external_id', externalId)
    .single();

  return data?.id;
}
