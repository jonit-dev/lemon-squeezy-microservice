import React from 'react';
import { EmailLayout } from './layout';

interface PaymentFailedEmailProps {
  customerName: string;
  productName: string;
  retryDate?: string;
  updatePaymentUrl: string;
  errorMessage?: string;
}

/**
 * Payment failed email template
 * Sent when a subscription payment fails
 */
export function PaymentFailedEmail({
  customerName,
  productName,
  retryDate,
  updatePaymentUrl,
  errorMessage,
}: PaymentFailedEmailProps) {
  const previewText = `Action required: Payment failed for ${productName}`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Payment Failed ⚠️</h2>
      <p>Hi {customerName},</p>
      <p>
        We were unable to process your payment for <strong>{productName}</strong>.
      </p>
      {errorMessage && (
        <div className="info-box">
          <p>
            <strong>Reason:</strong> {errorMessage}
          </p>
        </div>
      )}
      {retryDate && (
        <p>
          We will automatically retry the payment on <strong>{retryDate}</strong>.
        </p>
      )}
      <p style={{ textAlign: 'center' }}>
        <a href={updatePaymentUrl} className="button" target="_blank" rel="noopener noreferrer">
          Update Payment Method
        </a>
      </p>
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        To avoid service interruption, please update your payment information as soon as
        possible.
      </p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        If you believe this is an error, please contact our support team.
      </p>
    </EmailLayout>
  );
}

export default PaymentFailedEmail;
