# LemonPay - Centralized Payment Microservice

A production-ready Node.js microservice for managing Lemon Squeezy payments across multiple SaaS projects. Handles checkout creation, subscription management, webhook processing, and email notifications.

## Features

- **Multi-tenant Architecture**: Manage multiple projects from a single Lemon Squeezy store
- **Checkout API**: Create Lemon Squeezy checkout URLs with custom metadata
- **Subscription Management**: Cancel, pause, resume, and change subscription plans
- **Webhook Router**: Automatic webhook forwarding to project-specific endpoints with retry logic
- **Email Notifications**: Transactional emails via Resend for payment events
- **Refund Processing**: Full and partial refund support
- **API Key Authentication**: Secure API access per project
- **Health Checks**: Comprehensive health and readiness endpoints
- **Docker Support**: Production-ready multi-stage Dockerfile
- **CI/CD**: GitHub Actions workflow for automated testing

## Tech Stack

- **Runtime**: Node.js 20 LTS
- **Framework**: Fastify
- **Language**: TypeScript
- **Database**: Supabase (PostgreSQL)
- **Job Queue**: BullMQ + Redis
- **Email**: Resend
- **Validation**: Zod
- **Testing**: Vitest
- **Deployment**: Railway (or any VPS)

## Quick Start

### Prerequisites

- Node.js 20+
- PostgreSQL (or Supabase account)
- Redis (local or Railway)
- Lemon Squeezy account
- Resend account (for emails)

### Installation

```bash
# Clone the repository
git clone https://github.com/your-username/lemon-squeezy-microservice.git
cd lemon-squeezy-microservice

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env
# Edit .env with your credentials

# Run database migrations
npm run db:migrate

# Start development server
npm run dev
```

### Environment Variables

Create a `.env` file with the following variables:

```bash
# Required
NODE_ENV=development
DATABASE_URL=postgresql://user:password@localhost:5432/lemonpay
REDIS_URL=redis://localhost:6379
LS_API_KEY=your_lemon_squeezy_api_key
LS_WEBHOOK_SECRET=your_webhook_signing_secret
LS_STORE_ID=your_store_id
RESEND_API_KEY=re_your_resend_api_key
ADMIN_API_KEY=your_admin_api_key_for_internal_operations

# Optional
LOG_LEVEL=info
PORT=3000
DEFAULT_FROM_EMAIL=billing@yourdomain.com
```

### Development

```bash
# Start development server with hot reload
npm run dev

# Run TypeScript type checking
npm run typecheck

# Run linter
npm run lint

# Run tests
npm run test

# Run tests with UI
npm run test:ui

# Run tests with coverage
npm run test:coverage

# Build for production
npm run build

# Start production server
npm start
```

## API Documentation

### Authentication

All API requests require authentication via the `X-API-Key` header:

```http
X-API-Key: lp_live_xxxxxxxxxxxxxxxxxxxx
```

### Base URL

- Production: `https://your-domain.com`
- Development: `http://localhost:3000`

### Endpoints

#### Health Checks

```http
GET /health
```

Basic liveness check.

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:00:00Z",
  "uptime": 1234.56,
  "environment": "production"
}
```

```http
GET /health/ready
```

Readiness check with dependency status.

**Response:**
```json
{
  "status": "ready",
  "timestamp": "2024-01-15T10:00:00Z",
  "checks": {
    "database": true,
    "redis": true,
    "lemonSqueezy": true
  }
}
```

#### Create Checkout

```http
POST /v1/checkout
```

Create a Lemon Squeezy checkout session.

**Request Body:**
```json
{
  "product_id": "uuid",
  "customer_email": "user@example.com",
  "customer_id": "external-user-123",
  "customer_name": "John Doe",
  "success_url": "https://app.com/success?session={checkout_id}",
  "cancel_url": "https://app.com/cancel",
  "discount_code": "LAUNCH20",
  "custom_price": 1999,
  "quantity": 1,
  "metadata": {
    "user_id": "abc123",
    "plan": "pro"
  }
}
```

**Response:**
```json
{
  "checkout_id": "uuid",
  "checkout_url": "https://app.lemonsqueezy.com/checkout/...",
  "expires_at": "2024-01-15T12:00:00Z"
}
```

#### Get Customer

```http
GET /v1/customers/:external_id
```

Retrieve or create a customer by external ID.

**Response:**
```json
{
  "id": "uuid",
  "external_id": "your-user-123",
  "email": "user@example.com",
  "name": "John Doe",
  "ls_customer_id": "ls_cust_xxx",
  "subscriptions": [...],
  "transactions": [...]
}
```

#### List Subscriptions

```http
GET /v1/subscriptions?customer_id=xxx&status=active
```

List subscriptions with optional filters.

**Response:**
```json
{
  "subscriptions": [
    {
      "id": "uuid",
      "customer_id": "external-user-123",
      "ls_subscription_id": "ls_sub_xxx",
      "product": { "id": "uuid", "name": "Pro Plan" },
      "status": "active",
      "current_period_start": "2024-01-15T00:00:00Z",
      "current_period_end": "2024-02-15T00:00:00Z",
      "cancel_at_period_end": false
    }
  ],
  "pagination": {
    "total": 1,
    "page": 1,
    "per_page": 20
  }
}
```

#### Cancel Subscription

```http
POST /v1/subscriptions/:id/cancel
```

Cancel a subscription.

**Request Body:**
```json
{
  "immediately": false
}
```

**Response:**
```json
{
  "id": "uuid",
  "status": "active",
  "cancel_at_period_end": true,
  "ends_at": "2024-02-15T00:00:00Z"
}
```

#### Resume Subscription

```http
POST /v1/subscriptions/:id/resume
```

Resume a cancelled subscription.

**Response:**
```json
{
  "id": "uuid",
  "status": "active",
  "cancel_at_period_end": false
}
```

#### Change Subscription Plan

```http
POST /v1/subscriptions/:id/change
```

Upgrade or downgrade subscription.

**Request Body:**
```json
{
  "new_product_id": "uuid",
  "proration": "immediate"
}
```

**Response:**
```json
{
  "id": "uuid",
  "old_product": { "id": "uuid", "name": "Starter" },
  "new_product": { "id": "uuid", "name": "Pro" },
  "effective_at": "2024-01-15T00:00:00Z",
  "proration_amount_cents": -500
}
```

#### List Transactions

```http
GET /v1/transactions?customer_id=xxx&status=completed
```

List transactions with optional filters.

**Response:**
```json
{
  "transactions": [
    {
      "id": "uuid",
      "customer_id": "external-user-123",
      "product": { "id": "uuid", "name": "100 Credits" },
      "amount_cents": 999,
      "refunded_amount_cents": 0,
      "currency": "USD",
      "status": "completed",
      "receipt_url": "https://app.lemonsqueezy.com/...",
      "created_at": "2024-01-10T10:00:00Z"
    }
  ],
  "pagination": { "total": 50, "page": 1, "per_page": 20 }
}
```

#### Refund Transaction

```http
POST /v1/transactions/:id/refund
```

Issue a refund.

**Request Body:**
```json
{
  "amount_cents": 500,
  "reason": "customer_request"
}
```

**Response:**
```json
{
  "id": "uuid",
  "status": "refunded",
  "original_amount_cents": 999,
  "refunded_amount_cents": 500,
  "refunded_at": "2024-01-15T10:00:00Z"
}
```

#### List Products

```http
GET /v1/products
```

List products for the authenticated project.

**Response:**
```json
{
  "products": [
    {
      "id": "uuid",
      "name": "Pro Monthly",
      "type": "subscription",
      "ls_product_id": "123456",
      "ls_variant_id": "789012",
      "credits_amount": null,
      "is_active": true
    }
  ]
}
```

## Webhook Events

LemonPay forwards Lemon Squeezy events to your project's configured webhook URL.

### Signature Verification

```typescript
const crypto = require('crypto');
const signature = crypto
  .createHmac('sha256', project.webhook_secret)
  .update(JSON.stringify(payload))
  .digest('hex');

// Compare with X-LemonPay-Signature header
```

### Event Types

| Event | Trigger | Key Data |
|-------|---------|----------|
| `order.completed` | One-time purchase successful | transaction, product |
| `order.refunded` | Refund processed | transaction, refunded_amount |
| `subscription.created` | New subscription started | subscription, product |
| `subscription.renewed` | Recurring payment successful | subscription, transaction |
| `subscription.updated` | Plan changed | subscription, products |
| `subscription.paused` | Subscription paused | subscription, resumes_at |
| `subscription.resumed` | Subscription resumed | subscription |
| `subscription.cancelled` | Cancellation scheduled | subscription, ends_at |
| `subscription.expired` | Subscription ended | subscription |
| `subscription.payment_failed` | Renewal payment failed | subscription, retry_at |

### Webhook Payload

```json
{
  "id": "evt_uuid",
  "event": "order.completed",
  "project_id": "uuid",
  "timestamp": "2024-01-15T10:00:00Z",
  "data": {
    "customer": {
      "id": "uuid",
      "external_id": "your-user-123",
      "email": "user@example.com",
      "name": "John Doe"
    },
    "product": {
      "id": "uuid",
      "name": "Pro Plan",
      "type": "subscription"
    },
    "transaction": {
      "id": "uuid",
      "amount_cents": 1999,
      "currency": "USD",
      "receipt_url": "https://..."
    },
    "metadata": {
      "user_id": "abc123"
    }
  }
}
```

## Email Notifications

Configure email notifications per project:

```json
{
  "emails_enabled": true,
  "from_email": "billing@yourdomain.com",
  "email_settings": {
    "payment_success": true,
    "payment_failed": true,
    "subscription_created": true,
    "subscription_renewed": false,
    "subscription_cancelled": true,
    "subscription_expiring": true,
    "refund_issued": true
  }
}
```

### Email Templates

| Template | Trigger | Variables |
|----------|---------|-----------|
| `payment_success` | order.completed | customer_name, product_name, amount, receipt_url |
| `payment_failed` | subscription.payment_failed | customer_name, product_name, retry_date |
| `subscription_created` | subscription.created | customer_name, product_name, next_billing_date |
| `subscription_cancelled` | subscription.cancelled | customer_name, product_name, access_until |
| `subscription_expiring` | 3 days before expiry | customer_name, product_name, expiry_date |
| `refund_issued` | order.refunded | customer_name, product_name, refund_amount |

## Deployment

### Railway (Recommended)

1. **Create Railway Account**
   ```bash
   # Install Railway CLI
   npm install -g @railway/cli

   # Login
   railway login
   ```

2. **Initialize Project**
   ```bash
   # In your project directory
   railway init

   # Add Redis
   railway add redis

   # Set environment variables
   railway variables set LS_API_KEY="your_key"
   railway variables set DATABASE_URL="your_supabase_url"
   # ... set other variables
   ```

3. **Deploy**
   ```bash
   railway up
   ```

4. **Configure Lemon Squeezy Webhook**
   - Set webhook URL to: `https://your-app.railway.app/webhooks/lemonsqueezy`
   - Use your webhook signing secret

### Docker

```bash
# Build image
docker build -t lemonpay .

# Run container
docker run -d \
  -p 3000:3000 \
  -e DATABASE_URL="your_db_url" \
  -e REDIS_URL="your_redis_url" \
  -e LS_API_KEY="your_key" \
  lemonpay
```

### VPS (PM2)

```bash
# Build project
npm run build

# Start with PM2
npm run start:pm2

# View logs
npm run logs:pm2

# Monitor
npm run monit:pm2
```

## Database Schema

See [supabase/migrations/001_initial_schema.sql](./supabase/migrations/001_initial_schema.sql) for the complete schema.

Key tables:
- `projects` - Project configuration
- `api_keys` - API key management
- `customers` - Customer records
- `products` - Product catalog
- `transactions` - Payment transactions
- `subscriptions` - Subscription records
- `webhook_deliveries` - Webhook delivery logs
- `email_logs` - Email delivery logs

## Testing

```bash
# Run all tests
npm run test

# Run tests in watch mode
npm run test -- --watch

# Run tests with coverage
npm run test:coverage

# Run tests for specific file
npm run test -- health.test.ts
```

## Scripts

### Database Migration

```bash
npm run db:migrate
```

### Seed Test Data

```bash
npm run seed
```

### Generate API Key

```bash
npm run generate-key
```

## Error Handling

All errors follow a consistent format:

```json
{
  "error": "error_code",
  "message": "Human readable message",
  "details": {}
}
```

**Common Error Codes:**

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `unauthorized` | 401 | Invalid or missing API key |
| `forbidden` | 403 | Insufficient permissions |
| `not_found` | 404 | Resource not found |
| `validation_error` | 400 | Invalid request data |
| `rate_limited` | 429 | Too many requests |
| `upstream_error` | 502 | Lemon Squeezy API error |
| `internal_error` | 500 | Server error |

## Security

- **API Keys**: Hashed with SHA-256, stored securely
- **Webhook Signatures**: HMAC-SHA256 verification
- **Rate Limiting**: Per-API-key limits
- **HTTPS**: Required in production
- **Environment Variables**: Secrets never in code
- **Row-Level Security**: Multi-tenant data isolation

## Monitoring

### Health Endpoints

- `/health` - Basic liveness
- `/health/ready` - Dependency checks
- `/health/metrics` - System metrics
- `/health/version` - Version info

### Key Metrics

- Webhook delivery success rate
- Checkout creation latency
- Failed webhook deliveries
- API error rate
- Redis connection errors

## Troubleshooting

### Webhook Not Received

1. Check webhook delivery logs in `webhook_deliveries` table
2. Verify project `webhook_url` is correct
3. Check signature verification in your endpoint
4. Review retry attempts

### Subscription Not Updating

1. Verify LS subscription ID in database
2. Check for webhook processing errors
3. Ensure webhook is received from Lemon Squeezy
4. Review subscription status in LS dashboard

### Email Not Sending

1. Verify `RESEND_API_KEY` is valid
2. Check project email settings are enabled
3. Review `email_logs` table for errors
4. Ensure `from_email` is verified in Resend

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## Support

- **Issues**: GitHub Issues
- **Discussions**: GitHub Discussions
- **Email**: support@yourdomain.com

## Acknowledgments

- Built with [Fastify](https://fastify.dev/)
- Powered by [Lemon Squeezy](https://www.lemonsqueezy.com/)
- Email by [Resend](https://resend.com/)
- Database by [Supabase](https://supabase.com/)
