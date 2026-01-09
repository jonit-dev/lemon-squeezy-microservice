import { getSupabaseClient } from '../db/client.js';
import { logger } from '../utils/logger.js';
import type { Product } from '../types/database.js';

/**
 * Product Service
 * Handles product-related database operations
 */

/**
 * Get a product by ID
 * @param productId - The product UUID
 * @param projectId - The project ID to scope the query
 * @returns The product or null if not found
 */
export async function getProductById(
  productId: string,
  projectId: string
): Promise<Product | null> {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('id', productId)
      .eq('project_id', projectId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        // Not found
        return null;
      }
      throw error;
    }

    return data;
  } catch (error) {
    logger.error({ error, productId, projectId }, 'Failed to get product by ID');
    throw error;
  }
}

/**
 * Get all products for a project
 * @param projectId - The project ID
 * @param options - Optional filters
 * @returns Array of products
 */
export async function getProductsByProject(
  projectId: string,
  options: {
    activeOnly?: boolean;
    type?: 'subscription' | 'one_time' | 'credits';
  } = {}
): Promise<Product[]> {
  try {
    const supabase = getSupabaseClient();
    const { activeOnly = true, type } = options;

    let query = supabase
      .from('products')
      .select('*')
      .eq('project_id', projectId);

    if (activeOnly) {
      query = query.eq('is_active', true);
    }

    if (type) {
      query = query.eq('type', type);
    }

    const { data, error } = await (query.order('created_at', { ascending: true }) as any);

    if (error) {
      throw error;
    }

    return data || [];
  } catch (error) {
    logger.error({ error, projectId, options }, 'Failed to get products by project');
    throw error;
  }
}

/**
 * Map a product to its Lemon Squeezy variant ID
 * @param product - The product to map
 * @returns The LS variant ID
 * @throws Error if the product doesn't have a variant ID
 */
export function mapToLSVariant(product: Product): string {
  if (!product.ls_variant_id) {
    throw new Error(`Product ${product.id} does not have a Lemon Squeezy variant ID`);
  }

  return product.ls_variant_id;
}

/**
 * Validate that a product exists and is active
 * @param productId - The product UUID
 * @param projectId - The project ID
 * @throws Error if product is not found or inactive
 */
export async function validateProduct(productId: string, projectId: string): Promise<Product> {
  const product = await getProductById(productId, projectId);

  if (!product) {
    throw new Error(`Product not found: ${productId}`);
  }

  if (!product.is_active) {
    throw new Error(`Product is not active: ${productId}`);
  }

  return product;
}

/**
 * Get product with variant information
 * @param productId - The product UUID
 * @param projectId - The project ID
 * @returns Product with LS variant mapping
 */
export async function getProductWithVariant(
  productId: string,
  projectId: string
): Promise<{ product: Product; variantId: string }> {
  const product = await validateProduct(productId, projectId);
  const variantId = mapToLSVariant(product);

  return { product, variantId };
}
