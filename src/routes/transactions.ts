import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getSupabaseClient } from '../db/client.js';
import { getRefundService } from '../services/refunds.js';
import {
  transactionListQuerySchema,
  transactionRefundRequestSchema,
  formatZodError,
} from '../validators/subscription.js';
import type {
  TransactionListQuery,
  TransactionRefundRequest,
} from '../validators/subscription.js';
import { logger } from '../utils/logger.js';

/**
 * Transaction routes
 * - GET /v1/transactions - List transactions
 * - POST /v1/transactions/:id/refund - Refund a transaction
 */

/**
 * Register transaction routes
 */
export async function transactionRoutes(fastify: FastifyInstance) {
  /**
   * GET /v1/transactions
   * List transactions with filters
   */
  fastify.get(
    '/v1/transactions',
    async (
      request: FastifyRequest<{
        Querystring: TransactionListQuery;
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
        const validationResult = transactionListQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Transaction list validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { customer_id, status, product_id, from, to, page, per_page } = validationResult.data;

        // Build query
        const db = getSupabaseClient();
        let query = db
          .from('transactions')
          .select('*, customer:customers!inner(email, name), product:products!inner(name, type, credits_amount)', {
            count: 'exact',
          })
          .eq('project_id', projectId)
          .order('created_at', { ascending: false });

        // Apply filters
        if (customer_id) {
          query = query.eq('customer_id', customer_id);
        }
        if (status) {
          query = query.eq('status', status);
        }
        if (product_id) {
          query = query.eq('product_id', product_id);
        }
        if (from) {
          query = query.gte('created_at', from);
        }
        if (to) {
          query = query.lte('created_at', to);
        }

        // Apply pagination
        const offset = (page - 1) * per_page;
        query = query.range(offset, offset + per_page - 1);

        const { data, error, count } = await (query as any);

        if (error) {
          throw new Error(`Failed to get transactions: ${error.message}`);
        }

        const total = count || 0;
        const totalPages = Math.ceil(total / per_page);

        // Format transactions for response
        const transactions = (data || []).map((tx: any) => ({
          id: tx.id,
          customer_id: tx.customer_id,
          product: tx.product ? {
            id: (tx.product as any).id,
            name: (tx.product as any).name,
            type: (tx.product as any).type,
            credits_amount: (tx.product as any).credits_amount,
          } : undefined,
          amount_cents: tx.amount_cents,
          refunded_amount_cents: tx.refunded_amount_cents || 0,
          currency: tx.currency,
          status: tx.status,
          receipt_url: tx.receipt_url,
          metadata: tx.metadata,
          created_at: tx.created_at,
          refunded_at: tx.refunded_at,
        }));

        logger.info(
          { projectId, count: transactions.length, page, perPage: per_page },
          'Transactions listed successfully'
        );

        return reply.status(200).send({
          transactions,
          pagination: {
            total,
            page,
            per_page: per_page,
            total_pages: totalPages,
          },
        });
      } catch (error) {
        logger.error({ error }, 'Error listing transactions');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/transactions/:id/refund
   * Refund a transaction (full or partial)
   */
  fastify.post(
    '/v1/transactions/:id/refund',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Body: TransactionRefundRequest;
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
        const transactionId = request.params.id;

        // Validate request body
        const validationResult = transactionRefundRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Transaction refund validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const { amount_cents, reason, note } = validationResult.data;

        // Process refund
        const db = getSupabaseClient();
        const refundService = getRefundService(db);

        const result = await refundService.processRefund(
          projectId,
          transactionId,
          amount_cents,
          reason,
          note
        );

        logger.info(
          { projectId, transactionId, amount_cents, reason },
          'Transaction refunded successfully'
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

        if (errorMessage.includes('already been fully refunded')) {
          return reply.status(400).send({
            error: 'already_refunded',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('exceeds remaining')) {
          return reply.status(400).send({
            error: 'exceeds_original',
            message: errorMessage,
          });
        }

        if (errorMessage.includes('Cannot refund')) {
          return reply.status(400).send({
            error: 'invalid_state',
            message: errorMessage,
          });
        }

        logger.error({ error, transactionId: request.params.id }, 'Error refunding transaction');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * GET /v1/transactions/:id
   * Get a single transaction by ID
   */
  fastify.get(
    '/v1/transactions/:id',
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
        const transactionId = request.params.id;

        // Get transaction
        const db = getSupabaseClient();
        const { data: transaction, error } = await db
          .from('transactions')
          .select('*, customer:customers!inner(email, name), product:products!inner(name, type, credits_amount)')
          .eq('id', transactionId)
          .eq('project_id', projectId)
          .single();

        if (error || !transaction) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Transaction not found',
          });
        }

        // Format transaction for response
        const response = {
          id: transaction.id,
          customer_id: transaction.customer_id,
          product: transaction.product ? {
            id: (transaction.product as any).id,
            name: (transaction.product as any).name,
            type: (transaction.product as any).type,
            credits_amount: (transaction.product as any).credits_amount,
          } : undefined,
          amount_cents: transaction.amount_cents,
          refunded_amount_cents: transaction.refunded_amount_cents || 0,
          currency: transaction.currency,
          status: transaction.status,
          receipt_url: transaction.receipt_url,
          metadata: transaction.metadata,
          created_at: transaction.created_at,
          refunded_at: transaction.refunded_at,
        };

        return reply.status(200).send(response);
      } catch (error) {
        logger.error({ error, transactionId: request.params.id }, 'Error getting transaction');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );
}
