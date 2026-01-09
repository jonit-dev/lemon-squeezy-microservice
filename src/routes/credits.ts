/**
 * Credits Routes - PRD-002: Credits & Usage-Based Billing System
 *
 * Endpoints:
 * - GET  /v1/credits/balance - Get customer credit balance
 * - POST /v1/credits/consume - Consume credits
 * - POST /v1/credits/grant - Admin: Grant credits manually
 * - GET  /v1/credits/pools - List individual credit pools
 * - GET  /v1/credits/transactions - List credit transactions
 * - POST /v1/credits/reserve - Reserve credits for operation
 * - POST /v1/credits/release - Release reserved credits
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getSupabaseClient } from '../db/client.js';
import { CreditService, InsufficientCreditsError, DuplicateOperationError } from '../services/credits.js';
import {
  creditBalanceQuerySchema,
  creditConsumeRequestSchema,
  creditGrantRequestSchema,
  creditPoolsQuerySchema,
  creditTransactionsQuerySchema,
  creditReserveRequestSchema,
  creditReleaseRequestSchema,
  formatZodError,
  CreditBalanceQuery,
  CreditConsumeRequest,
  CreditGrantRequest,
  CreditPoolsQuery,
  CreditTransactionsQuery,
  CreditReserveRequest,
  CreditReleaseRequest,
} from '../validators/credits.js';
import { logger } from '../utils/logger.js';
import { CreditPoolType } from '../db/types.js';

/**
 * Resolve customer ID from request (by customer_id or external_id)
 */
async function resolveCustomerId(
  db: ReturnType<typeof getSupabaseClient>,
  projectId: string,
  customerId?: string,
  externalId?: string
): Promise<string | null> {
  if (customerId) {
    return customerId;
  }

  if (externalId) {
    const { data: customer } = await db
      .from('customers')
      .select('id')
      .eq('project_id', projectId)
      .eq('external_id', externalId)
      .single();

    return customer?.id || null;
  }

  return null;
}

/**
 * Register credits routes
 */
export async function creditsRoutes(fastify: FastifyInstance) {
  /**
   * GET /v1/credits/balance
   * Get customer credit balance with pool breakdown
   */
  fastify.get(
    '/v1/credits/balance',
    async (
      request: FastifyRequest<{ Querystring: CreditBalanceQuery }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditBalanceQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { customer_id, external_id } = validationResult.data;
        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const balance = await creditService.getBalance(project.id, customerId);

        logger.info({ projectId: project.id, customerId }, 'Credit balance retrieved');

        return reply.status(200).send(balance);
      } catch (error) {
        logger.error({ error }, 'Error getting credit balance');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/credits/consume
   * Consume credits (subscription first, then purchased)
   */
  fastify.post(
    '/v1/credits/consume',
    async (
      request: FastifyRequest<{ Body: CreditConsumeRequest }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditConsumeRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { customer_id, external_id, amount, description, metadata } = validationResult.data;
        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const result = await creditService.consumeCredits({
          projectId: project.id,
          customerId,
          amount,
          description,
          metadata,
        });

        logger.info({ projectId: project.id, customerId, amount }, 'Credits consumed');

        return reply.status(200).send(result);
      } catch (error) {
        if (error instanceof InsufficientCreditsError) {
          return reply.status(402).send({
            error: 'insufficient_credits',
            message: error.message,
            available: error.available,
            requested: error.requested,
          });
        }

        logger.error({ error }, 'Error consuming credits');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/credits/grant
   * Admin: Grant credits manually
   */
  fastify.post(
    '/v1/credits/grant',
    async (
      request: FastifyRequest<{ Body: CreditGrantRequest }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditGrantRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const {
          customer_id,
          external_id,
          amount,
          pool_type,
          description,
          expires_at,
          idempotency_key,
          metadata,
        } = validationResult.data;

        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const result = await creditService.grantCredits({
          projectId: project.id,
          customerId,
          amount,
          poolType: pool_type as CreditPoolType,
          source: 'admin',
          sourceId: `admin:${Date.now()}`,
          sourceName: description || 'Admin Grant',
          expiresAt: expires_at ? new Date(expires_at) : undefined,
          idempotencyKey: idempotency_key,
          description,
          metadata,
        });

        logger.info({ projectId: project.id, customerId, amount, poolType: pool_type }, 'Credits granted');

        return reply.status(201).send(result);
      } catch (error) {
        if (error instanceof DuplicateOperationError) {
          return reply.status(409).send({
            error: 'duplicate_operation',
            message: error.message,
            idempotency_key: error.idempotencyKey,
          });
        }

        logger.error({ error }, 'Error granting credits');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * GET /v1/credits/pools
   * List individual credit pools for a customer
   */
  fastify.get(
    '/v1/credits/pools',
    async (
      request: FastifyRequest<{ Querystring: CreditPoolsQuery }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditPoolsQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { customer_id, external_id } = validationResult.data;
        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const pools = await creditService.listPools(project.id, customerId);

        // Format response
        const formattedPools = pools.map((pool) => ({
          id: pool.id,
          pool_type: pool.pool_type,
          total_credits: pool.total_credits,
          used_credits: pool.used_credits,
          reserved_credits: pool.reserved_credits,
          available_credits: pool.total_credits - pool.used_credits - pool.reserved_credits,
          expires_at: pool.expires_at,
          source_name: pool.source_name,
          created_at: pool.created_at,
        }));

        logger.info({ projectId: project.id, customerId, count: pools.length }, 'Credit pools listed');

        return reply.status(200).send({ data: formattedPools });
      } catch (error) {
        logger.error({ error }, 'Error listing credit pools');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * GET /v1/credits/transactions
   * List credit transactions with pagination
   */
  fastify.get(
    '/v1/credits/transactions',
    async (
      request: FastifyRequest<{ Querystring: CreditTransactionsQuery }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditTransactionsQuerySchema.safeParse(request.query);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { customer_id, external_id, pool_type, page, per_page } = validationResult.data;
        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const result = await creditService.listTransactions(project.id, customerId, {
          poolType: pool_type as CreditPoolType | undefined,
          page,
          perPage: per_page,
        });

        // Format response
        const formattedTransactions = result.transactions.map((tx) => ({
          id: tx.id,
          pool_type: tx.pool_type,
          amount: tx.amount,
          balance_after: tx.balance_after,
          total_balance_after: tx.total_balance_after,
          type: tx.type,
          source: tx.source,
          description: tx.description,
          created_at: tx.created_at,
        }));

        logger.info(
          { projectId: project.id, customerId, count: result.transactions.length, page },
          'Credit transactions listed'
        );

        return reply.status(200).send({
          data: formattedTransactions,
          pagination: result.pagination,
        });
      } catch (error) {
        logger.error({ error }, 'Error listing credit transactions');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/credits/reserve
   * Reserve credits for an in-flight operation
   */
  fastify.post(
    '/v1/credits/reserve',
    async (
      request: FastifyRequest<{ Body: CreditReserveRequest }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditReserveRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { customer_id, external_id, amount, operation_id } = validationResult.data;
        const db = getSupabaseClient();

        const customerId = await resolveCustomerId(db, project.id, customer_id, external_id);
        if (!customerId) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Customer not found',
          });
        }

        const creditService = new CreditService(db);
        const result = await creditService.reserveCredits(
          project.id,
          customerId,
          amount,
          operation_id
        );

        logger.info({ projectId: project.id, customerId, amount, operationId: operation_id }, 'Credits reserved');

        return reply.status(200).send({
          reservation_id: result.reservationId,
          expires_at: result.expiresAt.toISOString(),
          reserved_from: result.reservedFrom.map((r) => ({
            pool_id: r.poolId,
            pool_type: r.poolType,
            amount: r.amount,
          })),
        });
      } catch (error) {
        if (error instanceof InsufficientCreditsError) {
          return reply.status(402).send({
            error: 'insufficient_credits',
            message: error.message,
            available: error.available,
            requested: error.requested,
          });
        }

        logger.error({ error }, 'Error reserving credits');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );

  /**
   * POST /v1/credits/release
   * Release reserved credits (either consume or release back)
   */
  fastify.post(
    '/v1/credits/release',
    async (
      request: FastifyRequest<{ Body: CreditReleaseRequest }>,
      reply: FastifyReply
    ) => {
      try {
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const validationResult = creditReleaseRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: formatZodError(validationResult.error),
          });
        }

        const { reservation_id, consume, reserved_from } = validationResult.data;

        // We need a customer_id to release - get it from the first pool
        const db = getSupabaseClient();

        if (reserved_from.length === 0) {
          return reply.status(400).send({
            error: 'validation_error',
            message: 'reserved_from cannot be empty',
          });
        }

        const { data: pool } = await db
          .from('credit_pools')
          .select('project_id, customer_id')
          .eq('id', reserved_from[0].pool_id)
          .single();

        if (!pool || pool.project_id !== project.id) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Pool not found',
          });
        }

        const creditService = new CreditService(db);
        const result = await creditService.releaseReservation(
          project.id,
          pool.customer_id,
          reserved_from.map((r) => ({ poolId: r.pool_id, amount: r.amount })),
          consume
        );

        logger.info(
          { projectId: project.id, reservationId: reservation_id, consume, released: result.released },
          'Credits released'
        );

        return reply.status(200).send(result);
      } catch (error) {
        logger.error({ error }, 'Error releasing credits');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );
}
