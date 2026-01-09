# Products Setup Guide

This guide covers creating and configuring products in Lemon Squeezy and syncing them with LemonPay.

## Product Types

LemonPay supports three types of products:

| Type | Description | Use Case |
|------|-------------|----------|
| `one_time` | Single purchase | Lifetime licenses, one-time features |
| `subscription` | Recurring billing | Monthly/yearly plans |
| `credits` | Credit packs | Usage-based billing, API credits |

## Step 1: Create Products in Lemon Squeezy

### Creating a One-Time Product

1. Go to **Products** in your Lemon Squeezy dashboard
2. Click **New Product**
3. Configure:
   - **Name**: e.g., "Pro License"
   - **Description**: What the customer gets
   - **Pricing**: One-time payment amount
4. Click **Publish**

### Creating a Subscription Product

1. Go to **Products** > **New Product**
2. Select **Subscription** as the product type
3. Configure:
   - **Name**: e.g., "Pro Plan"
   - **Billing interval**: Monthly, Yearly, or both
   - **Price**: Amount per interval
   - **Trial**: Optional trial period
4. Click **Publish**

### Creating a Credit Pack

1. Go to **Products** > **New Product**
2. Configure:
   - **Name**: e.g., "100 Credits Pack"
   - **Pricing**: One-time payment
3. Note the variant ID for LemonPay configuration
4. Click **Publish**

## Step 2: Get Product and Variant IDs

Every product in Lemon Squeezy has:
- **Product ID**: The main product identifier
- **Variant ID**: Specific pricing/configuration (every product has at least one variant)

### Finding IDs in the Dashboard

1. Go to **Products** and click on your product
2. The URL shows the product ID: `https://app.lemonsqueezy.com/products/XXXXX`
3. Click on a variant to see the variant ID

### Finding IDs via API

```bash
curl -X GET https://your-lemonpay-domain.com/v1/products \
  -H "X-API-Key: lp_live_your_api_key"
```

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "prod_123",
      "ls_product_id": "123456",
      "name": "Pro Plan",
      "type": "subscription",
      "variants": [
        {
          "id": "var_456",
          "ls_variant_id": "789012",
          "name": "Monthly",
          "price_cents": 2900,
          "interval": "month"
        },
        {
          "id": "var_789",
          "ls_variant_id": "789013",
          "name": "Yearly",
          "price_cents": 29000,
          "interval": "year"
        }
      ]
    }
  ]
}
```

## Step 3: Register Products in LemonPay

Products are automatically synced when webhooks are received. However, you can also register them manually for advanced configuration.

### Register a Standard Product

```sql
INSERT INTO products (
  project_id,
  ls_product_id,
  ls_variant_id,
  name,
  type,
  is_active
) VALUES (
  'your_project_id',
  '123456',
  '789012',
  'Pro Plan Monthly',
  'subscription',
  true
);
```

### Register a Credit Pack

Credit packs require additional configuration to specify how many credits are granted:

```sql
INSERT INTO products (
  project_id,
  ls_product_id,
  ls_variant_id,
  name,
  type,
  is_credits_pack,
  credits_amount,
  is_active
) VALUES (
  'your_project_id',
  '234567',
  '890123',
  '100 Credits Pack',
  'one_time',
  true,
  100,
  true
);
```

### Register a Subscription with Credits

Subscriptions can also grant credits on each renewal:

```sql
INSERT INTO products (
  project_id,
  ls_product_id,
  ls_variant_id,
  name,
  type,
  credits_amount,  -- Credits granted per billing period
  is_active
) VALUES (
  'your_project_id',
  '345678',
  '901234',
  'Pro Plan with 500 Credits/month',
  'subscription',
  500,
  true
);
```

## Step 4: Create Checkouts for Products

### One-Time Purchase Checkout

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "789012",
    "customer_email": "user@example.com",
    "customer_external_id": "user_123",
    "success_url": "https://yourapp.com/purchase/success",
    "cancel_url": "https://yourapp.com/purchase/cancel"
  }'
```

### Subscription Checkout

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "789012",
    "customer_email": "user@example.com",
    "customer_external_id": "user_123",
    "success_url": "https://yourapp.com/subscribe/success",
    "cancel_url": "https://yourapp.com/subscribe/cancel",
    "custom_data": {
      "plan_name": "pro",
      "referral_code": "FRIEND20"
    }
  }'
```

### Credit Pack Checkout

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "890123",
    "customer_email": "user@example.com",
    "customer_external_id": "user_123",
    "success_url": "https://yourapp.com/credits/success",
    "cancel_url": "https://yourapp.com/credits/cancel"
  }'
```

## Product Variants

Variants allow different pricing options for the same product.

### Common Variant Patterns

#### Monthly vs Yearly Subscription

```
Product: Pro Plan
├── Variant: Monthly ($29/month)
└── Variant: Yearly ($290/year - save 17%)
```

#### Tiered Credit Packs

```
Product: API Credits
├── Variant: 100 Credits ($10)
├── Variant: 500 Credits ($40 - save 20%)
└── Variant: 1000 Credits ($70 - save 30%)
```

#### Feature Tiers

```
Product: SaaS Subscription
├── Variant: Starter ($19/month - 1 user)
├── Variant: Pro ($49/month - 5 users)
└── Variant: Enterprise ($149/month - unlimited)
```

### Configuring Variant Credits

Each variant can grant a different number of credits:

```sql
-- 100 Credits Pack - $10
INSERT INTO products (project_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '100001', '100 Credits', 'one_time', true, 100);

-- 500 Credits Pack - $40 (20% bonus)
INSERT INTO products (project_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '100002', '500 Credits', 'one_time', true, 500);

-- 1000 Credits Pack - $70 (30% bonus)
INSERT INTO products (project_id, ls_variant_id, name, type, is_credits_pack, credits_amount)
VALUES ('proj_1', '100003', '1000 Credits', 'one_time', true, 1000);
```

## Checkout Options

### Available Parameters

| Parameter | Required | Description |
|-----------|----------|-------------|
| `variant_id` | Yes | Lemon Squeezy variant ID |
| `customer_email` | Yes | Customer's email address |
| `customer_external_id` | Yes | Your internal user ID |
| `success_url` | No | Redirect URL after successful purchase |
| `cancel_url` | No | Redirect URL if checkout is cancelled |
| `custom_data` | No | Custom metadata (passed to webhooks) |
| `discount_code` | No | Pre-apply a discount code |
| `billing_address` | No | Pre-fill billing address |

### Pre-filling Customer Information

```bash
curl -X POST https://your-lemonpay-domain.com/v1/checkout \
  -H "X-API-Key: lp_live_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{
    "variant_id": "789012",
    "customer_email": "user@example.com",
    "customer_external_id": "user_123",
    "customer_name": "John Doe",
    "billing_address": {
      "country": "US",
      "zip": "90210"
    },
    "discount_code": "LAUNCH20",
    "custom_data": {
      "user_id": "user_123",
      "signup_source": "landing_page"
    }
  }'
```

## Handling Purchase Events

When a purchase completes, LemonPay:

1. **Receives webhook** from Lemon Squeezy
2. **Creates/updates customer** record
3. **Records transaction** in database
4. **Grants credits** (if applicable)
5. **Sends webhook** to your application
6. **Sends email** notification (if enabled)

### Webhook Payload for Purchase

```json
{
  "event": "order.completed",
  "data": {
    "order_id": "ord_123",
    "customer_id": "cust_456",
    "customer_external_id": "user_123",
    "product_id": "prod_789",
    "variant_id": "var_012",
    "amount_cents": 2900,
    "currency": "USD",
    "status": "paid",
    "custom_data": {
      "user_id": "user_123",
      "signup_source": "landing_page"
    }
  },
  "timestamp": "2024-01-15T10:30:00Z"
}
```

## Best Practices

### Product Naming

- Use clear, descriptive names
- Include the billing period for subscriptions (e.g., "Pro Plan Monthly")
- Include credit amounts for credit packs (e.g., "500 API Credits")

### Variant Organization

- Create yearly variants with discounts to encourage annual billing
- Use tiered credit packs with volume discounts
- Keep variant names consistent across products

### Custom Data

- Always include `customer_external_id` for user mapping
- Add relevant context for analytics (signup source, campaign, etc.)
- Avoid sensitive data in custom fields

### Testing

1. Use Lemon Squeezy test mode for development
2. Create test products with low prices
3. Use test card `4242 4242 4242 4242`
4. Verify webhook delivery for each product type

## Next Steps

- [Configure subscriptions](./subscriptions.md) for recurring billing
- [Set up credits](./credits-billing.md) for usage-based billing
- [Configure webhooks](./webhooks.md) in your application
