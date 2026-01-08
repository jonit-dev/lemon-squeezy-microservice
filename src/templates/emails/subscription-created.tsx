import React from 'react';
import { EmailLayout } from './layout';

interface SubscriptionCreatedEmailProps {
  customerName: string;
  productName: string;
  nextBillingDate: string;
  amount?: string;
  currency?: string;
  manageUrl?: string;
}

/**
 * Subscription created email template
 * Sent when a new subscription is successfully created
 */
export function SubscriptionCreatedEmail({
  customerName,
  productName,
  nextBillingDate,
  amount,
  currency,
  manageUrl,
}: SubscriptionCreatedEmailProps) {
  const previewText = `Welcome to ${productName}`;

  return (
    <EmailLayout previewText={previewText}>
      <h2>Welcome! 🎉</h2>
      <p>Hi {customerName},</p>
      <p>
        Your subscription to <strong>{productName}</strong> has been successfully activated.
      </p>
      {amount && currency && (
        <div className="info-box">
          <p>
            <strong>Plan:</strong> {productName}
          </p>
          <p>
            <strong>Amount:</strong> {currency} {amount} / billing period
          </p>
          <p>
            <strong>Next Billing Date:</strong> {nextBillingDate}
          </p>
        </div>
      )}
      {!amount && !currency && (
        <div className="info-box">
          <p>
            <strong>Plan:</strong> {productName}
          </p>
          <p>
            <strong>Next Billing Date:</strong> {nextBillingDate}
          </p>
        </div>
      )}
      <p>
        You can manage your subscription, update payment methods, or view invoices at any
        time.
      </p>
      {manageUrl && (
        <p style={{ textAlign: 'center' }}>
          <a href={manageUrl} className="button" target="_blank" rel="noopener noreferrer">
            Manage Subscription
          </a>
        </p>
      )}
      <div className="divider" />
      <p style={{ fontSize: '14px', color: '#666666' }}>
        We're excited to have you on board. If you have any questions, feel free to reach
        out to our support team.
      </p>
    </EmailLayout>
  );
}

export default SubscriptionCreatedEmail;
