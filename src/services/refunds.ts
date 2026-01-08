import { Database } from '../types/database.js';
import { LemonSqueezyClient, withRetry } from './lemonsqueezy.js';

/**
 * Refund service for processing refunds via Lemon Squeezy
 */
export class RefundService {
  private lsClient: LemonSqueezyClient;

  constructor(private db: Database) {
    this.lsClient = new LemonSqueezyClient();
  }

  /**
   * Process a refund (full or partial) for a transaction
   * @param transactionId - Internal transaction UUID
   * @param amountCents - Amount to refund in cents (undefined for full refund)
   * @param reason - Reason for the refund
   * @param note - Additional notes
   * @returns Updated transaction record
   */
  async processRefund(
    projectId: string,
    transactionId: string,
    amountCents?: number,
    reason?: string,
    note?: string
  ): Promise<Record<string, unknown>> {
    // Get transaction record
    const { data: transaction, error: txError } = await this.db
      .from('transactions')
      .select('*')
      .eq('id', transactionId)
      .eq('project_id', projectId)
      .single();

    if (txError || !transaction) {
      throw new Error('Transaction not found');
    }

    // Validate transaction status
    if (transaction.status === 'refunded') {
      throw new Error('Transaction has already been fully refunded');
    }

    if (transaction.status === 'failed') {
      throw new Error('Cannot refund a failed transaction');
    }

    if (transaction.status === 'pending') {
      throw new Error('Cannot refund a pending transaction');
    }

    // Calculate refund amount
    const originalAmount = transaction.amount_cents;
    const alreadyRefunded = transaction.refunded_amount_cents || 0;
    const remainingAmount = originalAmount - alreadyRefunded;

    const refundAmount = amountCents !== undefined ? amountCents : remainingAmount;

    // Validate refund amount
    if (refundAmount <= 0) {
      throw new Error('Refund amount must be positive');
    }

    if (refundAmount > remainingAmount) {
      throw new Error(
        `Refund amount (${refundAmount}) exceeds remaining refundable amount (${remainingAmount})`
      );
    }

    // If partial refund and amount equals remaining, treat as full refund
    const isFullRefund = refundAmount === remainingAmount;

    try {
      // Call Lemon Squeezy API to process refund
      const refundResult = await withRetry(() =>
        this.createLemonSqueezyRefund(
          transaction.ls_order_id,
          refundAmount,
          reason || 'Customer requested refund',
          note
        )
      );

      // Calculate new refunded amount
      const newRefundedAmount = alreadyRefunded + refundAmount;
      const newStatus = isFullRefund ? 'refunded' : 'paid';

      // Update transaction record
      const { data: updatedTransaction, error: updateError } = await this.db
        .from('transactions')
        .update({
          status: newStatus,
          refunded_amount_cents: newRefundedAmount,
          refunded_at: isFullRefund ? new Date().toISOString() : transaction.refunded_at,
          updated_at: new Date().toISOString(),
        })
        .eq('id', transactionId)
        .eq('project_id', projectId)
        .select()
        .single();

      if (updateError || !updatedTransaction) {
        throw new Error(`Failed to update transaction: ${updateError?.message}`);
      }

      return {
        id: updatedTransaction.id,
        status: newStatus,
        original_amount_cents: originalAmount,
        refunded_amount_cents: newRefundedAmount,
        refunded_at: isFullRefund ? updatedTransaction.refunded_at : new Date().toISOString(),
        ls_refund_id: refundResult.id,
      };
    } catch (error) {
      throw new Error(
        `Failed to process refund: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * Get refund eligibility for a transaction
   * @param projectId - Project UUID
   * @param transactionId - Transaction UUID
   * @returns Refund eligibility information
   */
  async getRefundEligibility(
    projectId: string,
    transactionId: string
  ): Promise<{
    eligible: boolean;
    reason?: string;
    original_amount_cents: number;
    refunded_amount_cents: number;
    remaining_refundable_cents: number;
  }> {
    const { data: transaction, error } = await this.db
      .from('transactions')
      .select('amount_cents, refunded_amount_cents, status')
      .eq('id', transactionId)
      .eq('project_id', projectId)
      .single();

    if (error || !transaction) {
      return {
        eligible: false,
        reason: 'Transaction not found',
        original_amount_cents: 0,
        refunded_amount_cents: 0,
        remaining_refundable_cents: 0,
      };
    }

    const originalAmount = transaction.amount_cents;
    const refundedAmount = transaction.refunded_amount_cents || 0;
    const remainingAmount = originalAmount - refundedAmount;

    if (transaction.status === 'refunded') {
      return {
        eligible: false,
        reason: 'Transaction has already been fully refunded',
        original_amount_cents: originalAmount,
        refunded_amount_cents: refundedAmount,
        remaining_refundable_cents: 0,
      };
    }

    if (transaction.status === 'failed') {
      return {
        eligible: false,
        reason: 'Cannot refund a failed transaction',
        original_amount_cents: originalAmount,
        refunded_amount_cents: refundedAmount,
        remaining_refundable_cents: 0,
      };
    }

    if (transaction.status === 'pending') {
      return {
        eligible: false,
        reason: 'Cannot refund a pending transaction',
        original_amount_cents: originalAmount,
        refunded_amount_cents: refundedAmount,
        remaining_refundable_cents: 0,
      };
    }

    return {
      eligible: remainingAmount > 0,
      original_amount_cents: originalAmount,
      refunded_amount_cents: refundedAmount,
      remaining_refundable_cents: remainingAmount,
    };
  }

  /**
   * Create a refund in Lemon Squeezy
   * @param lsOrderId - Lemon Squeezy order ID
   * @param amountCents - Amount to refund in cents
   * @param reason - Reason for refund
   * @param note - Additional notes
   * @returns Lemon Squeezy refund response
   */
  private async createLemonSqueezyRefund(
    lsOrderId: string,
    amountCents: number,
    reason: string,
    note?: string
  ): Promise<{ id: string; status: string }> {
    // Note: Lemon Squeezy's API for refunds may vary
    // This is a generic implementation - adjust based on actual LS API documentation

    const url = `/orders/${lsOrderId}/refunds`;

    const body = {
      data: {
        type: 'refunds',
        attributes: {
          amount: amountCents,
          reason: reason,
          note: note,
        },
      },
    };

    try {
      // Make request to LS API
      const response = await this.lsClient['request']<{ data: { id: string; attributes: { status: string } } }>(
        url,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );

      return {
        id: response.data.id,
        status: response.data.attributes.status,
      };
    } catch (error) {
      throw new Error(
        `Lemon Squeezy refund failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }

  /**
   * List refunds for a transaction
   * @param projectId - Project UUID
   * @param transactionId - Transaction UUID
   * @returns List of refunds
   */
  async listTransactionRefunds(
    projectId: string,
    transactionId: string
  ): Promise<Array<{ id: string; amount_cents: number; created_at: string; reason?: string }>> {
    // Get transaction to verify access
    const { data: transaction, error } = await this.db
      .from('transactions')
      .select('ls_order_id, refunded_amount_cents, refunded_at')
      .eq('id', transactionId)
      .eq('project_id', projectId)
      .single();

    if (error || !transaction) {
      throw new Error('Transaction not found');
    }

    // For now, return summary from transaction record
    // In the future, you might want to query LS API for detailed refund history
    if (transaction.refunded_amount_cents && transaction.refunded_amount_cents > 0) {
      return [
        {
          id: transaction.id,
          amount_cents: transaction.refunded_amount_cents,
          created_at: transaction.refunded_at || new Date().toISOString(),
          reason: 'Refund processed',
        },
      ];
    }

    return [];
  }
}

/**
 * Singleton instance
 */
let refundService: RefundService | null = null;

export function getRefundService(db: Database): RefundService {
  if (!refundService || (refundService as any).db !== db) {
    refundService = new RefundService(db);
  }
  return refundService;
}
