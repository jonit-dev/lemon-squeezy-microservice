# Email Notifications Integration Guide

## Phase 8: Email Notifications with Resend

This guide covers the complete email notification system implementation for the LemonPay microservice.

## Files Created

### 1. Core Services

#### `/src/services/email.ts`
- Resend client initialization
- `sendEmail(params)` - Send raw HTML email with logging
- `sendTransactional(params)` - Queue templated email
- Email validation and PII protection utilities

#### `/src/services/email-notifications.ts`
- `sendPaymentSuccessEmail()` - Triggered on `order.completed`
- `sendPaymentFailedEmail()` - Triggered on `subscription.payment_failed`
- `sendSubscriptionCreatedEmail()` - Triggered on `subscription.created`
- `sendSubscriptionCancelledEmail()` - Triggered on `subscription.cancelled`
- `sendSubscriptionExpiringEmail()` - Scheduled 3 days before expiry
- `sendRefundIssuedEmail()` - Triggered on `order.refunded`
- `handleWebhookEmailNotification()` - Routes webhook events to email handlers

### 2. Email Templates (React Email)

#### `/src/templates/emails/layout.tsx`
Base email layout with:
- Professional header with gradient
- Responsive design
- Consistent footer with unsubscribe link
- Inline CSS for email client compatibility

#### `/src/templates/emails/payment-success.tsx`
**Trigger**: Order completed
**Variables**:
- `customerName`, `productName`, `amount`, `currency`
- `receiptUrl`, `orderDate`

#### `/src/templates/emails/payment-failed.tsx`
**Trigger**: Subscription payment failed
**Variables**:
- `customerName`, `productName`
- `retryDate`, `updatePaymentUrl`, `errorMessage`

#### `/src/templates/emails/subscription-created.tsx`
**Trigger**: Subscription created
**Variables**:
- `customerName`, `productName`, `nextBillingDate`
- `amount`, `currency`, `manageUrl`

#### `/src/templates/emails/subscription-cancelled.tsx`
**Trigger**: Subscription cancelled
**Variables**:
- `customerName`, `productName`, `accessUntil`
- `cancelledAt`, `reason`

#### `/src/templates/emails/subscription-expiring.tsx`
**Trigger**: 3 days before expiry
**Variables**:
- `customerName`, `productName`, `expiryDate`
- `daysUntilExpiry`, `renewUrl`

#### `/src/templates/emails/refund-issued.tsx`
**Trigger**: Order refunded
**Variables**:
- `customerName`, `productName`, `refundAmount`, `currency`
- `refundDate`, `expectedTimeline`

### 3. Queue System

#### `/src/queue/email.queue.ts`
- BullMQ queue configuration
- `addEmailJob(data)` - Add immediate email job
- `addDelayedEmailJob(data, delay)` - Schedule future email
- `getEmailQueueStats()` - Monitor queue health
- Separate retry logic from webhook queue

#### `/src/queue/email.worker.ts`
- Template rendering (React Email → HTML)
- Email sending via Resend
- Database logging to `email_logs` table
- Project settings validation
- Error handling with retry logic

### 4. Utilities

#### `/src/utils/email-renderer.ts`
- `renderEmailTemplate(component)` - Render React Email to HTML
- `validateEmailHtml(html)` - Validate HTML structure
- `htmlToPlainText(html)` - Fallback text generation
- `sanitizeEmailHtml(html)` - XSS protection

### 5. Integration

#### `/src/services/webhook-processor.ts` (Updated)
Modified to trigger emails non-blocking on:
- `order.completed` → Payment success email
- `order.refunded` → Refund issued email
- `subscription.created` → Subscription created email
- `subscription.cancelled` → Subscription cancelled email
- `subscription.payment_failed` → Payment failed email

## Installation

```bash
# Install dependencies
npm install @react-email/components react react-email

# Install TypeScript types
npm install -D @types/react

# Set environment variables
export RESEND_API_KEY=re_xxxxxxxxxxxxxx
export DEFAULT_FROM_EMAIL=noreply@yourdomain.com
export REDIS_URL=redis://localhost:6379
```

## Configuration

### 1. Resend Setup

1. Create account at [resend.com](https://resend.com)
2. Verify your sender domain
3. Generate API key
4. Set `RESEND_API_KEY` environment variable

### 2. Database Setup

```sql
-- Add email_settings to projects table if not exists
ALTER TABLE projects
ADD COLUMN IF NOT EXISTS email_settings JSONB DEFAULT '{
  "payment_success": true,
  "payment_failed": true,
  "subscription_created": true,
  "subscription_renewed": false,
  "subscription_cancelled": true,
  "subscription_expiring": true,
  "refund_issued": true
}'::jsonb;

-- Create email_logs table
CREATE TABLE IF NOT EXISTS email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id),
  customer_id UUID REFERENCES customers(id),
  resend_id VARCHAR(255),
  template VARCHAR(100) NOT NULL,
  to_email VARCHAR(255) NOT NULL,
  subject VARCHAR(500) NOT NULL,
  status VARCHAR(50) NOT NULL,
  metadata JSONB,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_logs_project ON email_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_customer ON email_logs(customer_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_status ON email_logs(status);
CREATE INDEX IF NOT EXISTS idx_email_logs_template ON email_logs(template);
```

### 3. Project Configuration

```typescript
// Configure project email settings
await supabase
  .from('projects')
  .update({
    from_email: 'billing@yourdomain.com',  // Must be verified in Resend
    emails_enabled: true,
    email_settings: {
      payment_success: true,
      payment_failed: true,
      subscription_created: true,
      subscription_renewed: false,  // Usually too noisy
      subscription_cancelled: true,
      subscription_expiring: true,
      refund_issued: true
    }
  })
  .eq('id', projectId);
```

## Usage

### Starting the Email Worker

```typescript
import { startEmailWorker } from './queue/email.worker.js';
import { setupEmailQueueEventHandlers } from './queue/email.queue.js';

// Setup monitoring
setupEmailQueueEventHandlers();

// Start worker
const worker = startEmailWorker();

// Graceful shutdown
process.on('SIGINT', async () => {
  await worker.close();
  process.exit(0);
});
```

### Sending Emails Programmatically

```typescript
import { sendTransactional } from './services/email.js';

// Send payment success email
await sendTransactional({
  template: 'payment_success',
  to: 'customer@example.com',
  variables: {
    customerName: 'John Doe',
    productName: 'Pro Plan',
    amount: '29.00',
    currency: 'USD',
    receiptUrl: 'https://app.lemonsqueezy.com/checkout/...'
  },
  projectId: 'project-uuid'
});
```

### Scheduling Future Emails

```typescript
import { addDelayedEmailJob } from './queue/email.queue.js';

// Send 3 days before subscription expires
const expiryDate = new Date('2024-02-01');
const warningDate = new Date(expiryDate.getTime() - 3 * 24 * 60 * 60 * 1000);
const delay = warningDate.getTime() - Date.now();

await addDelayedEmailJob({
  template: 'subscription_expiring',
  to: 'customer@example.com',
  variables: {
    customerName: 'John Doe',
    productName: 'Pro Plan',
    expiryDate: 'February 1, 2024',
    daysUntilExpiry: 3,
    renewUrl: 'https://yourapp.com/billing/renew'
  },
  projectId: 'project-uuid'
}, delay);
```

## Testing

### Test Template Rendering

```typescript
import { render } from '@react-email/components';
import { PaymentSuccessEmail } from './templates/emails';
import { writeFileSync } from 'fs';

// Render template to HTML
const html = await render(
  PaymentSuccessEmail({
    customerName: 'Test User',
    productName: 'Pro Plan',
    amount: '29.00',
    currency: 'USD',
    receiptUrl: 'https://example.com/receipt/123'
  })
);

// Save to file for preview
writeFileSync('./test-email.html', html);
console.log('Email saved to test-email.html');
```

### Test Email Queue

```typescript
import { addEmailJob } from './queue/email.queue.js';

await addEmailJob({
  template: 'payment_success',
  to: 'test@example.com',
  variables: {
    customerName: 'Test User',
    productName: 'Test Product',
    amount: '10.00',
    currency: 'USD',
    receiptUrl: 'https://example.com'
  }
});
```

## Monitoring

### Queue Health Check

```typescript
import { getEmailQueueStats } from './queue/email.queue.js';

const stats = await getEmailQueueStats();
console.log({
  waiting: stats.waiting,      // Jobs waiting
  active: stats.active,        // Currently processing
  completed: stats.completed,  // Successfully sent
  failed: stats.failed,        // Failed attempts
  delayed: stats.delayed       // Scheduled for later
});
```

### Query Email Logs

```sql
-- Recent emails for a project
SELECT
  template,
  to_email,
  subject,
  status,
  created_at
FROM email_logs
WHERE project_id = 'project-uuid'
ORDER BY created_at DESC
LIMIT 50;

-- Failed emails
SELECT
  template,
  to_email,
  status,
  metadata->>'error' as error
FROM email_logs
WHERE status = 'failed'
ORDER BY created_at DESC;

-- Email statistics by template
SELECT
  template,
  COUNT(*) as total,
  SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
  SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed
FROM email_logs
GROUP BY template;
```

## Best Practices

1. **Non-blocking**: Email sending never blocks webhook processing
2. **PII Protection**: All emails are hashed in logs using `hashEmail()`
3. **Respect Settings**: Check project email_settings before sending
4. **Rate Limiting**: Worker respects Resend's 10 emails/second limit
5. **Retry Logic**: 5xx errors retry with exponential backoff
6. **Idempotency**: Use jobId to prevent duplicate emails
7. **Logging**: All emails logged to email_logs table

## Troubleshooting

### Emails Not Sending

1. Check `RESEND_API_KEY` environment variable
2. Verify sender domain in Resend dashboard
3. Check Redis connection (queue backend)
4. Verify project `emails_enabled = true`
5. Check worker logs for errors

### Templates Not Rendering

1. Ensure React dependencies installed: `npm install react @react-email/components`
2. Check TypeScript configuration includes JSX
3. Test template rendering in isolation
4. Verify template variables match expected types

### High Failure Rates

1. Check Resend account status and credits
2. Verify email addresses are valid
3. Review rate limit configuration
4. Check network connectivity
5. Monitor Resend dashboard for issues

## Production Checklist

- [ ] Resend account created and API key configured
- [ ] Sender domain verified in Resend
- [ ] `RESEND_API_KEY` environment variable set
- [ ] `DEFAULT_FROM_EMAIL` configured
- [ ] Redis connection configured
- [ ] Database migrations applied
- [ ] Email worker started and monitored
- [ ] Queue health checks implemented
- [ ] Alerts configured for high failure rates
- [ ] Project email settings configured
- [ ] Test emails sent successfully
- [ ] Monitoring dashboards created
- [ ] Graceful shutdown configured

## Next Steps

1. **Custom Templates**: Create project-specific email templates
2. **Email Preferences API**: Allow customers to manage email preferences
3. **Analytics**: Track email open rates and click-through rates
4. **A/B Testing**: Test different email templates
5. **Webhooks**: Resend webhooks for delivery status updates
6. **Localization**: Multi-language email templates
7. **Attachments**: Support for PDF receipts in emails

## Support

For issues or questions:
- Check `/src/services/email.README.md` for detailed documentation
- Review Resend documentation: https://resend.com/docs
- Check worker logs: `pm2 logs lemonpay-worker`
- Monitor queue stats: Use `getEmailQueueStats()`
