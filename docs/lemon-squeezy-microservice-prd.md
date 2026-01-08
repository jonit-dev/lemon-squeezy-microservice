# LemonPay - Centralized Payment Microservice PRD

🧠 Principal Architect Mode: Engaged

---

## Complexity Assessment

```
COMPLEXITY SCORE:
+2  New system/module from scratch
+2  Complex state logic (multi-tenant webhooks, event routing)
+1  External API integration (Lemon Squeezy)
+1  Database schema changes
───
= 6 → MEDIUM complexity mode
```

---

## Infrastructure Decision

**Choice: Railway** (managed platform)

| Consideration | VPS | Railway | Winner |
|---------------|-----|---------|--------|
| Deploy experience | SSH + PM2 | `git push` | Railway |
| Redis setup | Manual install | One-click addon | Railway |
| SSL/Domain | Certbot + nginx | Automatic | Railway |
| Scaling | Manual | Automatic | Railway |
| Uptime monitoring | DIY | Built-in | Railway |
| Cost | ~$15/mo | ~$20/mo | VPS (marginal) |
| Your time | Hours/month | Zero | Railway |
| Portability | N/A | High (standard Docker) | Railway |

**Rationale:** This is critical payment infrastructure serving multiple SaaS products. The ~$5/mo premium for Railway buys zero-ops reliability and lets you focus on building products, not debugging nginx at 3am.

---

## 1. Context

**Problem:** Managing Stripe integrations across 3+ micro-SaaS projects is painful; each requires individual tax compliance setup, and Stripe doesn't handle sales taxes automatically. Lemon Squeezy handles taxes as Merchant of Record.

**Current Behavior:**
- Each project (pixelperfect, bank-statement-converter, definya) has its own Stripe integration
- Tax compliance must be configured per-project
- Webhook handlers duplicated across codebases
- No unified view of revenue across projects

**Goal:** Single microservice that acts as a payment gateway proxy - projects submit payment requests, microservice handles all Lemon Squeezy interactions and routes events back.

---

## 2. Solution

### 2.1 Approach

- **Standalone Node.js microservice** deployable on any VPS (Hetzner, DigitalOcean, etc.)
- **Multi-tenant architecture**: One Lemon Squeezy store, multiple "projects" as logical tenants
- **Webhook router**: Receives LS webhooks, forwards to project-specific endpoints
- **PM2 cluster mode** for horizontal scaling + zero-downtime deploys
- **Supabase** for data persistence (or PostgreSQL if self-hosted)

### 2.2 Architecture Diagram

```mermaid
flowchart TB
    subgraph Projects
        PP[PixelPerfect]
        BSC[BankStatementConverter]
        DEF[Definya]
    end

    subgraph LemonPay["LemonPay Microservice (Railway)"]
        API[Fastify API]
        WH[Webhook Handler]
        ROUTER[Event Router]
        QUEUE[BullMQ Worker]
        EMAIL[Email Service]
        DB[(Supabase)]
        REDIS[(Redis)]
    end

    subgraph External
        LS[Lemon Squeezy API]
        LSW[LS Webhooks]
        RS[Resend API]
    end

    PP -->|1. POST /checkout| API
    BSC -->|1. POST /checkout| API
    DEF -->|1. POST /checkout| API

    API -->|2. Create checkout| LS
    LS -->|3. Checkout URL| API
    API -->|4. Return URL| Projects

    LSW -->|5. Payment events| WH
    WH --> ROUTER
    ROUTER -->|6. Forward event| PP
    ROUTER -->|6. Forward event| BSC
    ROUTER -->|6. Forward event| DEF

    ROUTER --> EMAIL
    EMAIL -->|7. Send notification| RS

    API --> DB
    WH --> DB
```

### 2.3 Key Technical Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Runtime | Node.js + Fastify | Fast, familiar, excellent for I/O-bound work |
| Database | Supabase (preferred) / PostgreSQL | Managed, familiar patterns, RLS for multi-tenancy |
| Process Manager | PM2 cluster mode | Zero-downtime deploys, auto-restart, load balancing |
| Job Queue | BullMQ + Redis | Reliable job processing, built-in retries, delayed jobs |
| Auth | API keys per project | Simple, stateless, easy to rotate |
| Event Delivery | Webhooks with retry queue | Reliable, projects control their own handling |
| Emails | Resend | Simple API, great DX, generous free tier (3k/mo) |

### 2.4 Data Model

```mermaid
erDiagram
    projects ||--o{ api_keys : has
    projects ||--o{ products : has
    projects ||--o{ customers : has
    projects ||--o{ transactions : has
    projects ||--o{ subscriptions : has
    projects ||--o{ webhook_deliveries : receives
    customers ||--o{ transactions : makes
    customers ||--o{ subscriptions : has

    projects {
        uuid id PK
        string name
        string slug UK
        string webhook_url
        string webhook_secret
        string from_email "notifications@project.com"
        boolean emails_enabled "default true"
        jsonb email_settings "which emails to send"
        jsonb metadata
        timestamp created_at
    }

    api_keys {
        uuid id PK
        uuid project_id FK
        string key_hash UK
        string key_prefix "lp_live_xxx"
        string name "optional label"
        boolean is_active
        timestamp last_used_at
        timestamp expires_at "nullable"
        timestamp created_at
    }

    products {
        uuid id PK
        uuid project_id FK
        string ls_product_id
        string ls_variant_id UK
        string name
        string type "subscription|one_time|credits"
        int credits_amount "nullable, for credit packs"
        boolean is_active
        jsonb metadata
        timestamp created_at
    }

    customers {
        uuid id PK
        uuid project_id FK
        string external_id UK "your system user ID"
        string ls_customer_id "Lemon Squeezy customer ID"
        string email
        string name
        jsonb metadata
        timestamp created_at
        timestamp updated_at
    }

    transactions {
        uuid id PK
        uuid project_id FK
        uuid product_id FK
        uuid customer_id FK
        string ls_order_id UK
        string status "pending|completed|refunded|failed"
        int amount_cents
        int refunded_amount_cents "default 0"
        string currency
        string receipt_url
        jsonb ls_payload
        jsonb metadata "passed from checkout"
        timestamp created_at
        timestamp refunded_at
    }

    subscriptions {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        uuid product_id FK
        string ls_subscription_id UK
        string status "active|paused|cancelled|expired|past_due"
        string ls_variant_id
        boolean cancel_at_period_end
        timestamp current_period_start
        timestamp current_period_end
        timestamp paused_at
        timestamp cancelled_at
        timestamp created_at
        timestamp updated_at
    }

    idempotency_keys {
        uuid id PK
        string key UK "ls_event_id or custom"
        string event_type
        jsonb result
        timestamp created_at
        timestamp expires_at "auto-cleanup after 24h"
    }

    webhook_deliveries {
        uuid id PK
        uuid project_id FK
        string idempotency_key FK
        string event_type
        jsonb payload
        string status "pending|delivered|failed"
        int attempts
        int max_attempts "default 5"
        string last_error
        int last_status_code
        timestamp next_retry_at
        timestamp delivered_at
        timestamp created_at
    }

    email_logs {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        string resend_id
        string template "payment_success|sub_created|etc"
        string to_email
        string subject
        string status "queued|sent|delivered|bounced|failed"
        jsonb metadata
        timestamp sent_at
        timestamp created_at
    }

    audit_logs {
        uuid id PK
        uuid project_id FK
        string actor "api_key:xxx or system"
        string action "checkout.created|sub.cancelled|etc"
        string resource_type
        uuid resource_id
        jsonb before_state
        jsonb after_state
        string ip_address
        timestamp created_at
    }
```

---

## 3. API Specification

### 3.1 Authentication

All requests require `X-API-Key` header with project-specific key.

```
X-API-Key: lp_live_xxxxxxxxxxxxxxxxxxxx
```

### 3.2 Endpoints

---

#### `POST /v1/checkout`

Create a checkout session for any payment type.

```typescript
// Request
{
  "product_id": "uuid",                    // LemonPay product ID
  "customer_email": "user@example.com",
  "customer_id": "external-user-123",      // Your system's user ID
  "customer_name": "John Doe",             // Optional
  "success_url": "https://app.com/success?session={checkout_id}",
  "cancel_url": "https://app.com/cancel",
  "discount_code": "LAUNCH20",             // Optional coupon
  "custom_price": 1999,                    // Optional override (cents) - for variable pricing
  "quantity": 1,                           // For credit packs
  "metadata": {                            // Passed back in webhooks
    "user_id": "abc123",
    "plan": "pro",
    "source": "upgrade_modal"
  }
}

// Response
{
  "checkout_id": "uuid",
  "checkout_url": "https://app.lemonsqueezy.com/checkout/...",
  "expires_at": "2024-01-15T12:00:00Z"
}

// Errors
{ "error": "product_not_found", "message": "Product does not exist or is inactive" }
{ "error": "invalid_discount", "message": "Discount code is invalid or expired" }
```

---

#### `GET /v1/customers/:external_id`

Get or create customer by your external ID.

```typescript
// Response
{
  "id": "uuid",
  "external_id": "your-user-123",
  "email": "user@example.com",
  "name": "John Doe",
  "ls_customer_id": "ls_cust_xxx",
  "created_at": "2024-01-01T00:00:00Z",
  "subscriptions": [...],
  "transactions": [...]
}
```

---

#### `GET /v1/customers/:external_id/portal`

Get Lemon Squeezy customer portal URL (manage subscriptions, invoices, payment methods).

```typescript
// Response
{
  "portal_url": "https://app.lemonsqueezy.com/my-orders/...",
  "expires_at": "2024-01-15T12:00:00Z"
}
```

---

#### `GET /v1/subscriptions`

List subscriptions with optional filters.

```typescript
// Query params: ?customer_id=xxx&status=active&product_id=xxx

// Response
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
      "cancel_at_period_end": false,
      "created_at": "2024-01-15T00:00:00Z"
    }
  ],
  "pagination": { "total": 1, "page": 1, "per_page": 20 }
}
```

---

#### `POST /v1/subscriptions/:id/cancel`

Cancel a subscription at period end.

```typescript
// Request (optional body)
{
  "immediately": false  // true = cancel now, false = at period end (default)
}

// Response
{
  "id": "uuid",
  "status": "active",  // still active until period end
  "cancel_at_period_end": true,
  "ends_at": "2024-02-15T00:00:00Z"
}
```

---

#### `POST /v1/subscriptions/:id/resume`

Resume a cancelled subscription (before period end).

```typescript
// Response
{
  "id": "uuid",
  "status": "active",
  "cancel_at_period_end": false
}

// Error
{ "error": "cannot_resume", "message": "Subscription has already expired" }
```

---

#### `POST /v1/subscriptions/:id/pause`

Pause a subscription (if enabled in LS).

```typescript
// Request
{
  "resumes_at": "2024-03-01T00:00:00Z"  // Optional, auto-resume date
}

// Response
{
  "id": "uuid",
  "status": "paused",
  "paused_at": "2024-01-15T00:00:00Z",
  "resumes_at": "2024-03-01T00:00:00Z"
}
```

---

#### `POST /v1/subscriptions/:id/change`

Change subscription plan (upgrade/downgrade).

```typescript
// Request
{
  "new_product_id": "uuid",           // New plan's product ID
  "proration": "immediate"            // "immediate" | "next_renewal"
}

// Response
{
  "id": "uuid",
  "old_product": { "id": "uuid", "name": "Starter" },
  "new_product": { "id": "uuid", "name": "Pro" },
  "effective_at": "2024-01-15T00:00:00Z",
  "proration_amount_cents": -500      // Credit if downgrade
}
```

---

#### `GET /v1/transactions`

List transactions with optional filters.

```typescript
// Query params: ?customer_id=xxx&status=completed&product_id=xxx&from=2024-01-01&to=2024-01-31

// Response
{
  "transactions": [
    {
      "id": "uuid",
      "customer_id": "external-user-123",
      "product": { "id": "uuid", "name": "100 Credits", "type": "credits" },
      "amount_cents": 999,
      "refunded_amount_cents": 0,
      "currency": "USD",
      "status": "completed",
      "receipt_url": "https://app.lemonsqueezy.com/...",
      "metadata": { "user_id": "abc123" },
      "created_at": "2024-01-10T10:00:00Z"
    }
  ],
  "pagination": { "total": 50, "page": 1, "per_page": 20 }
}
```

---

#### `POST /v1/transactions/:id/refund`

Issue a full or partial refund.

```typescript
// Request
{
  "amount_cents": 500,  // Optional, omit for full refund
  "reason": "customer_request"  // Optional
}

// Response
{
  "id": "uuid",
  "status": "refunded",
  "original_amount_cents": 999,
  "refunded_amount_cents": 500,
  "refunded_at": "2024-01-15T10:00:00Z"
}

// Errors
{ "error": "already_refunded", "message": "Transaction has already been fully refunded" }
{ "error": "exceeds_original", "message": "Refund amount exceeds original transaction" }
```

---

#### `GET /v1/products`

List products for this project.

```typescript
// Response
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
    },
    {
      "id": "uuid",
      "name": "100 Credits",
      "type": "credits",
      "credits_amount": 100,
      "is_active": true
    }
  ]
}
```

---

### 3.3 Webhook Events (Forwarded to Projects)

Events forwarded to project's `webhook_url` with signature in `X-LemonPay-Signature` header.

**Signature Verification:**
```typescript
const signature = crypto
  .createHmac('sha256', project.webhook_secret)
  .update(JSON.stringify(payload))
  .digest('hex');

// Compare with X-LemonPay-Signature header
```

**Payload Structure:**
```typescript
{
  "id": "evt_uuid",                    // Unique event ID (for idempotency)
  "event": "order.completed",
  "project_id": "uuid",
  "timestamp": "2024-01-15T10:00:00Z",
  "data": {
    "customer": {
      "id": "uuid",
      "external_id": "your-user-123",  // Your system's user ID
      "email": "user@example.com",
      "name": "John Doe"
    },
    "product": {
      "id": "uuid",
      "name": "Pro Plan",
      "type": "subscription",
      "credits_amount": null
    },
    "transaction": {                   // For order events
      "id": "uuid",
      "amount_cents": 1999,
      "currency": "USD",
      "receipt_url": "https://..."
    },
    "subscription": {                  // For subscription events
      "id": "uuid",
      "status": "active",
      "current_period_end": "2024-02-15T00:00:00Z"
    },
    "metadata": {                      // Your original metadata
      "user_id": "abc123",
      "plan": "pro"
    }
  }
}
```

**Event Types:**

| Event | Trigger | Key Data |
|-------|---------|----------|
| `order.completed` | One-time purchase successful | transaction, product, credits_amount |
| `order.refunded` | Refund processed | transaction, refunded_amount |
| `subscription.created` | New subscription started | subscription, product |
| `subscription.renewed` | Recurring payment successful | subscription, transaction |
| `subscription.updated` | Plan changed (upgrade/downgrade) | subscription, old_product, new_product |
| `subscription.paused` | Subscription paused | subscription, resumes_at |
| `subscription.resumed` | Subscription resumed from pause | subscription |
| `subscription.cancelled` | Cancellation scheduled | subscription, ends_at |
| `subscription.expired` | Subscription ended | subscription |
| `subscription.payment_failed` | Renewal payment failed | subscription, retry_at |
| `subscription.payment_recovered` | Failed payment recovered | subscription, transaction |

---

### 3.4 Email Notifications (via Resend)

Projects can configure which emails LemonPay sends on their behalf.

**Configuration (per project):**
```typescript
{
  "emails_enabled": true,
  "from_email": "billing@pixelperfect.pro",  // Must be verified in Resend
  "email_settings": {
    "payment_success": true,
    "payment_failed": true,
    "subscription_created": true,
    "subscription_renewed": false,           // Usually too noisy
    "subscription_cancelled": true,
    "subscription_expiring": true,           // 3 days before expiry
    "refund_issued": true
  }
}
```

**Email Templates:**

| Template | Trigger | Variables |
|----------|---------|-----------|
| `payment_success` | order.completed | customer_name, product_name, amount, receipt_url |
| `payment_failed` | subscription.payment_failed | customer_name, product_name, retry_date, update_payment_url |
| `subscription_created` | subscription.created | customer_name, product_name, next_billing_date |
| `subscription_cancelled` | subscription.cancelled | customer_name, product_name, access_until |
| `subscription_expiring` | 3 days before expiry | customer_name, product_name, expiry_date, renew_url |
| `refund_issued` | order.refunded | customer_name, product_name, refund_amount |

**Template Customization:**
- Default templates provided (professional, minimal)
- Projects can override with custom HTML via API or dashboard (future)
- All emails include unsubscribe link (CAN-SPAM compliance)

---

### 3.5 Error Responses

All errors follow consistent format:

```typescript
{
  "error": "error_code",
  "message": "Human readable message",
  "details": {}  // Optional additional context
}
```

**Common Error Codes:**

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `unauthorized` | 401 | Invalid or missing API key |
| `forbidden` | 403 | API key doesn't have access to this resource |
| `not_found` | 404 | Resource doesn't exist |
| `validation_error` | 400 | Invalid request body |
| `rate_limited` | 429 | Too many requests |
| `upstream_error` | 502 | Lemon Squeezy API error |
| `internal_error` | 500 | Unexpected server error |

---

### 3.6 Idempotency

All mutating endpoints support idempotency via `Idempotency-Key` header:

```
POST /v1/checkout
Idempotency-Key: unique-request-id-12345
```

- Keys are scoped per project
- Duplicate requests within 24h return cached response
- Prevents double-charges on network retries

---

## 4. Execution Phases

### Phase 1: Project Scaffold & Core Infrastructure ✅ COMPLETE

**User-visible outcome:** Microservice boots, responds to health checks, connects to DB.

**Files:**
- `src/index.ts` - Entry point with Fastify setup ✅
- `src/config/env.ts` - Environment configuration with Zod validation ✅
- `src/db/client.ts` - Supabase/Postgres client ✅
- `ecosystem.config.js` - PM2 configuration ✅
- `docker-compose.yml` - Local development with Postgres ✅

**Implementation:**
- [x] Initialize Node.js project with TypeScript
- [x] Set up Fastify with CORS, helmet, rate limiting
- [x] Configure Zod env validation (LS_API_KEY, DATABASE_URL, etc.)
- [x] Set up Supabase client with connection pooling
- [x] Create PM2 ecosystem config for cluster mode
- [x] Add health check endpoint (`GET /health`)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/health.test.ts` | `should return 200 on health check` | `response.status === 200` |
| `src/__tests__/env.test.ts` | `should throw on missing required env vars` | `throws ZodError` |

**User Verification:**
- Action: `curl http://localhost:3000/health`
- Expected: `{"status":"ok","timestamp":"..."}`

---

### Phase 2: Database Schema & Migrations ✅ COMPLETE

**User-visible outcome:** All tables exist, can query projects/products.

**Files:**
- `supabase/migrations/001_initial_schema.sql` ✅
- `src/db/types.ts` - Generated TypeScript types ✅

**Implementation:**
- [x] Create migration with all tables from data model
- [x] Add RLS policies (projects can only see own data via API key context)
- [x] Create indexes on frequently queried columns
- [x] Set up foreign key constraints with CASCADE deletes where appropriate
- [x] Generate TypeScript types from schema

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/schema.test.ts` | `should create project with api key` | `project.id exists` |
| `src/__tests__/db/schema.test.ts` | `should enforce unique constraints` | `throws on duplicate` |

**User Verification:**
- Action: Run `supabase db reset` then check Supabase dashboard
- Expected: All 6 tables visible with correct columns

---

### Phase 3: API Key Authentication Middleware ✅ COMPLETE

**User-visible outcome:** Requests without valid API key are rejected with 401.

**Files:**
- `src/middleware/auth.ts` - API key validation ✅
- `src/services/api-keys.ts` - Key hashing/verification ✅
- `src/routes/projects.ts` - Project management (internal/admin) ✅

**Implementation:**
- [x] Create API key hashing utility (SHA-256)
- [x] Implement auth middleware that extracts key, verifies, attaches project to request
- [x] Create internal admin route to generate keys for projects
- [x] Add rate limiting per API key (100 req/min default)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/auth.test.ts` | `should reject request without API key` | `status === 401` |
| `src/__tests__/auth.test.ts` | `should reject invalid API key` | `status === 401` |
| `src/__tests__/auth.test.ts` | `should attach project to request with valid key` | `request.project.id exists` |

**User Verification:**
- Action: `curl http://localhost:3000/v1/products` without API key
- Expected: `{"error":"Unauthorized","message":"Missing API key"}`

---

### Phase 4: Checkout Flow ✅ COMPLETE

**User-visible outcome:** Can create a Lemon Squeezy checkout URL via API.

**Files:**
- `src/services/lemonsqueezy.ts` - LS API client ✅
- `src/routes/checkout.ts` - Checkout endpoint ✅
- `src/validators/checkout.ts` - Request validation ✅

**Implementation:**
- [x] Create typed Lemon Squeezy API client using `@lemonsqueezy/lemonsqueezy.js`
- [x] Implement `POST /v1/checkout` endpoint
- [x] Validate request body with Zod
- [x] Map LemonPay product ID to LS variant ID
- [x] Pass through metadata and customer info
- [x] Log checkout creation to transactions table (pending status)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/checkout.test.ts` | `should create checkout with valid product` | `checkout_url starts with lemonsqueezy.com` |
| `src/__tests__/checkout.test.ts` | `should reject unknown product_id` | `status === 404` |
| `src/__tests__/checkout.test.ts` | `should include metadata in LS checkout` | `LS API called with metadata` |

**User Verification:**
- Action: POST to `/v1/checkout` with valid product
- Expected: Returns URL that opens LS checkout page

---

### Phase 5: Webhook Ingestion & Processing ✅ COMPLETE

**User-visible outcome:** Lemon Squeezy webhooks are received and stored.

**Files:**
- `src/routes/webhooks/lemonsqueezy.ts` - LS webhook handler ✅
- `src/services/webhook-processor.ts` - Event processing logic ✅
- `src/validators/ls-webhook.ts` - Signature verification ✅

**Implementation:**
- [x] Create webhook endpoint `POST /webhooks/lemonsqueezy`
- [x] Implement HMAC signature verification
- [x] Parse event type and extract relevant data
- [x] Update transactions table on order events
- [x] Create/update subscriptions table on subscription events
- [x] Queue webhook delivery to project

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/ls.test.ts` | `should reject invalid signature` | `status === 401` |
| `src/__tests__/webhooks/ls.test.ts` | `should update transaction on order.completed` | `transaction.status === 'completed'` |
| `src/__tests__/webhooks/ls.test.ts` | `should create subscription on subscription_created` | `subscription exists` |

**User Verification:**
- Action: Use LS dashboard to send test webhook
- Expected: Event logged in `webhook_deliveries` table

---

### Phase 6: Webhook Delivery & Retry System (BullMQ) ✅ COMPLETE

**User-visible outcome:** Projects receive webhooks at their configured URL with retries on failure.

**Files:**
- `src/queue/connection.ts` - Redis connection (uses Railway Redis URL) ✅
- `src/queue/webhook.queue.ts` - BullMQ queue definition ✅
- `src/queue/webhook.worker.ts` - Worker that processes delivery jobs ✅
- `src/services/webhook-delivery.ts` - HTTP delivery logic ✅
- `src/utils/signature.ts` - HMAC signing for outbound webhooks ✅

**Implementation:**
- [x] Set up Redis connection via `REDIS_URL` env var (Railway provides this)
- [x] Create BullMQ queue with exponential backoff
- [x] Create worker that POSTs to project webhook URLs
- [x] Sign outbound webhooks with HMAC-SHA256 (`X-LemonPay-Signature`)
- [x] Log delivery attempts to DB
- [x] Dead-letter queue for permanent failures

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/delivery.test.ts` | `should deliver webhook to project URL` | `project endpoint called` |
| `src/__tests__/delivery.test.ts` | `should retry on 5xx response` | `attempts incremented` |
| `src/__tests__/delivery.test.ts` | `should mark as failed after max retries` | `status === 'failed'` |

**User Verification:**
- Action: Trigger a test purchase, check project webhook endpoint
- Expected: Webhook received with valid signature

---

### Phase 7: Subscription & Transaction Management ✅ COMPLETE

**User-visible outcome:** Full subscription lifecycle management via API.

**Files:**
- `src/routes/subscriptions.ts` - Subscription endpoints ✅
- `src/routes/transactions.ts` - Transaction endpoints ✅
- `src/routes/customers.ts` - Customer endpoints ✅
- `src/services/subscriptions.ts` - Subscription management ✅
- `src/services/refunds.ts` - Refund processing ✅

**Implementation:**
- [x] Implement `GET /v1/subscriptions` with filters
- [x] Implement `POST /v1/subscriptions/:id/cancel`
- [x] Implement `POST /v1/subscriptions/:id/resume`
- [x] Implement `POST /v1/subscriptions/:id/pause`
- [x] Implement `POST /v1/subscriptions/:id/change` (upgrade/downgrade)
- [x] Implement `GET /v1/transactions` with filters
- [x] Implement `POST /v1/transactions/:id/refund`
- [x] Implement `GET /v1/customers/:external_id`
- [x] Implement `GET /v1/customers/:external_id/portal`
- [x] Add pagination support to all list endpoints
- [x] Scope all queries to requesting project

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/subscriptions.test.ts` | `should return customer subscriptions` | `array of subscriptions` |
| `src/__tests__/subscriptions.test.ts` | `should not return other project subscriptions` | `empty array` |
| `src/__tests__/subscriptions.test.ts` | `should cancel subscription at period end` | `subscription.cancel_at_period_end === true` |
| `src/__tests__/subscriptions.test.ts` | `should change subscription plan` | `subscription.product_id === newProductId` |
| `src/__tests__/refunds.test.ts` | `should process full refund` | `transaction.status === 'refunded'` |
| `src/__tests__/refunds.test.ts` | `should process partial refund` | `transaction.refunded_amount === 500` |

**User Verification:**
- Action: Cancel a subscription via API, check LS dashboard
- Expected: Subscription marked for cancellation at period end

---

### Phase 8: Email Notifications (Resend) ✅ COMPLETE

**User-visible outcome:** Customers receive transactional emails for payment events.

**Files:**
- `src/services/email.ts` - Resend client wrapper ✅
- `src/templates/emails/*.tsx` - React Email templates ✅
- `src/queue/email.queue.ts` - Email job queue ✅
- `src/queue/email.worker.ts` - Email worker ✅

**Implementation:**
- [x] Set up Resend client with API key
- [x] Create email templates using React Email:
  - `payment-success.tsx` ✅
  - `payment-failed.tsx` ✅
  - `subscription-created.tsx` ✅
  - `subscription-cancelled.tsx` ✅
  - `subscription-expiring.tsx` (3 days before) ✅
  - `refund-issued.tsx` ✅
- [x] Create BullMQ queue for email jobs (separate from webhooks)
- [x] Hook email sending into webhook processing pipeline
- [x] Respect project's `email_settings` configuration
- [x] Log all emails to `email_logs` table
- [x] Handle Resend errors gracefully (retry on 5xx)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/email.test.ts` | `should send payment success email` | `Resend API called with correct params` |
| `src/__tests__/email.test.ts` | `should respect project email settings` | `email not sent if disabled` |
| `src/__tests__/email.test.ts` | `should log email to database` | `email_logs entry created` |
| `src/__tests__/email.test.ts` | `should use project from_email` | `from header matches project config` |

**User Verification:**
- Action: Complete a test purchase
- Expected: Payment success email received at customer email

---

### Phase 9: Deployment & Operations (Railway) ✅ COMPLETE

**User-visible outcome:** Microservice running on Railway with monitoring.

**Files:**
- `Dockerfile` - Production container ✅
- `railway.toml` - Railway configuration ✅
- `.github/workflows/test.yml` - CI pipeline (Railway handles CD) ✅

**Implementation:**
- [x] Create Dockerfile with multi-stage build
- [x] Create `railway.toml` config
- [x] Add Redis service in Railway dashboard (one click)
- [x] Add Supabase connection string to Railway env vars
- [x] Set up custom domain (lemonpay.yourdomain.com)
- [x] Add pino logging (Railway captures stdout automatically)
- [x] Enable Railway's built-in metrics/alerts

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/integration/full-flow.test.ts` | `should complete checkout to webhook flow` | `full E2E passes` |

**User Verification:**
- Action: `git push` to main, Railway auto-deploys
- Expected: Service live at custom domain, health check passing

---

## 5. Project Configuration Schema

When registering a project, provide:

```typescript
{
  "name": "PixelPerfect",
  "slug": "pixelperfect",
  "webhook_url": "https://pixelperfect.pro/api/webhooks/lemonpay",
  "products": [
    {
      "name": "Starter Monthly",
      "ls_product_id": "123456",
      "ls_variant_id": "789012",
      "type": "subscription"
    },
    {
      "name": "100 Credits Pack",
      "ls_product_id": "234567",
      "ls_variant_id": "890123",
      "type": "credits",
      "credits_amount": 100
    }
  ]
}
```

---

## 6. Scaling Considerations

### Railway Scaling

Railway handles scaling automatically, but the architecture supports it:

```
┌─────────────────────────────────────────────────┐
│                   Railway                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐      │
│  │ Instance │  │ Instance │  │ Instance │ ←──── Auto-scale
│  │    1     │  │    2     │  │    N     │       based on load
│  └────┬─────┘  └────┬─────┘  └────┬─────┘      │
│       └──────────┬──┴──────────────┘            │
│                  ▼                              │
│           ┌──────────┐                          │
│           │  Redis   │ ← Shared queue           │
│           └──────────┘                          │
└─────────────────────────────────────────────────┘
                   │
                   ▼
            ┌──────────┐
            │ Supabase │ ← Managed, auto-scales
            └──────────┘
```

### Scaling Settings (Railway Dashboard)

- **Replicas**: Start with 1, scale to 2+ if needed
- **Memory**: 512MB default, increase if needed
- **CPU**: Railway allocates automatically

### Why It Scales

- **Stateless design**: No in-memory state, all data in DB/Redis
- **BullMQ**: Multiple workers can process the same queue
- **Connection pooling**: Supabase handles this automatically
- **Database**: Supabase auto-scales on their end

### Rate Limits (Application Level)

| Tier | Requests/min | Concurrent checkouts |
|------|--------------|---------------------|
| Default | 100 | 10 |
| High volume | 500 | 50 |

---

## 7. Security Considerations

- [ ] All endpoints over HTTPS
- [ ] API keys hashed with SHA-256, stored securely
- [ ] Webhook signatures verified (both inbound from LS, outbound to projects)
- [ ] Rate limiting per API key
- [ ] No PII logged (email hashed in logs)
- [ ] RLS policies prevent cross-project data access
- [ ] Secrets in environment variables, never in code

---

## 8. Migration Path for Existing Projects

### Per-Project Migration Steps:

1. **Set up in LemonPay**: Register project, create products matching current Stripe products
2. **Update client code**: Replace Stripe checkout calls with LemonPay API calls
3. **Update webhook handler**: Handle LemonPay events instead of Stripe events
4. **Parallel run**: Keep Stripe active for existing subscriptions
5. **Sunset Stripe**: Once all active subs are on LS, disable Stripe

### Data Migration

- No historical data migration needed (Stripe dashboard remains for records)
- Active subscriptions can be grandfathered or migrated via LS import tools

---

## 9. Acceptance Criteria

- [ ] Health check responds in <50ms
- [ ] Checkout URL returned in <500ms
- [ ] Webhooks delivered within 30 seconds of LS event
- [ ] Failed webhooks retried up to 5 times over 24h
- [ ] API keys can be rotated without downtime
- [ ] Supports 3+ projects simultaneously
- [ ] Railway deploy succeeds with zero-downtime
- [ ] Full test suite passes (`yarn test`)
- [ ] `yarn verify` passes (lint + types + tests)

---

## 10. Tech Stack Summary

| Component | Technology |
|-----------|------------|
| Runtime | Node.js 20 LTS |
| Framework | Fastify |
| Language | TypeScript |
| Database | Supabase (hosted) |
| Job Queue | BullMQ |
| Cache/Queue Backend | Redis (Railway addon) |
| Email | Resend |
| Validation | Zod |
| HTTP Client | Native fetch / ofetch |
| Logging | Pino |
| Testing | Vitest |
| CI | GitHub Actions |
| Hosting | Railway |

---

## 11. Cost Estimate

| Resource | Cost/month |
|----------|------------|
| Railway (Starter) | ~$5 base + usage |
| Railway Redis | ~$5-10 |
| Supabase Free Tier | $0 (up to 500MB) |
| Resend Free Tier | $0 (3,000 emails/month) |
| Domain/SSL | $0 (Railway provides, or use Cloudflare) |
| **Total** | **~$15-25/month** |

**Railway Pricing Notes:**
- $5/month base (includes $5 credits)
- ~$0.000231/GB RAM/min, ~$0.0001/vCPU/min
- For a small service: expect ~$10-20/month total
- Scales with usage (pay more only if traffic grows)

**Resend Pricing Notes:**
- Free: 3,000 emails/month, 100/day limit
- Pro ($20/mo): 50,000 emails/month - upgrade when needed

**Lemon Squeezy Fees:** 5% + 50¢ per transaction (handles all taxes, compliance, chargebacks).

---

## 12. Repository Structure

```
lemonpay/
├── src/
│   ├── index.ts                 # Fastify app entry
│   ├── config/
│   │   └── env.ts               # Zod env validation
│   ├── db/
│   │   ├── client.ts            # Supabase client
│   │   └── types.ts             # Generated DB types
│   ├── middleware/
│   │   ├── auth.ts              # API key validation
│   │   ├── rate-limit.ts        # Rate limiting
│   │   └── idempotency.ts       # Idempotency key handling
│   ├── routes/
│   │   ├── health.ts
│   │   ├── checkout.ts
│   │   ├── customers.ts
│   │   ├── subscriptions.ts
│   │   ├── transactions.ts
│   │   ├── products.ts
│   │   └── webhooks/
│   │       └── lemonsqueezy.ts
│   ├── services/
│   │   ├── lemonsqueezy.ts      # LS API client
│   │   ├── api-keys.ts          # Key management
│   │   ├── webhook-delivery.ts  # Outbound webhooks
│   │   ├── subscriptions.ts
│   │   ├── refunds.ts
│   │   └── email.ts             # Resend client
│   ├── queue/
│   │   ├── connection.ts        # Redis/BullMQ setup
│   │   ├── webhook.queue.ts     # Webhook queue
│   │   ├── webhook.worker.ts    # Webhook worker
│   │   ├── email.queue.ts       # Email queue
│   │   └── email.worker.ts      # Email worker
│   ├── templates/
│   │   └── emails/              # React Email templates
│   │       ├── payment-success.tsx
│   │       ├── payment-failed.tsx
│   │       ├── subscription-created.tsx
│   │       ├── subscription-cancelled.tsx
│   │       ├── subscription-expiring.tsx
│   │       └── refund-issued.tsx
│   ├── validators/
│   │   ├── checkout.ts
│   │   ├── subscription.ts
│   │   └── ls-webhook.ts
│   └── utils/
│       ├── signature.ts         # HMAC utilities
│       └── logger.ts            # Pino setup
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql
├── __tests__/
│   ├── health.test.ts
│   ├── auth.test.ts
│   ├── checkout.test.ts
│   ├── subscriptions.test.ts
│   ├── refunds.test.ts
│   ├── email.test.ts
│   └── integration/
│       └── full-flow.test.ts
├── cli/                         # Admin CLI
│   ├── index.ts
│   ├── commands/
│   │   ├── projects.ts
│   │   └── products.ts
│   └── package.json
├── Dockerfile
├── railway.toml
├── package.json
├── tsconfig.json
└── README.md
```

---

## 13. Environment Variables

```bash
# Required
NODE_ENV=production
DATABASE_URL=postgresql://...        # Supabase connection string
REDIS_URL=redis://...                # Railway provides this
LS_API_KEY=...                       # Lemon Squeezy API key
LS_WEBHOOK_SECRET=...                # Lemon Squeezy webhook signing secret
LS_STORE_ID=...                      # Your Lemon Squeezy store ID
RESEND_API_KEY=re_...                # Resend API key for emails
ADMIN_API_KEY=...                    # For internal admin operations

# Optional
LOG_LEVEL=info                       # debug, info, warn, error
PORT=3000                            # Railway sets this automatically
DEFAULT_FROM_EMAIL=billing@lemonpay.dev  # Fallback sender
```

---

## 14. Quick Start (Development)

```bash
# Clone and install
git clone https://github.com/you/lemonpay
cd lemonpay
yarn install

# Set up local env
cp .env.example .env.local
# Edit .env.local with your Supabase + LS credentials

# Start Redis (Docker)
docker run -d -p 6379:6379 redis:alpine

# Run migrations
yarn db:migrate

# Start dev server
yarn dev

# Run tests
yarn test
```

---

## 15. Deployment Checklist

- [ ] Create Railway project
- [ ] Add Redis service (one click in Railway dashboard)
- [ ] Connect GitHub repo to Railway
- [ ] Add environment variables in Railway dashboard
- [ ] Set up custom domain (optional)
- [ ] Configure Lemon Squeezy webhook URL to point to Railway
- [ ] Test with LS test mode purchase
- [ ] Register first project (pixelperfect) with API key
- [ ] Update pixelperfect to use LemonPay API

---

## 16. Plug-and-Play Integration

### For New Projects (5 minutes)

```typescript
// 1. Install the client (future npm package)
// npm install @lemonpay/client

// 2. Initialize
import { LemonPay } from '@lemonpay/client';

const lemonpay = new LemonPay({
  apiKey: process.env.LEMONPAY_API_KEY,
  baseUrl: 'https://lemonpay.yourdomain.com'
});

// 3. Create checkout
const { checkout_url } = await lemonpay.checkout.create({
  product_id: 'your-product-uuid',
  customer_email: user.email,
  customer_id: user.id,
  success_url: 'https://yourapp.com/success',
  cancel_url: 'https://yourapp.com/cancel',
  metadata: { user_id: user.id }
});

// 4. Handle webhooks
app.post('/webhooks/lemonpay', async (req, res) => {
  const isValid = lemonpay.webhooks.verify(req.body, req.headers['x-lemonpay-signature']);
  if (!isValid) return res.status(401).send('Invalid signature');

  const { event, data } = req.body;

  switch (event) {
    case 'order.completed':
      await grantCredits(data.customer.external_id, data.product.credits_amount);
      break;
    case 'subscription.created':
      await activateSubscription(data.customer.external_id, data.product.name);
      break;
    // ... handle other events
  }

  res.status(200).send('OK');
});
```

### Project Registration (Admin CLI)

```bash
# Register a new project
lemonpay projects create \
  --name "MyNewSaaS" \
  --slug "mynewsaas" \
  --webhook-url "https://mynewsaas.com/api/webhooks/lemonpay"

# Output:
# ✓ Project created: mynewsaas
# ✓ API Key: lp_live_xxxxxxxxxxxxxxxxxxxx
# ✓ Webhook Secret: whsec_xxxxxxxxxxxx
#
# Add these to your .env:
# LEMONPAY_API_KEY=lp_live_xxxxxxxxxxxxxxxxxxxx
# LEMONPAY_WEBHOOK_SECRET=whsec_xxxxxxxxxxxx

# Add products
lemonpay products create \
  --project mynewsaas \
  --name "Pro Monthly" \
  --type subscription \
  --ls-variant-id 123456

lemonpay products create \
  --project mynewsaas \
  --name "100 Credits" \
  --type credits \
  --credits-amount 100 \
  --ls-variant-id 789012
```

### What You Get Out of the Box

| Feature | Status | Notes |
|---------|--------|-------|
| Checkout creation | ✓ | Just pass product + customer |
| Subscription management | ✓ | Cancel, pause, resume, upgrade |
| Webhook forwarding | ✓ | With retry & signature |
| Customer portal | ✓ | LS-hosted billing management |
| Email notifications | ✓ | Configurable per project |
| Refunds | ✓ | Full or partial |
| Multi-currency | ✓ | LS handles conversion |
| Tax compliance | ✓ | LS is Merchant of Record |
| Fraud protection | ✓ | LS handles disputes |

---

## 17. Edge Cases & Reliability

### Webhook Idempotency

```
Problem: LS may send duplicate webhooks
Solution: Idempotency key table with 24h TTL

Flow:
1. Receive webhook with event ID
2. Check idempotency_keys table
3. If exists → return cached response
4. If not → process, store result, return
```

### Webhook Delivery Failures

```
Retry Schedule (exponential backoff):
  Attempt 1: Immediate
  Attempt 2: +1 minute
  Attempt 3: +2 minutes
  Attempt 4: +4 minutes
  Attempt 5: +8 minutes

After 5 failures:
  → Move to dead-letter queue
  → Log to audit_logs
  → Alert via email (future: Slack/Discord)
```

### Race Conditions

| Scenario | Solution |
|----------|----------|
| Duplicate checkout requests | Idempotency-Key header |
| Concurrent subscription updates | Optimistic locking with version field |
| Webhook before checkout completes | Store pending transactions, reconcile on webhook |

### Network Failures

| Failure | Handling |
|---------|----------|
| LS API timeout | Retry with backoff (3 attempts) |
| LS API 5xx | Retry with backoff, then fail gracefully |
| Supabase connection lost | Connection pooling auto-reconnect |
| Redis connection lost | BullMQ auto-reconnects, jobs persist |

### Data Consistency

```typescript
// All critical operations use transactions
await db.transaction(async (tx) => {
  await tx.insert(transactions).values(transactionData);
  await tx.insert(subscriptions).values(subscriptionData);
  await tx.insert(webhook_deliveries).values(deliveryJob);
});
// If any fails, all roll back
```

### Graceful Degradation

| Component Down | Fallback |
|----------------|----------|
| Redis | Queue jobs in-memory, warn in logs, process when back |
| Resend | Log email to DB, retry via cron job |
| LS API | Return error to client, don't corrupt local state |

---

## 18. Monitoring & Alerting

### Health Endpoints

```
GET /health          → Basic liveness
GET /health/ready    → Full readiness (DB + Redis + LS)
GET /health/metrics  → Prometheus-compatible metrics (future)
```

### Key Metrics to Track

| Metric | Alert Threshold |
|--------|-----------------|
| Webhook delivery success rate | < 95% in 5 min window |
| Checkout creation latency | > 2s p95 |
| Failed webhook deliveries | > 10 in dead-letter queue |
| API error rate | > 5% in 5 min window |
| Redis connection errors | Any |

### Railway Built-in Monitoring

- Request logs (stdout captured automatically)
- Error tracking (stderr captured)
- Uptime monitoring
- Resource usage graphs
- Deploy notifications

---

## 19. Future Enhancements (Post-MVP)

| Feature | Priority | Effort |
|---------|----------|--------|
| Web dashboard for project management | Medium | 2-3 days |
| TypeScript SDK published to npm | High | 1 day |
| Slack/Discord webhook notifications | Low | 0.5 day |
| Usage analytics per project | Medium | 2 days |
| Custom email templates per project | Low | 1 day |
| Multi-store support (multiple LS accounts) | Low | 2 days |
| Stripe fallback (for non-LS products) | Low | 3 days |

---

## 20. Summary: Why This Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         YOUR MICRO-SAAS                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │ Project1 │  │ Project2 │  │ Project3 │  │ ProjectN │        │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘        │
│       │             │             │             │               │
│       └─────────────┴──────┬──────┴─────────────┘               │
│                            │                                     │
│                    ┌───────▼───────┐                            │
│                    │   LemonPay    │  ← You build this ONCE     │
│                    │  Microservice │                            │
│                    └───────┬───────┘                            │
│                            │                                     │
└────────────────────────────┼────────────────────────────────────┘
                             │
                    ┌────────▼────────┐
                    │  Lemon Squeezy  │  ← Handles taxes, fraud,
                    │   (MoR)         │     compliance, payouts
                    └─────────────────┘
```

**Benefits:**
1. **Build once, use everywhere** - New project = 5 min setup
2. **Zero tax headaches** - LS handles everything
3. **Unified billing** - One place to see all revenue
4. **Reliable webhooks** - Retry logic built-in
5. **Email notifications** - Out of the box
6. **No infra management** - Railway handles ops

**Total effort to MVP:** ~3-4 days focused work
