# Email Notification System

## Overview

The LemonPay email notification system provides transactional email functionality using Resend and React Email. It processes webhook events from Lemon Squeezy and sends beautifully formatted, professional emails to customers.

## Architecture

```
Webhook Event → Webhook Processor → Email Notifications Service → Email Queue → Email Worker → Resend API → Customer
                                                                                    ↓
                                                                             Email Logs Table
```

## Components

### 1. Email Service (`src/services/email.ts`)

Core email service wrapping the Resend API:

- `sendEmail(params)` - Send raw HTML email
- `sendTransactional(params)` - Queue templated email
- `hashEmail(email)` - Anonymize emails for logging (PII protection)
- `isValidEmail(email)` - Validate email format

### 2. Email Templates (`src/templates/emails/`)

React Email components with professional, responsive design:

- **payment-success.tsx** - Order completion confirmation
- **payment-failed.tsx** - Subscription payment failure notice
- **subscription-created.tsx** - New subscription welcome
- **subscription-cancelled.tsx** - Cancellation confirmation
- **subscription-expiring.tsx** - 3-day expiry warning
- **refund-issued.tsx** - Refund processing confirmation

Each template includes:
- Professional minimal design
- Responsive layout
- Customer-specific information
- Action buttons (receipt URL, payment portal, etc.)
- Branded header and footer

### 3. Email Queue (`src/queue/email.queue.ts`)

BullMQ-based job queue with:

- Separate queue from webhooks (independent retry logic)
- Exponential backoff retry strategy
- Rate limiting (10 emails/second for Resend limits)
- Configurable job retention (24h completed, 7d failed)
- Job priority and delay support

### 4. Email Worker (`src/queue/email.worker.ts`)

Background worker that:

- Processes jobs from email queue
- Renders React Email templates to HTML
- Sends emails via Resend
- Logs all attempts to `email_logs` table
- Respects project email settings
- Implements proper error handling

### 5. Email Notifications Service (`src/services/email-notifications.ts`)

Functions triggered by webhook events:

- `sendPaymentSuccessEmail()` - order.completed
- `sendPaymentFailedEmail()` - subscription.payment_failed
- `sendSubscriptionCreatedEmail()` - subscription.created
- `sendSubscriptionCancelledEmail()` - subscription.cancelled
- `sendSubscriptionExpiringEmail()` - 3 days before expiry
- `sendRefundIssuedEmail()` - order.refunded

### 6. Webhook Processor Integration

Modified webhook processor triggers emails non-blocking:

```typescript
// Trigger payment success email (non-blocking)
handleWebhookEmailNotification(payload, projectId).catch((emailError) => {
  console.error('Failed to send payment success email:', emailError);
});
```

## Configuration

### Environment Variables

```bash
# Required
RESEND_API_KEY=re_xxxxxxxxxxxxxx
DEFAULT_FROM_EMAIL=noreply@yourdomain.com

# Optional (project-level overrides exist in database)
```

### Project Email Settings

Each project can configure email preferences in the database:

```typescript
{
  emails_enabled: boolean,          // Master switch
  from_email: string,               // Must be verified in Resend
  email_settings: {
    payment_success: boolean,
    payment_failed: boolean,
    subscription_created: boolean,
    subscription_renewed: boolean,
    subscription_cancelled: boolean,
    subscription_expiring: boolean,
    refund_issued: boolean
  }
}
```

## Usage

### Sending a Transactional Email

```typescript
import { sendTransactional } from './services/email.js';

await sendTransactional({
  template: 'payment_success',
  to: 'customer@example.com',
  variables: {
    customerName: 'John Doe',
    productName: 'Pro Plan',
    amount: '29.00',
    currency: 'USD',
    receiptUrl: 'https://...'
  },
  projectId: 'project-uuid'
});
```

### Scheduling a Delayed Email

```typescript
import { addDelayedEmailJob } from './queue/email.queue.js';

// Send 3 days before subscription expires
const expiryDate = new Date('2024-02-01');
const warningDate = new Date(expiryDate.getTime() - 3 * 24 * 60 * 60 * 1000);
const delay = warningDate.getTime() - Date.now();

await addDelayedEmailJob({
  template: 'subscription_expiring',
  to: 'customer@example.com',
  variables: { /* ... */ },
  projectId: 'project-uuid'
}, delay);
```

## Database Schema

### email_logs Table

```sql
CREATE TABLE email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id),
  customer_id UUID REFERENCES customers(id),
  resend_id STRING,                    // Resend message ID
  template STRING NOT NULL,            // Template name
  to_email STRING NOT NULL,
  subject STRING NOT NULL,
  status STRING NOT NULL,              // queued, sent, delivered, bounced, failed
  metadata JSONB,                      // Additional context
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_email_logs_project ON email_logs(project_id);
CREATE INDEX idx_email_logs_customer ON email_logs(customer_id);
CREATE INDEX idx_email_logs_status ON email_logs(status);
```

## Monitoring

### Queue Statistics

```typescript
import { getEmailQueueStats } from './queue/email.queue.js';

const stats = await getEmailQueueStats();
console.log({
  waiting: stats.waiting,      // Jobs waiting to be processed
  active: stats.active,        // Currently processing
  completed: stats.completed,  // Successfully sent
  failed: stats.failed,        // Failed attempts
  delayed: stats.delayed       // Scheduled for later
});
```

### Worker Events

The worker emits events for monitoring:

```typescript
worker.on('completed', (job) => {
  console.log(`Email ${job.id} sent successfully`);
});

worker.on('failed', (job, err) => {
  console.error(`Email ${job.id} failed:`, err.message);
});
```

## Error Handling

### Retry Strategy

- **5xx errors**: Retry with exponential backoff (2s, 4s, 8s)
- **4xx errors**: No retry (permanent failure)
- **Rate limits**: Automatic backoff and retry
- **Invalid emails**: Fail immediately and log

### Error Categories

1. **Retryable**: rate_limit, timeout, 5xx errors
2. **Non-retryable**: invalid_email, unauthorized, template_not_found

## Best Practices

1. **Non-blocking email sending**: Never let email failures block webhook processing
2. **PII protection**: Hash emails in logs using `hashEmail()`
3. **Project isolation**: Respect project-level email preferences
4. **Rate limiting**: Respect Resend's rate limits (configured in worker)
5. **Idempotency**: Use `jobId` to prevent duplicate sends
6. **Monitoring**: Log all email events for debugging and compliance

## Testing

```typescript
import { render } from '@react-email/components';
import { PaymentSuccessEmail } from './templates/emails';

// Render template to HTML for testing
const html = await render(
  PaymentSuccessEmail({
    customerName: 'Test User',
    productName: 'Pro Plan',
    amount: '29.00',
    currency: 'USD',
    receiptUrl: 'https://example.com/receipt/123'
  })
);

console.log(html);
```

## Deployment

1. Set `RESEND_API_KEY` environment variable
2. Verify sender domain in Resend dashboard
3. Start email worker with your application
4. Monitor queue stats and worker logs
5. Set up alerts for high failure rates

## Troubleshooting

### Emails not sending

1. Check `RESEND_API_KEY` is set and valid
2. Verify sender domain in Resend dashboard
3. Check project email_settings in database
4. Review worker logs for errors
5. Check Redis connection (queue backend)

### Templates not rendering

1. Ensure React dependencies are installed
2. Check template syntax is valid
3. Test rendering in isolation
4. Review worker error logs

### High failure rates

1. Check Resend account status and credits
2. Review rate limits and queue configuration
3. Verify email addresses are valid
4. Check network connectivity
5. Review Resend dashboard for issues
