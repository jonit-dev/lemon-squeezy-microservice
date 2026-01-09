# Getting Started with LemonPay

This guide walks you through setting up Lemon Squeezy and connecting it to LemonPay for payment processing.

## Overview

LemonPay acts as a middleware between your SaaS application and Lemon Squeezy. It provides:
- Simplified API for checkout, subscriptions, and credits
- Webhook processing and forwarding
- Multi-tenant support for multiple projects
- Credit-based billing system

## Step 1: Set Up Your Lemon Squeezy Store

### Create a Lemon Squeezy Account

1. Go to [lemonsqueezy.com](https://lemonsqueezy.com) and sign up
2. Complete the onboarding to create your store
3. Add your business details and payout information

### Get Your API Credentials

1. Go to **Settings > API** in your Lemon Squeezy dashboard
2. Click **Create API Key**
3. Give it a name (e.g., "LemonPay Production")
4. Copy the API key - you'll need this for LemonPay

```
# Example API key format
eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9...
```

### Get Your Store ID

1. Go to **Settings > Stores** in your Lemon Squeezy dashboard
2. Click on your store
3. Copy the Store ID from the URL: `https://app.lemonsqueezy.com/stores/XXXXX`

## Step 2: Configure LemonPay

### Environment Variables

Set these environment variables for your LemonPay deployment:

```bash
# Lemon Squeezy Configuration
LS_API_KEY=your_lemon_squeezy_api_key
LS_STORE_ID=your_store_id
LS_WEBHOOK_SECRET=your_webhook_secret  # We'll create this next

# Database (PostgreSQL/Supabase)
DATABASE_URL=postgresql://...
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key

# Redis (for queues and rate limiting)
REDIS_URL=redis://localhost:6379

# Email (optional, for notifications)
RESEND_API_KEY=your_resend_api_key
DEFAULT_FROM_EMAIL=noreply@yourapp.com
```

### Create a Project

Projects in LemonPay represent your SaaS applications. Each project gets its own API key and webhook configuration.

In your database, create a project:

```sql
INSERT INTO projects (name, slug, webhook_url, webhook_secret, emails_enabled)
VALUES (
  'My SaaS App',
  'my-saas-app',
  'https://yourdomain.com/webhooks/lemonpay',
  'your_webhook_secret_here',
  true
);
```

### Generate an API Key

Generate an API key for your project:

```bash
# Using the LemonPay admin endpoint (if available)
# Or generate directly in the database

# The key format is: lp_live_<32-character-random-string>
# Store the hash in the database, not the plain key
```

You'll use this API key in the `X-API-Key` header for all requests.

## Step 3: Configure Lemon Squeezy Webhooks

Webhooks allow LemonPay to receive real-time events from Lemon Squeezy.

### Create a Webhook

1. Go to **Settings > Webhooks** in Lemon Squeezy
2. Click **Create Webhook**
3. Configure:
   - **URL**: `https://your-lemonpay-domain.com/webhooks/lemonsqueezy`
   - **Signing Secret**: Generate a strong secret (use this as `LS_WEBHOOK_SECRET`)
   - **Events**: Select the events you need:

#### Recommended Events

| Event | Description |
|-------|-------------|
| `order_created` | One-time purchase started |
| `order_refunded` | Purchase refunded |
| `subscription_created` | New subscription started |
| `subscription_updated` | Subscription changed |
| `subscription_cancelled` | Subscription cancelled |
| `subscription_resumed` | Subscription resumed after pause |
| `subscription_expired` | Subscription ended |
| `subscription_paused` | Subscription paused |
| `subscription_unpaused` | Subscription unpaused |
| `subscription_payment_success` | Recurring payment succeeded |
| `subscription_payment_failed` | Recurring payment failed |
| `subscription_payment_recovered` | Failed payment recovered |

4. Click **Save**

### Verify Webhook Configuration

Test that webhooks are working:

```bash
# Check LemonPay health endpoint
curl https://your-lemonpay-domain.com/health/ready

# Response should show:
{
  "status": "ready",
  "checks": {
    "database": "ok",
    "redis": "ok",
    "lemonsqueezy": "ok"
  }
}
```

## Step 4: Test the Connection

### List Products

Verify LemonPay can communicate with Lemon Squeezy:

```bash
curl -X GET https://your-lemonpay-domain.com/v1/products \
  -H "X-API-Key: lp_live_your_api_key"
```

If you have products in Lemon Squeezy, you'll see them listed.

### Create a Test Checkout

Create a checkout to test the full flow:

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "your_variant_id",
    "customer_email": "test@example.com",
    "customer_external_id": "user_123",
    "success_url": "https://yourapp.com/success",
    "cancel_url": "https://yourapp.com/cancel"
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "checkout_url": "https://yourstore.lemonsqueezy.com/checkout/...",
    "checkout_id": "abc123..."
  }
}
```

### Complete a Test Purchase

1. Open the `checkout_url` in your browser
2. Use Lemon Squeezy test card: `4242 4242 4242 4242`
3. Complete the purchase
4. Check that the webhook was received

```bash
# Check your LemonPay logs for webhook events
# Or query the transactions table
```

## Step 5: Integrate with Your Application

### Authentication

All API requests require the `X-API-Key` header:

```javascript
const response = await fetch('https://lemonpay.yourapp.com/v1/products', {
  headers: {
    'X-API-Key': process.env.LEMONPAY_API_KEY
  }
});
```

### Handle Webhooks

Configure your application to receive webhooks from LemonPay:

```javascript
// Express.js example
app.post('/webhooks/lemonpay', express.json(), (req, res) => {
  const signature = req.headers['x-webhook-signature'];

  // Verify signature
  const expectedSignature = crypto
    .createHmac('sha256', process.env.LEMONPAY_WEBHOOK_SECRET)
    .update(JSON.stringify(req.body))
    .digest('hex');

  if (signature !== expectedSignature) {
    return res.status(401).send('Invalid signature');
  }

  // Process event
  const { event, data } = req.body;

  switch (event) {
    case 'subscription.created':
      // Activate user's subscription
      break;
    case 'subscription.cancelled':
      // Handle cancellation
      break;
    case 'order.completed':
      // Grant purchased items
      break;
  }

  res.status(200).send('OK');
});
```

## Common Integration Patterns

### One-Time Purchases

```javascript
// Create checkout for one-time purchase
const checkout = await lemonpay.createCheckout({
  variant_id: 'variant_123',
  customer_email: user.email,
  customer_external_id: user.id
});

// Redirect user to checkout
window.location.href = checkout.checkout_url;
```

### Subscriptions

```javascript
// Create checkout for subscription
const checkout = await lemonpay.createCheckout({
  variant_id: 'subscription_variant_123',
  customer_email: user.email,
  customer_external_id: user.id
});

// Check subscription status
const subscriptions = await lemonpay.getSubscriptions({
  customer_external_id: user.id
});
```

### Credit-Based Billing

```javascript
// Check user's credit balance
const balance = await lemonpay.getCreditsBalance({
  customer_external_id: user.id
});

// Consume credits for usage
await lemonpay.consumeCredits({
  customer_external_id: user.id,
  amount: 10,
  description: 'API call'
});
```

## Troubleshooting

### Webhooks Not Received

1. Verify the webhook URL is accessible from the internet
2. Check the webhook secret matches in both Lemon Squeezy and LemonPay
3. Review LemonPay logs for signature verification errors
4. Ensure the correct events are selected in Lemon Squeezy

### API Key Invalid

1. Ensure the API key starts with `lp_live_` or `lp_test_`
2. Verify the key is active and not expired
3. Check the key belongs to the correct project

### Connection Errors

1. Run health checks: `GET /health/ready`
2. Verify environment variables are set correctly
3. Check database and Redis connectivity
4. Ensure Lemon Squeezy API key is valid

## Next Steps

- [Set up products](./products-setup.md) for your SaaS
- [Configure subscriptions](./subscriptions.md) for recurring billing
- [Implement credits](./credits-billing.md) for usage-based billing
- [Set up webhooks](./webhooks.md) in your application
