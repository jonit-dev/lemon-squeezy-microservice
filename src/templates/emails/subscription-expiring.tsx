import React from 'react';
import { EmailLayout } from './layout';

interface SubscriptionExpiringEmailProps {
  customerName: string;
  productName: string;
  expiryDate: string;
  daysUntilExpiry: number;
  renewUrl: string;
}

/**
 * Subscription expiring email template
 * Sent 3 days before subscription expires
 */
export function SubscriptionExpiringEmail({
  customerName,
  productName,
  expiryDate,
  daysUntilExpiry,
  renewUrl,
}: SubscriptionExpiringEmailProps) {
  const previewText = `${daysUntilExpiry} days until subscription expires`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Subscription Expiring Soon ⏰</h2>
      <p>Hi {customerName},</p>
      <p>
        This is a friendly reminder that your subscription to{' '}
        <strong>{productName}</strong> will expire in{' '}
        <strong>{daysUntilExpiry} day{daysUntilExpiry > 1 ? 's' : ''}</strong>.
      </p>
      <div className="info-box">
        <p>
          <strong>Expiration Date:</strong> {expiryDate}
        </p>
        <p>
          After this date, you will lose access to all features included in your
          subscription.
        </p>
      </div>
      <p>To continue enjoying uninterrupted service, please renew your subscription.</p>
      <p style={{ textAlign: 'center' }}>
        <a href={renewUrl} className="button" target="_blank" rel="noopener noreferrer">
          Renew Subscription
        </a>
      </p>
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        We value your business and would love to continue serving you.
      </p>
      <p style={{ fontSize: '14px', color: '#666666' }}>
        If you have any questions or need assistance, please contact our support team.
      </p>
    </EmailLayout>
  );
}

export default SubscriptionExpiringEmail;
