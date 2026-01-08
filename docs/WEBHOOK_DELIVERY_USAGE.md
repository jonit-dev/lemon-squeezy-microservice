# Webhook Delivery System - Quick Reference

## Quick Start

### 1. Queue a Webhook for Delivery

```typescript
import { queueWebhookDelivery } from './services/webhook-delivery.js';

// Queue webhook
const delivery = await queueWebhookDelivery(
  'project-uuid-here',      // projectId
  'order.completed',        // eventType
  {                         // payload
    id: 'evt_' + Date.now(),
    event: 'order.completed',
    project_id: 'project-uuid-here',
    timestamp: new Date().toISOString(),
    data: {
      customer: {
        id: 'cust_123',
        email: 'user@example.com',
        name: 'John Doe'
      },
      product: {
        id: 'prod_456',
        name: 'Pro Plan',
        type: 'subscription'
      },
      transaction: {
        id: 'txn_789',
        amount_cents: 1999,
        currency: 'USD',
        receipt_url: 'https://...'
      },
      metadata: {
        user_id: 'abc123',
        plan: 'pro'
      }
    }
  }
);

console.log('Webhook delivery queued:', delivery.id);
```

### 2. Check Queue Statistics

```typescript
import { getQueueStats } from './queue/index.js';

const stats = await getQueueStats();
console.log('Webhook Queue Statistics:', stats.webhook);
// Output:
// {
//   waiting: 5,      // Jobs waiting to be processed
//   active: 2,       // Currently processing
//   completed: 100,  // Successfully delivered
//   failed: 1,       // Failed permanently
//   delayed: 3       // Waiting for retry
// }
```

### 3. Query Webhook Delivery Status

```typescript
import { getSupabaseClient } from './db/client.js';

const supabase = getSupabaseClient();

// Get delivery by idempotency key
const { data: delivery } = await supabase
  .from('webhook_deliveries')
  .select('*')
  .eq('idempotency_key', 'evt_1234567890_abc123')
  .single();

console.log('Delivery status:', delivery.status);
console.log('Attempts:', delivery.attempts, '/', delivery.max_attempts);
console.log('Last error:', delivery.last_error);
```

### 4. List Failed Webhooks for a Project

```typescript
import { getSupabaseClient } from './db/client.js';

const supabase = getSupabaseClient();

const { data: failedWebhooks } = await supabase
  .from('webhook_deliveries')
  .select('*')
  .eq('project_id', 'project-uuid-here')
  .eq('status', 'failed')
  .order('created_at', { ascending: false })
  .limit(10);

console.log('Failed webhooks:', failedWebhooks);
```

## Event Types

### Order Events
- `order.completed` - One-time purchase successful
- `order.refunded` - Refund processed

### Subscription Events
- `subscription.created` - New subscription started
- `subscription.renewed` - Recurring payment successful
- `subscription.updated` - Plan changed (upgrade/downgrade)
- `subscription.paused` - Subscription paused
- `subscription.resumed` - Subscription resumed from pause
- `subscription.cancelled` - Cancellation scheduled
- `subscription.expired` - Subscription ended
- `subscription.payment_failed` - Renewal payment failed
- `subscription.payment_recovered` - Failed payment recovered

## Payload Structure

All webhooks follow this structure:

```typescript
{
  id: string;                    // Unique event ID
  event: string;                 // Event type
  project_id: string;            // Project UUID
  timestamp: string;             // ISO 8601 timestamp
  data: {
    customer: {
      id: string;                // Customer external_id
      email: string;
      name?: string;
    };
    product?: {
      id: string;                // Product UUID
      name: string;
      type: 'subscription' | 'one_time' | 'credits';
      credits_amount?: number;
    };
    transaction?: {
      id: string;                // Transaction UUID
      amount_cents: number;
      currency: string;
      receipt_url: string;
    };
    subscription?: {
      id: string;                // Subscription UUID
      status: string;
      current_period_end: string;
      cancel_at_period_end: boolean;
    };
    metadata: Record<string, unknown>;
  }
}
```

## Webhook Signature Verification

Projects receiving webhooks should verify the signature:

```typescript
import crypto from 'crypto';

function verifyWebhookSignature(
  payload: any,
  signature: string,
  secret: string
): boolean {
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload))
    .digest('hex');

  // Use timing-safe comparison
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}

// Usage in Express
app.post('/api/webhooks/lemonpay', (req, res) => {
  const signature = req.headers['x-lemonpay-signature'];
  const payload = req.body;

  if (!verifyWebhookSignature(payload, signature, WEBHOOK_SECRET)) {
    return res.status(401).send('Invalid signature');
  }

  // Process webhook
  console.log('Received event:', payload.event);
  
  res.status(200).send('OK');
});
```

## Retry Schedule

Webhooks are retried with exponential backoff:

```
Attempt 1: Immediate
Attempt 2: +1 minute
Attempt 3: +2 minutes
Attempt 4: +4 minutes
Attempt 5: +8 minutes

After 5 failures: Marked as permanently failed
```

## Error Handling

### Retryable Errors (will retry)
- Network errors (DNS, connection refused, timeout)
- 5xx server errors
- 429 rate limit errors

### Non-Retryable Errors (fail immediately)
- 4xx client errors (except 429)
- Invalid webhook URL
- Signature verification failures

## Monitoring

### Health Check

```bash
curl http://localhost:3000/health
```

### Check Queue Depth (Redis CLI)

```bash
# Connect to Redis
redis-cli -u $REDIS_URL

# Check queue length
LLEN bull:webhook-delivery:waiting

# Check active jobs
LLEN bull:webhook-delivery:active

# Check failed jobs
LLEN bull:webhook-delivery:failed
```

## Troubleshooting

### Webhooks Not Being Delivered

1. **Check project configuration**
   ```typescript
   const { data: project } = await supabase
     .from('projects')
     .select('webhook_url, webhook_secret')
     .eq('id', projectId)
     .single();
   
   console.log('Webhook URL:', project.webhook_url);
   console.log('Has secret:', !!project.webhook_secret);
   ```

2. **Check queue status**
   ```bash
   redis-cli -u $REDIS_URL KEYS "bull:webhook-delivery:*"
   ```

3. **Check worker logs**
   ```bash
   pm2 logs lemonpay --lines 100
   ```

### High Failure Rate

1. **Test webhook endpoint manually**
   ```bash
   curl -X POST https://your-project.com/api/webhooks/lemonpay \
     -H "Content-Type: application/json" \
     -H "X-LemonPay-Signature: test" \
     -d '{"test": true}'
   ```

2. **Check signature verification** on receiving end

3. **Review recent failures**
   ```typescript
   const { data: failures } = await supabase
     .from('webhook_deliveries')
     .select('*')
     .eq('status', 'failed')
     .order('created_at', { ascending: false })
     .limit(20);
   
   failures.forEach(f => {
     console.log(`Event: ${f.event_type}`);
     console.log(`Error: ${f.last_error}`);
     console.log(`Status: ${f.last_status_code}`);
     console.log(`Attempts: ${f.attempts}/${f.max_attempts}`);
     console.log('---');
   });
   ```

## Best Practices

### 1. Handle Webhooks Idempotently
```typescript
// Store processed event IDs
const processedEvents = new Set();

app.post('/webhooks', (req, res) => {
  const eventId = req.body.id;
  
  if (processedEvents.has(eventId)) {
    return res.status(200).send('Already processed');
  }
  
  // Process event
  await processEvent(req.body);
  
  // Mark as processed
  processedEvents.add(eventId);
  
  res.status(200).send('OK');
});
```

### 2. Respond Quickly
```typescript
app.post('/webhooks', async (req, res) => {
  // Validate signature first
  if (!verifySignature(req.body, req.headers['x-lemonpay-signature'], SECRET)) {
    return res.status(401).send('Invalid signature');
  }
  
  // Acknowledge immediately
  res.status(200).send('OK');
  
  // Process asynchronously
  processEventAsync(req.body).catch(console.error);
});
```

### 3. Handle All Event Types
```typescript
const eventHandlers = {
  'order.completed': handleOrderCompleted,
  'subscription.created': handleSubscriptionCreated,
  'subscription.cancelled': handleSubscriptionCancelled,
  // ... etc
};

app.post('/webhooks', (req, res) => {
  const handler = eventHandlers[req.body.event];
  
  if (handler) {
    handler(req.body.data);
  } else {
    console.warn('Unhandled event:', req.body.event);
  }
  
  res.status(200).send('OK');
});
```

### 4. Log Everything
```typescript
app.post('/webhooks', (req, res) => {
  console.log({
    event: req.body.event,
    eventId: req.body.id,
    timestamp: new Date().toISOString()
  }, 'Webhook received');
  
  // ... handle webhook
});
```

## Testing

### Test Webhook Delivery Locally

Use ngrok or similar to expose your local server:

```bash
# Install ngrok
npm install -g ngrok

# Start your local server
npm run dev

# In another terminal, expose port 3000
ngrok http 3000

# Update project webhook_url to ngrok URL
# https://abc123.ngrok.io/api/webhooks/lemonpay
```

### Test Signature Verification

```typescript
import { createSignature } from './utils/signature.js';

const testPayload = { test: true, timestamp: Date.now() };
const signature = createSignature(testPayload, 'test-secret');

console.log('Signature:', signature);
// Use this to test your verification logic
```

## Additional Resources

- BullMQ Documentation: https://docs.bullmq.io/
- Redis Documentation: https://redis.io/docs/
- Webhooks Best Practices: https://webhook.site/
