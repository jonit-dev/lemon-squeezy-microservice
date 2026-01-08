import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { getLemonSqueezyClient, withRetry } from '../services/lemonsqueezy.js';
import {
  getProductWithVariant,
  getProductsByProject,
} from '../services/products.js';
import {
  createPendingTransaction,
  failTransaction,
} from '../services/transactions.js';
import {
  getIdempotencyKey,
  cacheResult,
} from '../services/idempotency.js';
import {
  checkoutCreateRequestSchema,
  checkoutResponseSchema,
  formatZodError,
  ValidationError,
} from '../validators/checkout.js';
import type { CheckoutCreateRequest, CheckoutResponse } from '../validators/checkout.js';
import { logger } from '../utils/logger.js';

/**
 * Checkout routes
 * POST /v1/checkout - Create a checkout session
 */

/**
 * Register checkout routes
 */
export async function checkoutRoutes(fastify: FastifyInstance) {
  /**
   * POST /v1/checkout
   * Create a new checkout session
   */
  fastify.post(
    '/v1/checkout',
    async (
      request: FastifyRequest<{
        Body: CheckoutCreateRequest;
      }>,
      reply: FastifyReply
    ) => {
      try {
        // Get authenticated project from request (added by auth middleware)
        const project = (request as any).project;
        if (!project) {
          return reply.status(401).send({
            error: 'unauthorized',
            message: 'Missing or invalid API key',
          });
        }

        const projectId = project.id;

        // Check for idempotency key
        const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
        if (idempotencyKey) {
          // Scope the key to the project to prevent collisions
          const scopedKey = `${projectId}:${idempotencyKey}`;

          // Check if this key has been used before
          const cachedResult = await getIdempotencyKey(scopedKey);
          if (cachedResult) {
            logger.info({ idempotencyKey: scopedKey }, 'Returning cached checkout result');
            // The cached result contains the full record, we need the 'result' field
            const cachedResponse = (cachedResult as any).result;
            return reply.status(200).send(cachedResponse);
          }
        }

        // Validate request body
        const validationResult = checkoutCreateRequestSchema.safeParse(request.body);
        if (!validationResult.success) {
          const errorMessage = formatZodError(validationResult.error);
          logger.warn({ error: errorMessage }, 'Checkout validation failed');
          return reply.status(400).send({
            error: 'validation_error',
            message: errorMessage,
            details: validationResult.error.errors,
          });
        }

        const checkoutData = validationResult.data;

        // Get product and validate it belongs to this project
        let productInfo;
        try {
          productInfo = await getProductWithVariant(
            checkoutData.product_id,
            projectId
          );
        } catch (error) {
          logger.warn({ error, productId: checkoutData.product_id }, 'Product validation failed');
          const errorMessage = error instanceof Error ? error.message : 'Product does not exist or is inactive';

          // Check if it's a "not found" error vs "inactive" error
          if (errorMessage.includes('not found') || errorMessage.includes('not exist')) {
            return reply.status(404).send({
              error: 'not_found',
              message: 'Product does not exist',
            });
          } else if (errorMessage.includes('not active')) {
            return reply.status(404).send({
              error: 'not_found',
              message: 'Product is not active',
            });
          }

          return reply.status(404).send({
            error: 'not_found',
            message: errorMessage,
          });
        }

        const { product, variantId } = productInfo;

        // Create pending transaction record
        let transaction;
        try {
          transaction = await createPendingTransaction({
            project_id: projectId,
            product_id: product.id,
            customer_id: null, // Will be set when webhook is received
            ls_order_id: null,
            amount_cents: checkoutData.custom_price || null,
            currency: null,
            receipt_url: null,
            ls_payload: null,
            metadata: checkoutData.metadata || {},
          });
        } catch (error) {
          logger.error({ error }, 'Failed to create pending transaction');
          return reply.status(500).send({
            error: 'internal_error',
            message: 'Failed to create transaction record',
          });
        }

        // Create checkout session with Lemon Squeezy
        try {
          const lsClient = getLemonSqueezyClient();

          const checkoutResponse = await withRetry(() =>
            lsClient.createCheckout({
              variantId,
              customerEmail: checkoutData.customer_email,
              customerName: checkoutData.customer_name,
              successUrl: checkoutData.success_url,
              cancelUrl: checkoutData.cancel_url,
              discountCode: checkoutData.discount_code,
              customPrice: checkoutData.custom_price,
              quantity: checkoutData.quantity,
              metadata: {
                ...checkoutData.metadata,
                transaction_id: transaction.id,
                product_id: product.id,
                project_id: projectId,
                customer_id: checkoutData.customer_id,
              },
            })
          );

          const checkoutUrl = checkoutResponse.data.attributes.checkout_url;
          const expiresAt = checkoutResponse.data.attributes.expires_at;

          // Log successful checkout creation
          logger.info(
            {
              checkoutId: transaction.id,
              projectId,
              productId: product.id,
              variantId,
              customerEmail: checkoutData.customer_email,
            },
            'Checkout created successfully'
          );

          // Return response
          const response: CheckoutResponse = {
            checkout_id: transaction.id,
            checkout_url: checkoutUrl,
            expires_at: expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          };

          // Cache the result if idempotency key was provided
          if (idempotencyKey) {
            const scopedKey = `${projectId}:${idempotencyKey}`;
            await cacheResult(scopedKey, 'checkout', response, 86400); // Cache for 24 hours
          }

          return reply.status(200).send(response);
        } catch (error) {
          // Mark transaction as failed if LS checkout creation fails
          try {
            await failTransaction(transaction.id, error instanceof Error ? error.message : 'Unknown error');
          } catch (failError) {
            logger.error({ error: failError, transactionId: transaction.id }, 'Failed to mark transaction as failed');
          }

          // Determine error type
          if (error instanceof Error) {
            if (error.message.includes('discount')) {
              return reply.status(400).send({
                error: 'invalid_discount',
                message: 'Discount code is invalid or expired',
              });
            }

            if (error.message.includes('variant') || error.message.includes('product')) {
              return reply.status(404).send({
                error: 'product_not_found',
                message: 'Product or variant not found in Lemon Squeezy',
              });
            }
          }

          logger.error({ error, transactionId: transaction.id }, 'Lemon Squeezy checkout creation failed');

          return reply.status(502).send({
            error: 'upstream_error',
            message: 'Failed to create checkout with Lemon Squeezy',
          });
        }
      } catch (error) {
        logger.error({ error }, 'Unexpected error in checkout creation');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'An unexpected error occurred',
        });
      }
    }
  );
}
