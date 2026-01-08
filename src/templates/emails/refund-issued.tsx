import React from 'react';
import { EmailLayout } from './layout';

interface RefundIssuedEmailProps {
  customerName: string;
  productName: string;
  refundAmount: string;
  currency: string;
  refundDate?: string;
  expectedTimeline?: string;
}

/**
 * Refund issued email template
 * Sent when a refund is processed for an order
 */
export function RefundIssuedEmail({
  customerName,
  productName,
  refundAmount,
  currency,
  refundDate,
  expectedTimeline,
}: RefundIssuedEmailProps) {
  const previewText = `Refund confirmation for ${productName}`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Refund Issued 💰</h2>
      <p>Hi {customerName},</p>
      <p>
        A refund has been issued for your purchase of <strong>{productName}</strong>.
      </p>
      <div className="info-box">
        <p>
          <strong>Refund Amount:</strong> {currency} {refundAmount}
        </p>
        {refundDate && (
          <p>
            <strong>Date Processed:</strong> {refundDate}
          </p>
        )}
        <p>
          <strong>Expected Timeline:</strong>{' '}
          {expectedTimeline || '5-10 business days (depending on your payment provider)'}
        </p>
      </div>
      <p>The refund will be credited back to your original payment method.</p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        <strong>Please note:</strong> The time it takes for the refund to appear in your
        account depends on your payment provider's processing time.
      </p>
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        If you don't see the refund after the expected timeline, please contact our support
        team with your transaction details.
      </p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        We apologize for any inconvenience and appreciate your understanding.
      </p>
    </EmailLayout>
  );
}

export default RefundIssuedEmail;
