import { getSupabaseClient } from '../db/client.js';
import { logger } from '../utils/logger.js';
import type { Transaction } from '../types/database.js';

// Insert type (all fields optional except what's needed for insert)
export type TransactionInsert = Omit<Transaction, 'id' | 'created_at' | 'updated_at' | 'status' | 'refunded_amount_cents'> & {
  id?: string;
  status?: 'pending' | 'paid' | 'refunded' | 'failed';
  refunded_amount_cents?: number;
  created_at?: string;
  updated_at?: string;
};

/**
 * Transaction Service
 * Handles transaction-related database operations
 */

/**
 * Create a pending transaction record
 * @param data - Transaction data
 * @returns The created transaction
 */
export async function createPendingTransaction(
  data: Omit<TransactionInsert, 'status' | 'refunded_amount_cents'>
): Promise<Transaction> {
  try {
    const supabase = getSupabaseClient();

    const transactionData: TransactionInsert = {
      ...data,
      status: 'pending',
      refunded_amount_cents: 0,
    };

    const { data: transaction, error } = await supabase
      .from('transactions')
      .insert(transactionData)
      .select()
      .single();

    if (error) {
      throw error;
    }

    logger.info(
      {
        transactionId: transaction.id,
        projectId: data.project_id,
        productId: data.product_id,
      },
      'Pending transaction created'
    );

    return transaction;
  } catch (error) {
    logger.error({ error, data }, 'Failed to create pending transaction');
    throw error;
  }
}

/**
 * Update transaction status
 * @param transactionId - The transaction UUID
 * @param status - The new status
 * @param updates - Optional additional fields to update
 * @returns The updated transaction
 */
export async function updateTransactionStatus(
  transactionId: string,
  status: 'pending' | 'paid' | 'refunded' | 'failed',
  updates: Partial<Omit<TransactionInsert, 'id' | 'created_at'>> = {}
): Promise<Transaction> {
  try {
    const supabase = getSupabaseClient();

    const { data: transaction, error } = await supabase
      .from('transactions')
      .update({
        status,
        ...updates,
      })
      .eq('id', transactionId)
      .select()
      .single();

    if (error) {
      throw error;
    }

    logger.info(
      {
        transactionId,
        status,
        updates,
      },
      'Transaction status updated'
    );

    return transaction;
  } catch (error) {
    logger.error({ error, transactionId, status, updates }, 'Failed to update transaction status');
    throw error;
  }
}

/**
 * Complete a transaction with order data
 * @param transactionId - The transaction UUID
 * @param orderData - Lemon Squeezy order data
 * @returns The updated transaction
 */
export async function completeTransaction(
  transactionId: string,
  orderData: {
    ls_order_id: string;
    amount_cents: number;
    currency: string;
    receipt_url: string;
    ls_payload: Record<string, any>;
  }
): Promise<Transaction> {
  return updateTransactionStatus(transactionId, 'paid', orderData);
}

/**
 * Mark a transaction as failed
 * @param transactionId - The transaction UUID
 * @param reason - Failure reason
 * @returns The updated transaction
 */
export async function failTransaction(
  transactionId: string,
  reason?: string
): Promise<Transaction> {
  const transaction = await updateTransactionStatus(transactionId, 'failed');

  if (reason) {
    logger.warn({ transactionId, reason }, 'Transaction failed');
  }

  return transaction;
}

/**
 * Get transaction by ID
 * @param transactionId - The transaction UUID
 * @param projectId - The project ID for scoping
 * @returns The transaction or null if not found
 */
export async function getTransactionById(
  transactionId: string,
  projectId: string
): Promise<Transaction | null> {
  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', transactionId)
      .eq('project_id', projectId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return null;
      }
      throw error;
    }

    return data;
  } catch (error) {
    logger.error({ error, transactionId, projectId }, 'Failed to get transaction by ID');
    throw error;
  }
}

/**
 * Get transactions by customer
 * @param customerId - The customer UUID
 * @param projectId - The project ID for scoping
 * @param options - Optional filters
 * @returns Array of transactions
 */
export async function getTransactionsByCustomer(
  customerId: string,
  projectId: string,
  options: {
    status?: Transaction['status'];
    limit?: number;
    offset?: number;
  } = {}
): Promise<Transaction[]> {
  try {
    const supabase = getSupabaseClient();
    const { status, limit = 50, offset = 0 } = options;

    let query = supabase
      .from('transactions')
      .select('*')
      .eq('customer_id', customerId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await (query as any);

    if (error) {
      throw error;
    }

    return data || [];
  } catch (error) {
    logger.error({ error, customerId, projectId, options }, 'Failed to get transactions by customer');
    throw error;
  }
}

/**
 * Get transactions by product
 * @param productId - The product UUID
 * @param projectId - The project ID for scoping
 * @param options - Optional filters
 * @returns Array of transactions
 */
export async function getTransactionsByProduct(
  productId: string,
  projectId: string,
  options: {
    status?: Transaction['status'];
    limit?: number;
    offset?: number;
  } = {}
): Promise<Transaction[]> {
  try {
    const supabase = getSupabaseClient();
    const { status, limit = 50, offset = 0 } = options;

    let query = supabase
      .from('transactions')
      .select('*')
      .eq('product_id', productId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await (query as any);

    if (error) {
      throw error;
    }

    return data || [];
  } catch (error) {
    logger.error({ error, productId, projectId, options }, 'Failed to get transactions by product');
    throw error;
  }
}

/**
 * Refund a transaction (full or partial)
 * @param transactionId - The transaction UUID
 * @param projectId - The project ID for scoping
 * @param amountCents - Amount to refund in cents (null for full refund)
 * @returns The updated transaction
 */
export async function refundTransaction(
  transactionId: string,
  projectId: string,
  amountCents?: number
): Promise<Transaction> {
  try {
    const transaction = await getTransactionById(transactionId, projectId);

    if (!transaction) {
      throw new Error('Transaction not found');
    }

    if (transaction.status === 'refunded') {
      throw new Error('Transaction has already been fully refunded');
    }

    if (transaction.status !== 'paid') {
      throw new Error('Cannot refund a non-paid transaction');
    }

    const originalAmount = transaction.amount_cents || 0;
    const currentRefunded = transaction.refunded_amount_cents || 0;
    const remainingRefundable = originalAmount - currentRefunded;

    const refundAmount = amountCents !== undefined ? amountCents : remainingRefundable;

    if (refundAmount > remainingRefundable) {
      throw new Error(
        `Refund amount (${refundAmount}) exceeds remaining refundable amount (${remainingRefundable})`
      );
    }

    const newRefundedAmount = currentRefunded + refundAmount;
    const isFullyRefunded = newRefundedAmount >= originalAmount;

    return updateTransactionStatus(
      transactionId,
      isFullyRefunded ? 'refunded' : 'paid',
      {
        refunded_amount_cents: newRefundedAmount,
        refunded_at: isFullyRefunded ? new Date().toISOString() : null,
      }
    );
  } catch (error) {
    logger.error({ error, transactionId, projectId, amountCents }, 'Failed to refund transaction');
    throw error;
  }
}
