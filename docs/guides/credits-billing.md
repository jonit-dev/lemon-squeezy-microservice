# Credits & Usage Billing Guide

This guide covers implementing credit-based billing for usage-based features like API calls, AI generations, storage, etc.

## Overview

LemonPay implements a **dual-pool credit system**:

| Pool Type | Source | Expiration | Priority |
|-----------|--------|------------|----------|
| **Subscription Credits** | Granted on subscription create/renewal | May expire at billing period end | Consumed first |
| **Purchased Credits** | Bought via credit packs | Never expire | Consumed second |

This design ensures subscription credits are used before they expire while purchased credits remain available indefinitely.

## Credit Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                         Credit Sources                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  Subscription          Credit Pack           Admin Grant        │
│  Create/Renew          Purchase              (Manual)           │
│       │                    │                     │              │
│       ▼                    ▼                     ▼              │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐         │
│  │Subscription │    │  Purchased  │    │   Either    │         │
│  │   Pool      │    │    Pool     │    │    Pool     │         │
│  │ (Expires)   │    │(No Expiry)  │    │             │         │
│  └─────────────┘    └─────────────┘    └─────────────┘         │
│         │                  │                                    │
│         └────────┬─────────┘                                    │
│                  ▼                                              │
│         ┌─────────────┐                                         │
│         │   Consume   │◀── API calls, generations, etc.        │
│         │  (Priority) │                                         │
│         └─────────────┘                                         │
│                  │                                              │
│    1. Subscription credits first (oldest expiry)                │
│    2. Purchased credits second                                  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Setting Up Credits

### Step 1: Configure Subscription Credits

Set `credits_amount` on your subscription product:

```sql
-- Pro Plan: 1000 credits per month
UPDATE products
SET credits_amount = 1000
WHERE ls_variant_id = 'pro_monthly_variant';

-- Enterprise Plan: 10000 credits per month
UPDATE products
SET credits_amount = 10000
WHERE ls_variant_id = 'enterprise_monthly_variant';
```

### Step 2: Create Credit Pack Products

In Lemon Squeezy, create one-time products for credit packs.

Then register in LemonPay:

```sql
-- 100 Credits - $10
INSERT INTO products (project_id, ls_product_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '123', '456', '100 Credits', 'one_time', true, 100);

-- 500 Credits - $40 (20% bonus)
INSERT INTO products (project_id, ls_product_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '123', '457', '500 Credits', 'one_time', true, 500);

-- 2000 Credits - $120 (40% bonus)
INSERT INTO products (project_id, ls_product_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '123', '458', '2000 Credits', 'one_time', true, 2000);
```

## Credit Operations

### Check Balance

Get a customer's current credit balance:

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/credits/balance?customer_external_id=user_123" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "customer_id": "cust_456",
    "subscription_credits": 850,
    "purchased_credits": 200,
    "total_available": 1050,
    "total_reserved": 50,
    "effective_available": 1000
  }
}
```

| Field | Description |
|-------|-------------|
| `subscription_credits` | Credits from active subscriptions |
| `purchased_credits` | Credits from one-time purchases |
| `total_available` | Sum of both pools |
| `total_reserved` | Credits reserved for in-flight operations |
| `effective_available` | Credits that can be consumed now |

### Consume Credits

Deduct credits for usage:

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/credits/consume" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_external_id": "user_123",
    "amount": 10,
    "description": "API call - image generation",
    "idempotency_key": "gen_abc123"
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "consumed": 10,
    "remaining_balance": {
      "subscription_credits": 840,
      "purchased_credits": 200,
      "total_available": 1040
    },
    "transaction_id": "txn_789"
  }
}
```

### Consume with Insufficient Credits

If insufficient credits:

```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_CREDITS",
    "message": "Insufficient credits. Required: 100, Available: 50"
  }
}
```

Handle this in your application:

```javascript
async function generateImage(userId, prompt) {
  const CREDITS_REQUIRED = 10;

  const consumeResult = await lemonpay.consumeCredits({
    customer_external_id: userId,
    amount: CREDITS_REQUIRED,
    description: `Image generation: ${prompt.substring(0, 50)}`,
    idempotency_key: `gen_${generateId()}`
  });

  if (!consumeResult.success) {
    if (consumeResult.error.code === 'INSUFFICIENT_CREDITS') {
      throw new InsufficientCreditsError(
        'Not enough credits. Please purchase more or upgrade your plan.'
      );
    }
    throw new Error(consumeResult.error.message);
  }

  // Proceed with generation
  return await aiService.generateImage(prompt);
}
```

## Reserve and Release Pattern

For long-running operations, use reserve/release to prevent overselling:

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Reserve   │────▶│  Operation  │────▶│   Release   │
│  (Lock)     │     │  (Running)  │     │ or Consume  │
└─────────────┘     └─────────────┘     └─────────────┘
```

### Reserve Credits

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/credits/reserve" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_external_id": "user_123",
    "amount": 50,
    "description": "Video rendering job",
    "idempotency_key": "job_xyz789"
  }'
```

Response:

```json
{
  "success": true,
  "data": {
    "reservation_id": "res_123",
    "amount": 50,
    "expires_at": "2024-01-15T11:30:00Z"
  }
}
```

### Release Reserved Credits

If operation fails or is cancelled:

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/credits/release" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "reservation_id": "res_123"
  }'
```

### Consume Reserved Credits

If operation succeeds:

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/credits/consume" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_external_id": "user_123",
    "reservation_id": "res_123",
    "amount": 45,
    "description": "Video rendered (45s)"
  }'
```

If actual usage (45) is less than reserved (50), excess is released automatically.

### Complete Example

```javascript
async function renderVideo(userId, videoConfig) {
  const ESTIMATED_CREDITS = 50;

  // Step 1: Reserve credits
  const reservation = await lemonpay.reserveCredits({
    customer_external_id: userId,
    amount: ESTIMATED_CREDITS,
    description: 'Video rendering job',
    idempotency_key: `render_${videoConfig.id}`
  });

  if (!reservation.success) {
    throw new InsufficientCreditsError('Not enough credits for video rendering');
  }

  try {
    // Step 2: Perform operation
    const result = await videoService.render(videoConfig);
    const actualCredits = Math.ceil(result.durationSeconds);

    // Step 3: Consume actual credits used
    await lemonpay.consumeCredits({
      customer_external_id: userId,
      reservation_id: reservation.data.reservation_id,
      amount: actualCredits,
      description: `Video rendered (${result.durationSeconds}s)`
    });

    return result;
  } catch (error) {
    // Step 3 (failure): Release reserved credits
    await lemonpay.releaseCredits({
      reservation_id: reservation.data.reservation_id
    });
    throw error;
  }
}
```

## Admin Credit Grants

Grant credits manually (for support, promotions, etc.):

```bash
curl -X POST "https://your-lemonpay-domain.com/v1/credits/grant" \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_external_id": "user_123",
    "amount": 100,
    "pool_type": "purchased",
    "description": "Compensation for service outage",
    "idempotency_key": "grant_support_123"
  }'
```

Options:
- `pool_type`: `subscription` (may expire) or `purchased` (never expires)
- Use `purchased` for promotional credits that shouldn't expire

## View Credit Pools

Get detailed breakdown of credit pools:

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/credits/pools?customer_external_id=user_123" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "pools": [
      {
        "id": "pool_1",
        "pool_type": "subscription",
        "source": "Pro Plan Monthly",
        "total_credits": 1000,
        "used_credits": 150,
        "available_credits": 850,
        "expires_at": "2024-02-15T00:00:00Z",
        "created_at": "2024-01-15T00:00:00Z"
      },
      {
        "id": "pool_2",
        "pool_type": "purchased",
        "source": "500 Credits Pack",
        "total_credits": 500,
        "used_credits": 300,
        "available_credits": 200,
        "expires_at": null,
        "created_at": "2024-01-10T00:00:00Z"
      }
    ]
  }
}
```

## Credit Transaction History

View credit audit log:

```bash
curl -X GET "https://your-lemonpay-domain.com/v1/credits/transactions?customer_external_id=user_123&limit=20" \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": {
    "transactions": [
      {
        "id": "txn_1",
        "type": "consume",
        "amount": -10,
        "balance_after": 1040,
        "description": "API call - image generation",
        "source": "api",
        "created_at": "2024-01-15T14:30:00Z"
      },
      {
        "id": "txn_2",
        "type": "grant",
        "amount": 1000,
        "balance_after": 1050,
        "description": "Pro Plan Monthly - subscription renewal",
        "source": "subscription",
        "created_at": "2024-01-15T00:00:00Z"
      }
    ],
    "pagination": {
      "total": 156,
      "limit": 20,
      "offset": 0,
      "has_more": true
    }
  }
}
```

## Credit Expiry

### How Expiry Works

1. **Subscription credits** may expire when the billing period ends
2. When subscription renews, old pool expires and new pool is created
3. When subscription cancels, credits expire at `ends_at` date
4. **Purchased credits** never expire

### Expiry Warning Emails

LemonPay can send warning emails before credits expire:

```sql
-- Configure in projects table
UPDATE projects
SET
  emails_enabled = true,
  credit_expiry_warning_days = 7  -- Warn 7 days before expiry
WHERE id = 'your_project_id';
```

### Handling Expiry in Your App

```javascript
// Check for expiring credits
async function checkExpiringCredits(userId) {
  const pools = await lemonpay.getCreditPools({
    customer_external_id: userId
  });

  const expiringPools = pools.data.pools.filter(pool => {
    if (!pool.expires_at) return false;
    const expiresAt = new Date(pool.expires_at);
    const daysUntilExpiry = (expiresAt - new Date()) / (1000 * 60 * 60 * 24);
    return daysUntilExpiry <= 7 && pool.available_credits > 0;
  });

  if (expiringPools.length > 0) {
    const totalExpiring = expiringPools.reduce(
      (sum, pool) => sum + pool.available_credits, 0
    );
    return {
      hasExpiring: true,
      amount: totalExpiring,
      expiresAt: expiringPools[0].expires_at
    };
  }

  return { hasExpiring: false };
}
```

## Common Integration Patterns

### Check Before Action

```javascript
async function canPerformAction(userId, creditsRequired) {
  const balance = await lemonpay.getCreditsBalance({
    customer_external_id: userId
  });

  return balance.data.effective_available >= creditsRequired;
}

// Usage
if (await canPerformAction(userId, 10)) {
  await performAction();
} else {
  showUpgradePrompt();
}
```

### Usage Metering

```javascript
// Track usage and consume credits periodically
class UsageMeter {
  constructor(userId) {
    this.userId = userId;
    this.pendingUsage = 0;
    this.flushInterval = setInterval(() => this.flush(), 60000);
  }

  track(credits) {
    this.pendingUsage += credits;
  }

  async flush() {
    if (this.pendingUsage === 0) return;

    const amount = this.pendingUsage;
    this.pendingUsage = 0;

    await lemonpay.consumeCredits({
      customer_external_id: this.userId,
      amount,
      description: `Metered usage: ${amount} credits`,
      idempotency_key: `meter_${this.userId}_${Date.now()}`
    });
  }
}
```

### Display Credits in UI

```javascript
// React component example
function CreditsDisplay({ userId }) {
  const [balance, setBalance] = useState(null);

  useEffect(() => {
    async function fetchBalance() {
      const response = await fetch(
        `/api/credits/balance?userId=${userId}`
      );
      setBalance(await response.json());
    }
    fetchBalance();
  }, [userId]);

  if (!balance) return <Spinner />;

  return (
    <div className="credits-display">
      <span className="credits-count">
        {balance.total_available.toLocaleString()} credits
      </span>
      {balance.subscription_credits > 0 && (
        <span className="credits-note">
          ({balance.subscription_credits} renew monthly)
        </span>
      )}
    </div>
  );
}
```

## Idempotency

Always use idempotency keys for credit operations to prevent double-charging:

```javascript
// Good: Unique key per operation
await lemonpay.consumeCredits({
  customer_external_id: userId,
  amount: 10,
  description: 'Image generation',
  idempotency_key: `gen_${imageId}`  // Tied to specific generation
});

// Bad: No idempotency key
await lemonpay.consumeCredits({
  customer_external_id: userId,
  amount: 10,
  description: 'Image generation'
  // Missing idempotency_key - could double-charge on retry!
});
```

If you retry with the same idempotency key, LemonPay returns the original result without charging again.

## Best Practices

### Credit Pricing

- Align credits with perceived value (1 credit = 1 action is easy to understand)
- Offer volume discounts on credit packs (20-40% for larger packs)
- Include generous credits with subscriptions

### Transparency

- Show credit balance prominently in your UI
- Display credit cost before actions
- Provide usage history/analytics

### Error Handling

- Always handle `INSUFFICIENT_CREDITS` gracefully
- Offer easy paths to purchase more credits
- Consider grace periods for subscription renewals

### Testing

1. Test credit grants on subscription/purchase
2. Test consumption priority (subscription first)
3. Test reservation flow completely
4. Test expiry handling
5. Verify idempotency protection

## Troubleshooting

### Credits Not Granted

1. Verify product has `credits_amount` set
2. Check webhook processing for `order.completed` or `subscription.created`
3. Verify customer mapping

### Wrong Credits Consumed

1. Check consumption priority (subscription → purchased)
2. Verify pool expiry dates
3. Review credit transaction log

### Reservation Stuck

1. Check reservation expiry (default: 1 hour)
2. Expired reservations are auto-released
3. Use explicit release for failed operations

## Next Steps

- [Configure webhooks](./webhooks.md) for real-time updates
- Review [Credits System](../systems/credits-system.md) for technical details
- See [API Reference](../systems/api-overview.md) for all endpoints
