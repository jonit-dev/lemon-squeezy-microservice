import React from 'react';
import { EmailLayout } from './layout';

interface PaymentSuccessEmailProps {
  customerName: string;
  productName: string;
  amount: string;
  currency: string;
  receiptUrl: string;
  orderDate?: string;
}

/**
 * Payment success email template
 * Sent when a payment is successfully completed
 */
export function PaymentSuccessEmail({
  customerName,
  productName,
  amount,
  currency,
  receiptUrl,
  orderDate,
}: PaymentSuccessEmailProps) {
  const previewText = `Payment confirmation for ${productName}`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Payment Successful! 🎉</h2>
      <p>Hi {customerName},</p>
      <p>
        Great news! Your payment for <strong>{productName}</strong> was successful.
      </p>
      <div className="info-box">
        <p>
          <strong>Amount Paid:</strong> {currency} {amount}
        </p>
        {orderDate && (
          <p>
            <strong>Date:</strong> {orderDate}
          </p>
        )}
        <p>
          <strong>Product:</strong> {productName}
        </p>
      </div>
      <p>A receipt for this transaction has been generated.</p>
      <p style={{ textAlign: 'center' }}>
        <a href={receiptUrl} className="button" target="_blank" rel="noopener noreferrer">
          View Receipt
        </a>
      </p>
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        If you have any questions about this payment, please don't hesitate to reach out to
        our support team.
      </p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        Thank you for your purchase!
      </p>
    </EmailLayout>
  );
}

export default PaymentSuccessEmail;
