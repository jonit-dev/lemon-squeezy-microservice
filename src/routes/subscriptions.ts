import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getSupabaseClient } from '../db/client.js';
import { SubscriptionService } from '../services/subscriptions.js';
import {
  subscriptionListQuerySchema,
  subscriptionCancelRequestSchema,
  subscriptionPauseRequestSchema,
  subscriptionChangePlanRequestSchema,
  invoiceListQuerySchema,
  formatZodError,
} from '../validators/subscription.js';
import type {
  SubscriptionListQuery,
  SubscriptionCancelRequest,
  SubscriptionPauseRequest,
  SubscriptionChangePlanRequest,
  InvoiceListQuery,
} from '../validators/subscription.js';
import { logger } from '../utils/logger.js';

/**
 * Subscription routes
 * - GET /v1/subscriptions - List subscriptions
 * - POST /v1/subscriptions/:id/cancel - Cancel subscription
 * - POST /v1/subscriptions/:id/resume - Resume subscription
 * - POST /v1/subscriptions/:id/pause - Pause subscription
 * - POST /v1/subscriptions/:id/change - Change plan
 * - GET /v1/subscriptions/:id/invoices - List subscription invoices
 * - POST /v1/subscriptions/:id/invoices - Generate subscription invoice
 */

/**
 * Register subscription routes
 */
export async function subscriptionRoutes(fastify: FastifyInstance) {
  /**
   * GET /v1/subscriptions
   * List subscriptions with filters
   */
  fastify.get(
    '/v1/subscriptions',
    async (
      request: FastifyRequest<{
        Querystring: SubscriptionListQuery;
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

        // Validate query parameters
        const validationResult = subscriptionListQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Subscription list validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { customer_id, status, product_id, page, per_page } = validationResult.data;

        // Get subscriptions
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.getSubscriptions(
          projectId,
          {
            customer_id,
            status,
            product_id,
          },
          page,
          per_page
        );

        logger.info(
          { projectId, count: result.subscriptions.length, page, perPage: per_page },
          'Subscriptions listed successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        logger.error({ error }, 'Error listing subscriptions');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/subscriptions/:id/cancel
   * Cancel a subscription
   */
  fastify.post(
    '/v1/subscriptions/:id/cancel',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Body: SubscriptionCancelRequest;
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
        const subscriptionId = request.params.id;

        // Validate request body
        const validationResult = subscriptionCancelRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Subscription cancel validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { immediately } = validationResult.data;

        // Cancel subscription
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.cancelSubscription(
          projectId,
          subscriptionId,
          immediately
        );

        logger.info(
          { projectId, subscriptionId, immediately },
          'Subscription cancelled successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('already cancelled') || errorMessage.includes('expired')) {
          return reply.status(400).send({
            error: 'invalid_state',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error cancelling subscription');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/subscriptions/:id/resume
   * Resume a cancelled subscription
   */
  fastify.post(
    '/v1/subscriptions/:id/resume',
    async (
      request: FastifyRequest<{
        Params: { id: string };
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
        const subscriptionId = request.params.id;

        // Resume subscription
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.resumeSubscription(projectId, subscriptionId);

        logger.info(
          { projectId, subscriptionId },
          'Subscription resumed successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('not scheduled') || errorMessage.includes('Cannot resume')) {
          return reply.status(400).send({
            error: 'invalid_state',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error resuming subscription');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/subscriptions/:id/pause
   * Pause a subscription
   */
  fastify.post(
    '/v1/subscriptions/:id/pause',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Body: SubscriptionPauseRequest;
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
        const subscriptionId = request.params.id;

        // Validate request body
        const validationResult = subscriptionPauseRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Subscription pause validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { resumes_at, mode } = validationResult.data;

        // Pause subscription
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.pauseSubscription(
          projectId,
          subscriptionId,
          resumes_at,
          mode
        );

        logger.info(
          { projectId, subscriptionId, resumes_at, mode },
          'Subscription paused successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('already paused') || errorMessage.includes('Can only pause')) {
          return reply.status(400).send({
            error: 'invalid_state',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error pausing subscription');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/subscriptions/:id/change
   * Change subscription plan
   */
  fastify.post(
    '/v1/subscriptions/:id/change',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Body: SubscriptionChangePlanRequest;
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
        const subscriptionId = request.params.id;

        // Validate request body
        const validationResult = subscriptionChangePlanRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Subscription change validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { new_product_id, proration } = validationResult.data;

        // Change subscription plan
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.changeSubscriptionPlan(
          projectId,
          subscriptionId,
          new_product_id,
          proration
        );

        logger.info(
          { projectId, subscriptionId, new_product_id, proration },
          'Subscription plan changed successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('must be a subscription')) {
          return reply.status(400).send({
            error: 'invalid_product',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error changing subscription plan');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * GET /v1/subscriptions/:id/invoices
   * List invoices for a subscription
   */
  fastify.get(
    '/v1/subscriptions/:id/invoices',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Querystring: InvoiceListQuery;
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
        const subscriptionId = request.params.id;

        // Validate query parameters
        const validationResult = invoiceListQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Invoice list validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { page, per_page } = validationResult.data;

        // Get invoices
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.listSubscriptionInvoices(
          projectId,
          subscriptionId,
          page,
          per_page
        );

        logger.info(
          { projectId, subscriptionId, count: result.invoices.length, page, perPage: per_page },
          'Subscription invoices listed successfully'
        );

        return reply.status(200).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error listing subscription invoices');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/subscriptions/:id/invoices
   * Generate an invoice for a subscription
   */
  fastify.post(
    '/v1/subscriptions/:id/invoices',
    async (
      request: FastifyRequest<{
        Params: { id: string };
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
        const subscriptionId = request.params.id;

        // Generate invoice
        const db = getSupabaseClient();
        const subscriptionService = new SubscriptionService(db);

        const result = await subscriptionService.generateSubscriptionInvoice(
          projectId,
          subscriptionId
        );

        logger.info(
          { projectId, subscriptionId, invoiceId: result.id },
          'Subscription invoice generated successfully'
        );

        return reply.status(201).send(result);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Determine error type
        if (errorMessage.includes('not found')) {
          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('Can only generate')) {
          return reply.status(400).send({
            error: 'invalid_state',
            message: errorMessage,
          });
        }

        logger.error({ error, subscriptionId: request.params.id }, 'Error generating subscription invoice');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );
}
