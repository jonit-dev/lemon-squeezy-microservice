# LemonPay Guides

This section contains step-by-step guides to help you integrate LemonPay with your SaaS application.

## Prerequisites

Before starting, ensure you have:
- A [Lemon Squeezy](https://lemonsqueezy.com) account with an active store
- Access to a deployed LemonPay instance (or running locally)
- Your project's API key from LemonPay

## Guides

### 1. [Getting Started](./getting-started.md)
Set up your Lemon Squeezy store and connect it to LemonPay. Covers:
- Creating your Lemon Squeezy store
- Configuring API keys and webhooks
- Setting up your first project in LemonPay
- Testing the connection

### 2. [Products Setup](./products-setup.md)
Configure products and variants for your SaaS. Covers:
- Creating products in Lemon Squeezy
- Syncing products to LemonPay
- Setting up credit packs
- Managing product variants

### 3. [Subscriptions](./subscriptions.md)
Implement recurring billing for your users. Covers:
- Creating subscription products
- Generating checkout links
- Managing subscription lifecycle (pause, resume, cancel, upgrade)
- Handling subscription webhooks

### 4. [Credits & Usage Billing](./credits-billing.md)
Implement credit-based or metered billing. Covers:
- Understanding the dual-pool credit system
- Granting credits on subscription/purchase
- Consuming credits for usage
- Reserving credits for in-flight operations
- Handling credit expiry

### 5. [Webhooks](./webhooks.md)
Receive real-time updates in your application. Covers:
- Configuring webhooks in LemonPay
- Handling webhook events
- Signature verification
- Retry handling and idempotency

## Quick Reference

| Task | Guide | Key Endpoints |
|------|-------|---------------|
| Accept one-time payments | [Getting Started](./getting-started.md) | `POST /v1/checkout` |
| Sell subscriptions | [Subscriptions](./subscriptions.md) | `POST /v1/checkout`, `/v1/subscriptions/*` |
| Sell credit packs | [Credits & Usage Billing](./credits-billing.md) | `POST /v1/checkout`, `/v1/credits/*` |
| Check customer credits | [Credits & Usage Billing](./credits-billing.md) | `GET /v1/credits/balance` |
| Deduct usage credits | [Credits & Usage Billing](./credits-billing.md) | `POST /v1/credits/consume` |
| Get subscription status | [Subscriptions](./subscriptions.md) | `GET /v1/subscriptions` |
| Receive payment events | [Webhooks](./webhooks.md) | Configure webhook URL |

## Architecture Overview

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│  Your SaaS App  │────▶│    LemonPay     │────▶│ Lemon Squeezy   │
└─────────────────┘     └─────────────────┘     └─────────────────┘
        ▲                       │
        │                       │
        └───── Webhooks ────────┘
```

1. **Your SaaS App** calls LemonPay API to create checkouts, manage subscriptions, and track credits
2. **LemonPay** handles all Lemon Squeezy API communication and stores transaction data
3. **Lemon Squeezy** processes payments and sends webhooks to LemonPay
4. **LemonPay** forwards relevant events to your application via webhooks

## Need Help?

- Check the [API Reference](../systems/api-overview.md) for detailed endpoint documentation
- Review [System Architecture](../system-architecture.md) for technical deep-dives
- See [Development Guide](../DEVELOPMENT.md) for local setup and testing
