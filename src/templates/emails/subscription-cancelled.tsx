import React from 'react';
import { EmailLayout } from './layout';

interface SubscriptionCancelledEmailProps {
  customerName: string;
  productName: string;
  accessUntil: string;
  cancelledAt?: string;
  reason?: string;
}

/**
 * Subscription cancelled email template
 * Sent when a subscription is cancelled
 */
export function SubscriptionCancelledEmail({
  customerName,
  productName,
  accessUntil,
  cancelledAt,
  reason,
}: SubscriptionCancelledEmailProps) {
  const previewText = `Subscription cancelled for ${productName}`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Subscription Cancelled</h2>
      <p>Hi {customerName},</p>
      <p>
        Your subscription to <strong>{productName}</strong> has been cancelled.
      </p>
      {cancelledAt && (
        <p>
          <strong>Cancelled on:</strong> {cancelledAt}
        </p>
      )}
      <div className="info-box">
        <p>
          <strong>Access Until:</strong> {accessUntil}
        </p>
        <p>You will continue to have access to all features until this date.</p>
      </div>
      {reason && (
        <p>
          <strong>Reason:</strong> {reason}
        </p>
      )}
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        We're sorry to see you go. If you change your mind, you can resubscribe at any time.
      </p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        If you cancelled by mistake or have feedback, please contact our support team.
      </p>
    </EmailLayout>
  );
}

export default SubscriptionCancelledEmail;
