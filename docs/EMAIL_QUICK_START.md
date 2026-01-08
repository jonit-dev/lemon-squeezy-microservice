# Email Notifications - Quick Start Guide

## Installation

```bash
# Install dependencies
npm install @react-email/components react react-email
npm install -D @types/react
```

## Setup

### 1. Environment Variables

```bash
# .env
RESEND_API_KEY=re_xxxxxxxxxxxxxx
DEFAULT_FROM_EMAIL=noreply@yourdomain.com
REDIS_URL=redis://localhost:6379
```

### 2. Resend Setup

1. Sign up at [resend.com](https://resend.com)
2. Verify your domain
3. Generate API key
4. Add to environment variables

### 3. Database Migration

```sql
-- Email logs table
CREATE TABLE email_logs (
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

-- Project email settings
ALTER TABLE projects
ADD COLUMN IF NOT EXISTS from_email VARCHAR(255),
ADD COLUMN IF NOT EXISTS emails_enabled BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_settings JSONB DEFAULT '{
  "payment_success": true,
  "payment_failed": true,
  "subscription_created": true,
  "subscription_renewed": false,
  "subscription_cancelled": true,
  "subscription_expiring": true,
  "refund_issued": true
}'::jsonb;
```

## Usage

### Start Email Worker

```typescript
import { startEmailWorker } from './queue/email.worker.js';

const worker = startEmailWorker();
```

### Send Email Programmatically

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
    receiptUrl: 'https://example.com/receipt/123'
  },
  projectId: 'project-uuid'
});
```

### Configure Project Emails

```typescript
await supabase
  .from('projects')
  .update({
    from_email: 'billing@yourdomain.com',
    emails_enabled: true,
    email_settings: {
      payment_success: true,
      payment_failed: true,
      subscription_created: true,
      subscription_renewed: false,
      subscription_cancelled: true,
      subscription_expiring: true,
      refund_issued: true
    }
  })
  .eq('id', projectId);
```

## Testing

```bash
# Run test suite
tsx scripts/test-email.ts

# Start worker
tsx examples/email-worker-example.ts
```

## Monitoring

```typescript
// Queue stats
import { getEmailQueueStats } from './queue/email.queue.js';
const stats = await getEmailQueueStats();
console.log(stats);
// { waiting: 0, active: 1, completed: 100, failed: 2, delayed: 0 }

// Query logs
const { data } = await supabase
  .from('email_logs')
  .select('*')
  .order('created_at', { ascending: false })
  .limit(50);
```

## Webhook Events

Emails are automatically sent on these webhook events:

| Event | Email Template | Trigger |
|-------|--------------|---------|
| order.completed | payment_success | Payment successful |
| order.refunded | refund_issued | Refund processed |
| subscription.created | subscription_created | New subscription |
| subscription.cancelled | subscription_cancelled | Subscription cancelled |
| subscription.payment_failed | payment_failed | Payment retry needed |

## Troubleshooting

### Emails not sending?
- Check `RESEND_API_KEY` environment variable
- Verify domain in Resend dashboard
- Check Redis connection
- Review worker logs

### Templates not rendering?
- Install React dependencies: `npm install react @react-email/components`
- Check TypeScript config includes JSX
- Test template rendering in isolation

### High failure rates?
- Check Resend account status
- Verify email addresses are valid
- Review rate limits (10 emails/second)
- Check network connectivity

## Files Reference

| File | Purpose |
|------|---------|
| `/src/services/email.ts` | Resend client wrapper |
| `/src/services/email-notifications.ts` | Webhook event handlers |
| `/src/queue/email.queue.ts` | BullMQ queue setup |
| `/src/queue/email.worker.ts` | Email processing worker |
| `/src/templates/emails/*.tsx` | Email templates |
| `/scripts/test-email.ts` | Test suite |

## Support

- Full documentation: `/src/services/email.README.md`
- Integration guide: `/INTEGRATION_GUIDE_EMAIL.md`
- Implementation details: `/PHASE_8_EMAIL_SUMMARY.md`
