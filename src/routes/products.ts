import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  getProductsByProject,
  getProductById as fetchProductById,
} from '../services/products.js';
import {
  productListQuerySchema,
  productsListResponseSchema,
  productResponseSchema,
} from '../validators/checkout.js';
import type { ProductListQuery, ProductResponse, ProductsListResponse } from '../validators/checkout.js';
import { logger } from '../utils/logger.js';

/**
 * Product routes
 * GET /v1/products - List products for authenticated project
 */

/**
 * Register product routes
 */
export async function productRoutes(fastify: FastifyInstance) {
  /**
   * GET /v1/products
   * List products for the authenticated project
   */
  fastify.get(
    '/v1/products',
    async (
      request: FastifyRequest<{
        Querystring: ProductListQuery;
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

        // Parse query parameters
        const queryParams = productListQuerySchema.safeParse(request.query);
        if (!queryParams.success) {
          return reply.status(400).send({
            error: 'validation_error',
            message: 'Invalid query parameters',
            details: queryParams.error.errors,
          });
        }

        const { active_only, type } = queryParams.data;

        // Fetch products from database
        const products = await getProductsByProject(projectId, {
          activeOnly: active_only,
          type,
        });

        // Transform products to response format
        const productResponses: ProductResponse[] = products.map((product) => ({
          id: product.id,
          name: product.name,
          type: product.type,
          ls_product_id: product.ls_product_id,
          ls_variant_id: product.ls_variant_id,
          credits_amount: product.credits_amount,
          is_active: product.is_active,
          metadata: product.metadata,
          project_id: product.project_id,
        }));

        const response: ProductsListResponse = {
          products: productResponses,
        };

        logger.info(
          {
            projectId,
            count: products.length,
            activeOnly: active_only,
            type,
          },
          'Products listed successfully'
        );

        return reply.status(200).send(response);
      } catch (error) {
        logger.error({ error }, 'Failed to list products');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'Failed to retrieve products',
        });
      }
    }
  );

  /**
   * GET /v1/products/:id
   * Get a specific product by ID
   */
  fastify.get(
    '/v1/products/:id',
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
        const productId = request.params.id;

        // Validate product ID format
        const uuidRegex =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(productId)) {
          return reply.status(400).send({
            error: 'validation_error',
            message: 'Invalid product ID format',
          });
        }

        // Fetch product
        const product = await fetchProductById(productId, projectId);

        if (!product) {
          return reply.status(404).send({
            error: 'not_found',
            message: 'Product not found',
          });
        }

        // Transform to response format
        const response: ProductResponse = {
          id: product.id,
          name: product.name,
          type: product.type,
          ls_product_id: product.ls_product_id,
          ls_variant_id: product.ls_variant_id,
          credits_amount: product.credits_amount,
          is_active: product.is_active,
          metadata: product.metadata,
          project_id: product.project_id,
        };

        logger.info(
          {
            projectId,
            productId,
          },
          'Product retrieved successfully'
        );

        return reply.status(200).send(response);
      } catch (error) {
        logger.error({ error }, 'Failed to get product');
        return reply.status(500).send({
          error: 'internal_error',
          message: 'Failed to retrieve product',
        });
      }
    }
  );
}
