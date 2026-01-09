# Subscriptions Guide

This guide covers implementing recurring billing with LemonPay and Lemon Squeezy.

## Overview

LemonPay provides a complete subscription lifecycle management system:

- Create subscription checkouts
- Track subscription status
- Pause, resume, and cancel subscriptions
- Change/upgrade plans
- Handle failed payments
- Grant credits on renewal

## Subscription Lifecycle

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Created   │────▶│   Active    │────▶│  Cancelled  │
└─────────────┘     └─────────────┘     └─────────────┘
                          │                    │
                          ▼                    ▼
                    ┌─────────────┐     ┌─────────────┐
                    │   Paused    │     │   Expired   │
                    └─────────────┘     └─────────────┘
                          │
                          ▼
                    ┌─────────────┐
                    │   Resumed   │────▶ Active
                    └─────────────┘
```

### Subscription Statuses

| Status | Description |
|--------|-------------|
| `active` | Subscription is active and billing normally |
| `trialing` | In trial period, not yet billed |
| `paused` | Temporarily paused, not billing |
| `past_due` | Payment failed, in grace period |
| `cancelled` | Cancelled, will expire at period end |
| `expired` | Subscription has ended |

## Creating Subscriptions

### Step 1: Create a Checkout

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "subscription_variant_id",
    "customer_email": "user@example.com",
    "customer_external_id": "user_123",
    "success_url": "https://yourapp.com/subscribe/success?session={checkout_id}",
    "cancel_url": "https://yourapp.com/subscribe/cancel"
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "checkout_url": "https://yourstore.lemonsqueezy.com/checkout/...",
    "checkout_id": "chk_abc123"
  }
}
```

### Step 2: Redirect to Checkout

```javascript
// Redirect user to Lemon Squeezy checkout
window.location.href = checkoutResponse.data.checkout_url;
```

### Step 3: Handle Webhook

When the subscription is created, LemonPay:
1. Receives `subscription_created` webhook from Lemon Squeezy
2. Creates subscription record in database
3. Grants initial credits (if configured)
4. Forwards webhook to your application

```json
{
  "event": "subscription.created",
  "data": {
    "subscription_id": "sub_123",
    "customer_id": "cust_456",
    "customer_external_id": "user_123",
    "product_id": "prod_789",
    "variant_id": "var_012",
    "status": "active",
    "current_period_start": "2024-01-15T00:00:00Z",
    "current_period_end": "2024-02-15T00:00:00Z",
    "billing_anchor": 15,
    "renews_at": "2024-02-15T00:00:00Z"
  }
}
```

## Querying Subscriptions

### Get Customer's Subscriptions

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/subscriptions?customer_external_id=user_123" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "sub_123",
      "ls_subscription_id": "456789",
      "customer_id": "cust_456",
      "customer_external_id": "user_123",
      "product_name": "Pro Plan",
      "variant_name": "Monthly",
      "status": "active",
      "current_period_start": "2024-01-15T00:00:00Z",
      "current_period_end": "2024-02-15T00:00:00Z",
      "renews_at": "2024-02-15T00:00:00Z",
      "cancelled_at": null,
      "ends_at": null,
      "created_at": "2024-01-15T10:30:00Z"
    }
  ]
}
```

### Get Single Subscription

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/subscriptions/sub_123" \
  -H "X-API-Key: lp_live_your_api_key"
```

### Filter by Status

```bash
# Get only active subscriptions
curl -X GET "https://your-lemonpay-domain.com/v1/subscriptions?customer_external_id=user_123&status=active" \
  -H "X-API-Key: lp_live_your_api_key"
```

## Managing Subscriptions

### Cancel a Subscription

Cancel at period end (recommended):

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/cancel" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "immediately": false
  }'
```

Cancel immediately:

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/cancel" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "immediately": true
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "sub_123",
    "status": "cancelled",
    "cancelled_at": "2024-01-20T15:30:00Z",
    "ends_at": "2024-02-15T00:00:00Z"
  }
}
```

### Resume a Cancelled Subscription

If cancelled but not yet expired:

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/resume" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "sub_123",
    "status": "active",
    "cancelled_at": null,
    "ends_at": null
  }
}
```

### Pause a Subscription

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/pause" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "mode": "void",
    "resumes_at": "2024-03-01T00:00:00Z"
  }'
```

Pause modes:
- `void`: No billing during pause, extend subscription by pause duration
- `free`: No billing during pause, resume at original date

### Unpause a Subscription

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/unpause" \
  -H "X-API-Key: lp_live_your_api_key"
```

### Change Plan (Upgrade/Downgrade)

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/subscriptions/sub_123/change-plan" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "new_variant_id",
    "proration": "immediate"
  }'
```

Proration options:
- `immediate`: Charge/credit difference immediately
- `next_billing`: Apply change at next billing date

## Subscription with Credits

### Configure Credits per Plan

Set up your subscription product to grant credits:

```sql
UPDATE products
SET credits_amount = 1000
WHERE ls_variant_id = 'pro_monthly_variant_id';
```

### Credit Grant Flow

1. **On Subscription Create**: Credits granted to subscription pool
2. **On Renewal**: Fresh credits added, old expired credits removed
3. **On Cancel**: Subscription credits marked for expiry at period end

### Check Credits Balance

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/credits/balance?customer_external_id=user_123" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "subscription_credits": 850,
    "purchased_credits": 200,
    "total_available": 1050,
    "total_reserved": 0
  }
}
```

## Handling Subscription Events

### Required Webhook Events

Configure these in Lemon Squeezy:

| Event | When | Your Action |
|-------|------|-------------|
| `subscription_created` | New subscription | Activate user features |
| `subscription_updated` | Plan changed | Update user tier |
| `subscription_cancelled` | User cancelled | Show cancellation notice |
| `subscription_expired` | Subscription ended | Revoke access |
| `subscription_paused` | User paused | Limit features |
| `subscription_resumed` | User resumed | Restore features |
| `subscription_payment_failed` | Payment failed | Show payment update prompt |
| `subscription_payment_recovered` | Payment succeeded | Clear payment warnings |

### Example Webhook Handler

```javascript
app.post('/webhooks/lemonpay', async (req, res) => {
  const { event, data } = req.body;

  switch (event) {
    case 'subscription.created':
      await activateSubscription(data.customer_external_id, {
        plan: data.variant_name,
        expiresAt: data.current_period_end
      });
      break;

    case 'subscription.cancelled':
      await markSubscriptionCancelled(data.customer_external_id, {
        endsAt: data.ends_at
      });
      // Show "Your subscription will end on {date}" message
      break;

    case 'subscription.expired':
      await deactivateSubscription(data.customer_external_id);
      // Downgrade to free tier
      break;

    case 'subscription.payment_failed':
      await notifyPaymentFailed(data.customer_external_id);
      // Show "Update payment method" banner
      break;

    case 'subscription.renewed':
      await refreshSubscription(data.customer_external_id, {
        expiresAt: data.current_period_end
      });
      // Credits are automatically granted by LemonPay
      break;
  }

  res.status(200).send('OK');
});
```

## Customer Portal

Let users manage their own subscriptions:

### Get Portal URL

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/customers/user_123/portal" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "portal_url": "https://yourstore.lemonsqueezy.com/billing?..."
  }
}
```

### Portal Features

The Lemon Squeezy customer portal allows users to:
- View subscription details
- Update payment method
- View billing history
- Download invoices
- Cancel subscription

## Common Patterns

### Check Subscription Status in Your App

```javascript
async function hasActiveSubscription(userId) {
  const response = await fetch(
    `${LEMONPAY_URL}/v1/subscriptions?customer_external_id=${userId}&status=active`,
    { headers: { 'X-API-Key': LEMONPAY_API_KEY } }
  );
  const { data } = await response.json();
  return data.length > 0;
}
```

### Get Current Plan

```javascript
async function getCurrentPlan(userId) {
  const response = await fetch(
    `${LEMONPAY_URL}/v1/subscriptions?customer_external_id=${userId}`,
    { headers: { 'X-API-Key': LEMONPAY_API_KEY } }
  );
  const { data } = await response.json();

  const active = data.find(s => s.status === 'active' || s.status === 'trialing');
  return active ? active.variant_name : 'free';
}
```

### Handle Trial Expiration

```javascript
async function checkTrialStatus(userId) {
  const response = await fetch(
    `${LEMONPAY_URL}/v1/subscriptions?customer_external_id=${userId}&status=trialing`,
    { headers: { 'X-API-Key': LEMONPAY_API_KEY } }
  );
  const { data } = await response.json();

  if (data.length > 0) {
    const trialEnd = new Date(data[0].current_period_end);
    const daysLeft = Math.ceil((trialEnd - new Date()) / (1000 * 60 * 60 * 24));
    return { inTrial: true, daysLeft };
  }

  return { inTrial: false };
}
```

## Best Practices

### Grace Periods

- Allow 3-7 days grace period for failed payments before revoking access
- Show clear messaging about payment issues
- Make it easy to update payment method

### Cancellation Flow

- Ask for cancellation reason (optional)
- Offer alternatives (pause, downgrade)
- Clearly communicate when access ends
- Allow easy resubscription

### Plan Changes

- Show prorated costs before confirming
- Apply upgrades immediately
- Consider applying downgrades at period end
- Adjust credits proportionally

### Testing

1. Use Lemon Squeezy test mode
2. Create short billing intervals (daily) for testing
3. Test all status transitions
4. Verify webhook handling for each event
5. Test failed payment recovery flow

## Troubleshooting

### Subscription Not Created

1. Verify checkout completed successfully
2. Check webhook logs for `subscription_created` event
3. Verify customer mapping (`customer_external_id`)

### Status Not Updating

1. Check webhook configuration in Lemon Squeezy
2. Verify webhook secret matches
3. Check LemonPay logs for processing errors

### Credits Not Granted

1. Verify product has `credits_amount` configured
2. Check `subscription.created` and `subscription.renewed` events
3. Query credit transactions for the customer

## Next Steps

- [Set up credit billing](./credits-billing.md) for usage-based features
- [Configure webhooks](./webhooks.md) in your application
- Review [System Architecture](../system-architecture.md) for technical details
