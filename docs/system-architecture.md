# Lemon Squeezy Microservice - System Architecture Documentation

**Version**: 1.0.0
**Last Updated**: 2026-01-08
**Status**: Production

---

## Table of Contents

1. [System Overview](#system-overview)
2. [Architecture Diagram](#architecture-diagram)
3. [Core Components](#core-components)
4. [Database Schema](#database-schema)
5. [Data Flows](#data-flows)
6. [Queue System](#queue-system)
7. [External Integrations](#external-integrations)
8. [API Reference](#api-reference)
9. [Security Model](#security-model)
10. [Key Design Decisions](#key-design-decisions)
11. [Glossary](#glossary)
12. [Open Questions](#open-questions)

---

## System Overview

### Purpose

The Lemon Squeezy Microservice (LemonPay) is a **multi-tenant payment processing microservice** that serves as a centralized intermediary between client applications and the Lemon Squeezy payment platform. It enables SaaS applications to:

- Create checkout sessions for products and subscriptions
- Process webhooks from Lemon Squeezy
- Manage subscription lifecycles (create, cancel, pause, resume, upgrade/downgrade)
- Track transactions and refunds
- Manage a dual-pool credit system (subscription credits + purchased credits)
- Send transactional email notifications

### Tech Stack

| Component | Technology | Purpose |
|-----------|------------|---------|
| Runtime | Node.js 20 LTS | Server runtime |
| Framework | Fastify 4.x | High-performance HTTP server |
| Language | TypeScript 5.x | Type safety |
| Database | PostgreSQL 15 (Supabase) | Primary data store |
| Cache/Queue | Redis 7 + BullMQ 4.x | Job queues and caching |
| Email | Resend | Transactional emails |
| Validation | Zod | Runtime schema validation |
| Testing | Vitest | Unit and integration tests |

### Key Files

| File | Purpose |
|------|---------|
| `/src/index.ts` | Application entry point, Fastify setup |
| `/src/config/env.ts` | Environment configuration with Zod validation |
| `/src/services/*.ts` | Business logic services |
| `/src/routes/*.ts` | API route handlers |
| `/src/queue/*.ts` | BullMQ queues and workers |
| `/supabase/migrations/*.sql` | Database schema migrations |

---

## Architecture Diagram

### High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Applications"]
        APP1[SaaS App 1]
        APP2[SaaS App 2]
        APP3[SaaS App N]
    end

    subgraph LemonPay["LemonPay Microservice"]
        API[Fastify API Server]
        AUTH[Auth Middleware]
        ROUTES[Route Handlers]

        subgraph Services["Service Layer"]
            CHECKOUT[Checkout Service]
            SUB[Subscription Service]
            TX[Transaction Service]
            CUST[Customer Service]
            CREDIT[Credit Service]
            WH_PROC[Webhook Processor]
            EMAIL[Email Service]
        end

        subgraph Queues["BullMQ Workers"]
            WH_Q[Webhook Queue]
            EMAIL_Q[Email Queue]
            USAGE_Q[Usage Queue]
            CREDIT_Q[Credits Queue]
        end
    end

    subgraph External["External Services"]
        LS[Lemon Squeezy API]
        RESEND[Resend Email API]
    end

    subgraph Data["Data Layer"]
        PG[(PostgreSQL/Supabase)]
        REDIS[(Redis)]
    end

    APP1 & APP2 & APP3 -->|API Requests| API
    API --> AUTH --> ROUTES --> Services

    Services --> PG
    Services --> REDIS

    CHECKOUT --> LS
    SUB --> LS
    WH_PROC --> EMAIL

    LS -->|Webhooks| API

    WH_Q & EMAIL_Q & USAGE_Q & CREDIT_Q --> REDIS
    EMAIL_Q --> RESEND

    WH_Q -->|Forward Events| APP1 & APP2 & APP3
```

### Request Flow

```mermaid
sequenceDiagram
    participant Client
    participant API as Fastify API
    participant Auth as Auth Middleware
    participant Route as Route Handler
    participant Service
    participant DB as PostgreSQL
    participant LS as Lemon Squeezy

    Client->>API: POST /v1/checkout
    API->>Auth: Validate X-API-Key
    Auth->>DB: Lookup API Key + Project
    DB-->>Auth: Project Context
    Auth-->>Route: Attach project to request
    Route->>Service: Create Checkout
    Service->>DB: Create pending transaction
    Service->>LS: Create Checkout Session
    LS-->>Service: Checkout URL
    Service-->>Route: Response
    Route-->>Client: { checkout_url, checkout_id }
```

---

## Core Components

### 1. API Layer

**Entry Point**: `/src/index.ts`

The Fastify application is structured with:

- **CORS** and **Helmet** for security
- **Rate Limiting** (100 req/min per API key via Redis)
- **Request Logging** with Pino
- **Graceful Shutdown** handlers

```
Routes registered BEFORE rate limiting (exempt):
  - /health, /health/ready, /health/metrics, /health/version
  - /webhooks/lemonsqueezy (uses HMAC signature auth)

Routes registered AFTER rate limiting (protected):
  - /v1/checkout
  - /v1/subscriptions
  - /v1/transactions
  - /v1/customers
  - /v1/products
  - /v1/credits
```

### 2. Middleware Stack

| Middleware | File | Purpose |
|------------|------|---------|
| `authMiddleware` | `/src/middleware/auth.ts` | Validates API keys, attaches project context |
| `idempotencyMiddleware` | `/src/middleware/idempotency.ts` | Prevents duplicate request processing |
| `rateLimit` | Built-in Fastify | Per-API-key rate limiting |

### 3. Services Layer

| Service | File | Responsibility |
|---------|------|----------------|
| `LemonSqueezyClient` | `/src/services/lemonsqueezy.ts` | API client for Lemon Squeezy with retry logic |
| `WebhookProcessor` | `/src/services/webhook-processor.ts` | Processes all LS webhook event types |
| `SubscriptionService` | `/src/services/subscriptions.ts` | Subscription CRUD + LS API integration |
| `CreditService` | `/src/services/credits.ts` | Dual-pool credit system management |
| `CustomerService` | `/src/services/customers.ts` | Customer record management |
| `IdempotencyService` | `/src/services/idempotency.ts` | Idempotency key storage/retrieval |
| `EmailService` | `/src/services/email.ts` | Email sending via Resend |
| `WebhookDeliveryService` | `/src/services/webhook-delivery.ts` | Delivers webhooks to client apps |

### 4. Route Handlers

| Route Module | Prefix | Endpoints |
|--------------|--------|-----------|
| `checkout.ts` | `/v1` | `POST /v1/checkout` |
| `subscriptions.ts` | `/v1` | `GET/POST /v1/subscriptions/*` |
| `transactions.ts` | `/v1` | `GET/POST /v1/transactions/*` |
| `customers.ts` | `/v1` | `GET/POST /v1/customers/*` |
| `products.ts` | `/v1` | `GET /v1/products` |
| `credits.ts` | `/v1` | `GET/POST /v1/credits/*` |
| `webhooks/lemonsqueezy.ts` | `/webhooks` | `POST /webhooks/lemonsqueezy` |
| `health.ts` | `/` | `GET /health/*` |

---

## Database Schema

### Entity Relationship Diagram

```mermaid
erDiagram
    PROJECTS ||--o{ API_KEYS : has
    PROJECTS ||--o{ PRODUCTS : has
    PROJECTS ||--o{ CUSTOMERS : has
    PROJECTS ||--o{ TRANSACTIONS : has
    PROJECTS ||--o{ SUBSCRIPTIONS : has
    PROJECTS ||--o{ WEBHOOK_DELIVERIES : has
    PROJECTS ||--o{ EMAIL_LOGS : has
    PROJECTS ||--o{ CREDIT_POOLS : has

    CUSTOMERS ||--o{ TRANSACTIONS : makes
    CUSTOMERS ||--o{ SUBSCRIPTIONS : has
    CUSTOMERS ||--o{ CREDIT_POOLS : owns
    CUSTOMERS ||--o{ CREDIT_BALANCES : has

    PRODUCTS ||--o{ TRANSACTIONS : purchased_in
    PRODUCTS ||--o{ SUBSCRIPTIONS : subscribed_to

    CREDIT_POOLS ||--o{ CREDIT_TRANSACTIONS : logs

    PROJECTS {
        uuid id PK
        varchar name
        varchar slug UK
        text webhook_url
        varchar webhook_secret
        varchar from_email
        boolean emails_enabled
        jsonb email_settings
        jsonb metadata
        timestamptz created_at
    }

    API_KEYS {
        uuid id PK
        uuid project_id FK
        varchar key_hash UK
        varchar key_prefix
        varchar name
        boolean is_active
        timestamptz last_used_at
        timestamptz expires_at
        timestamptz created_at
    }

    PRODUCTS {
        uuid id PK
        uuid project_id FK
        varchar ls_product_id
        varchar ls_variant_id
        varchar name
        varchar type
        integer credits_amount
        boolean is_credits_pack
        boolean is_active
        jsonb metadata
    }

    CUSTOMERS {
        uuid id PK
        uuid project_id FK
        varchar external_id
        varchar ls_customer_id
        varchar email
        varchar name
        jsonb metadata
        timestamptz created_at
        timestamptz updated_at
    }

    TRANSACTIONS {
        uuid id PK
        uuid project_id FK
        uuid product_id FK
        uuid customer_id FK
        varchar ls_order_id UK
        varchar status
        integer amount_cents
        integer refunded_amount_cents
        varchar currency
        text receipt_url
        jsonb ls_payload
        jsonb metadata
        timestamptz created_at
        timestamptz refunded_at
    }

    SUBSCRIPTIONS {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        uuid product_id FK
        varchar ls_subscription_id UK
        varchar status
        varchar ls_variant_id
        boolean cancel_at_period_end
        timestamptz current_period_start
        timestamptz current_period_end
        timestamptz trial_ends_at
        integer billing_anchor
        varchar card_brand
        varchar card_last_four
        timestamptz renews_at
        timestamptz paused_at
        timestamptz cancelled_at
    }

    CREDIT_POOLS {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        enum pool_type
        bigint total_credits
        bigint used_credits
        bigint reserved_credits
        timestamptz expires_at
        varchar source_id
        varchar source_type
        varchar source_name
    }

    CREDIT_BALANCES {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        bigint subscription_credits
        bigint purchased_credits
        bigint total_reserved
        timestamptz last_updated_at
    }

    CREDIT_TRANSACTIONS {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        uuid pool_id FK
        enum pool_type
        bigint amount
        bigint balance_after
        bigint total_balance_after
        enum type
        enum source
        varchar reference_type
        varchar reference_id
        text description
        jsonb metadata
        varchar idempotency_key UK
    }
```

### Key Tables Summary

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| `projects` | Tenant configuration | webhook_url, webhook_secret, emails_enabled |
| `api_keys` | API authentication | key_hash, is_active, expires_at |
| `products` | Product catalog | ls_product_id, ls_variant_id, type, credits_amount |
| `customers` | Customer records | external_id, ls_customer_id, email |
| `transactions` | One-time purchases | ls_order_id, status, amount_cents |
| `subscriptions` | Recurring subscriptions | ls_subscription_id, status, current_period_end |
| `credit_pools` | Individual credit pools | pool_type, total_credits, used_credits, expires_at |
| `credit_balances` | Aggregated balances (cache) | subscription_credits, purchased_credits |
| `credit_transactions` | Credit audit log | amount, type, source, idempotency_key |
| `idempotency_keys` | Webhook deduplication | key, event_type, expires_at |
| `webhook_deliveries` | Outbound webhook log | status, attempts, next_retry_at |
| `email_logs` | Email delivery log | template, status, resend_id |

### Row Level Security (RLS)

All tables have RLS enabled with policies:

1. **Service Role**: Full access (for backend operations)
2. **Authenticated Role**: Project-scoped access via `api_key_hash` claim

```sql
-- Example policy pattern
CREATE POLICY "API keys can view their project's customers"
ON customers
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);
```

---

## Data Flows

### 1. Checkout/Purchase Flow

```mermaid
sequenceDiagram
    participant Client as Client App
    participant LP as LemonPay API
    participant DB as PostgreSQL
    participant LS as Lemon Squeezy
    participant User as End User

    Client->>LP: POST /v1/checkout { product_id, customer_email }
    LP->>DB: Validate product exists & is active
    LP->>DB: Create pending transaction
    LP->>LS: Create checkout session
    LS-->>LP: { checkout_url }
    LP-->>Client: { checkout_id, checkout_url }

    Client->>User: Redirect to checkout_url
    User->>LS: Complete payment
    LS->>LP: Webhook: order.completed
    LP->>DB: Update transaction status = 'paid'
    LP->>DB: Create/update customer
    LP->>DB: Grant credits (if credit pack)
    LP->>DB: Queue webhook delivery
    LP-->>LS: 200 OK

    Note over LP: Async webhook worker
    LP->>Client: POST webhook to project.webhook_url
```

### 2. Webhook Processing Flow

```mermaid
flowchart TD
    A[Lemon Squeezy Webhook] --> B{Signature Valid?}
    B -->|No| C[403 Forbidden]
    B -->|Yes| D{Payload Valid?}
    D -->|No| E[400 Bad Request]
    D -->|Yes| F{Already Processed?}
    F -->|Yes| G[Return Cached Result]
    F -->|No| H{Event Type?}

    H -->|order.completed| I[Process Order]
    H -->|subscription.created| J[Create Subscription]
    H -->|subscription.renewed| K[Update + Grant Credits]
    H -->|subscription.cancelled| L[Cancel Subscription]
    H -->|subscription.payment_failed| M[Update Status]
    H -->|order.refunded| N[Process Refund]

    I & J & K & L & M & N --> O[Cache Result]
    O --> P[Queue Email Notification]
    P --> Q[Queue Webhook Delivery]
    Q --> R[Return 200 OK]
```

### 3. Credit System Flow (Dual-Pool)

```mermaid
flowchart LR
    subgraph Grant["Credit Grant Sources"]
        SUB_CREATE[Subscription Created]
        SUB_RENEW[Subscription Renewed]
        PACK_BUY[Credit Pack Purchase]
        API_GRANT[Admin API Grant]
    end

    subgraph Pools["Credit Pools"]
        SUB_POOL[Subscription Pool<br/>May Expire]
        PURCH_POOL[Purchased Pool<br/>Never Expires]
    end

    subgraph Consume["Credit Consumption"]
        API_CONSUME[API Consume Call]
        RESERVE[Reserve Credits]
        RELEASE[Release/Confirm]
    end

    SUB_CREATE --> SUB_POOL
    SUB_RENEW --> SUB_POOL
    PACK_BUY --> PURCH_POOL
    API_GRANT --> SUB_POOL & PURCH_POOL

    API_CONSUME -->|1. Subscription First| SUB_POOL
    API_CONSUME -->|2. Then Purchased| PURCH_POOL

    RESERVE --> SUB_POOL & PURCH_POOL
    RELEASE --> API_CONSUME
```

**Consumption Order**:
1. Subscription credits consumed FIRST (sorted by `expires_at` ASC - soonest expiring first)
2. Purchased credits consumed SECOND (sorted by `created_at` ASC - FIFO)

### 4. Subscription Lifecycle

```mermaid
stateDiagram-v2
    [*] --> trialing: subscription.created (with trial)
    [*] --> active: subscription.created (no trial)

    trialing --> active: Trial ends + payment success
    trialing --> cancelled: Trial cancelled

    active --> paused: subscription.paused
    active --> past_due: subscription.payment_failed
    active --> cancelled: subscription.cancelled (immediate)
    active --> active: subscription.renewed

    paused --> active: subscription.resumed
    paused --> cancelled: Cancel while paused

    past_due --> active: subscription.payment_recovered
    past_due --> cancelled: Max retries exceeded
    past_due --> expired: subscription.expired

    cancelled --> [*]
    expired --> [*]
```

---

## Queue System

### BullMQ Queues

| Queue Name | File | Purpose | Concurrency |
|------------|------|---------|-------------|
| `webhook-delivery` | `/src/queue/webhook.queue.ts` | Deliver webhooks to client apps | 10 |
| `email` | `/src/queue/email.queue.ts` | Send transactional emails | 5 |
| `usage-sync` | `/src/queue/usage.queue.ts` | Sync usage to Lemon Squeezy | 1 |
| `credits` | `/src/queue/credits.queue.ts` | Process credit expiry | 1 |

### Queue Architecture

```mermaid
flowchart TB
    subgraph Producers["Job Producers"]
        WH_PROC[Webhook Processor]
        EMAIL_SVC[Email Service]
        CREDIT_SVC[Credit Service]
        SCHEDULER[Cron Scheduler]
    end

    subgraph Redis["Redis"]
        WH_Q[(webhook-delivery)]
        EMAIL_Q[(email)]
        USAGE_Q[(usage-sync)]
        CREDIT_Q[(credits)]
    end

    subgraph Workers["BullMQ Workers"]
        WH_W[Webhook Worker]
        EMAIL_W[Email Worker]
        USAGE_W[Usage Worker]
        CREDIT_W[Credits Worker]
    end

    subgraph Destinations["Destinations"]
        CLIENT[Client Webhook URL]
        RESEND[Resend API]
        LS_API[Lemon Squeezy API]
        DB[(PostgreSQL)]
    end

    WH_PROC --> WH_Q
    EMAIL_SVC --> EMAIL_Q
    CREDIT_SVC --> CREDIT_Q
    SCHEDULER --> USAGE_Q & CREDIT_Q

    WH_Q --> WH_W --> CLIENT
    EMAIL_Q --> EMAIL_W --> RESEND
    USAGE_Q --> USAGE_W --> LS_API
    CREDIT_Q --> CREDIT_W --> DB
```

### Webhook Delivery Worker

**File**: `/src/queue/webhook.worker.ts`

- **Concurrency**: 10 concurrent jobs
- **Rate Limit**: 100 jobs/minute
- **Retry Strategy**: Exponential backoff (3 attempts)
- **Dead Letter**: Non-retryable 4xx errors moved to DLQ

```typescript
// Job data structure
interface WebhookDeliveryJobData {
  projectId: string;
  eventType: string;
  payload: object;
  webhookUrl: string;
  webhookSecret: string;
  idempotencyKey: string;
}
```

### Scheduled Jobs

| Job | Schedule | Purpose |
|-----|----------|---------|
| `usage-sync` | Every 5 minutes | Sync usage records to Lemon Squeezy |
| `credit-expiry` | Daily | Expire subscription credits past `expires_at` |
| `credit-warnings` | Daily | Send expiry warning emails |

---

## External Integrations

### 1. Lemon Squeezy API

**Client**: `/src/services/lemonsqueezy.ts`

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/checkouts` | POST | Create checkout session |
| `/subscriptions/{id}` | GET/PATCH/DELETE | Manage subscriptions |
| `/variants/{id}` | GET | Get product variant details |
| `/subscription-invoices` | GET/POST | List/generate invoices |
| `/usage-records` | POST | Report metered usage |
| `/subscription-items` | GET | Get subscription items |

**Features**:
- Automatic retry with exponential backoff
- Mock mode for testing (`USE_MOCK_SERVICES=true`)
- Rate limit handling (429 retries)

### 2. Supabase/PostgreSQL

**Client**: `/src/db/client.ts`

- Uses `@supabase/supabase-js` with service role key
- Connection string via `DATABASE_URL`
- RLS policies for multi-tenant isolation

### 3. Redis

**Connection**: `/src/queue/connection.ts`

Used for:
- BullMQ job queues
- Rate limiting counters
- Credit balance caching (1 second TTL)
- Idempotency key storage

### 4. Resend Email

**Client**: `/src/services/email.ts`

- Transactional email delivery
- React Email templates in `/src/templates/emails/`
- PII-safe logging (email hashing)

---

## API Reference

### Authentication

All API requests (except webhooks and health checks) require:

```http
X-API-Key: lp_live_xxxxxxxxxxxxxxxxxxxx
```

Or:

```http
Authorization: Bearer lp_live_xxxxxxxxxxxxxxxxxxxx
```

### Core Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Liveness check |
| `GET` | `/health/ready` | Readiness check with dependencies |
| `POST` | `/v1/checkout` | Create checkout session |
| `GET` | `/v1/subscriptions` | List subscriptions |
| `GET` | `/v1/subscriptions/:id` | Get subscription details |
| `POST` | `/v1/subscriptions/:id/cancel` | Cancel subscription |
| `POST` | `/v1/subscriptions/:id/resume` | Resume cancelled subscription |
| `POST` | `/v1/subscriptions/:id/pause` | Pause subscription |
| `POST` | `/v1/subscriptions/:id/change` | Change subscription plan |
| `GET` | `/v1/transactions` | List transactions |
| `POST` | `/v1/transactions/:id/refund` | Refund transaction |
| `GET` | `/v1/customers/:external_id` | Get customer by external ID |
| `GET` | `/v1/products` | List products |
| `GET` | `/v1/credits/balance` | Get credit balance |
| `POST` | `/v1/credits/consume` | Consume credits |
| `POST` | `/webhooks/lemonsqueezy` | Lemon Squeezy webhook receiver |

### Response Format

**Success**:
```json
{
  "checkout_id": "uuid",
  "checkout_url": "https://...",
  "expires_at": "2024-01-15T12:00:00Z"
}
```

**Error**:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid product_id"
  },
  "meta": {
    "requestId": "req_xxx",
    "timestamp": "2024-01-15T10:00:00Z"
  }
}
```

---

## Security Model

### Authentication Layers

```mermaid
flowchart LR
    A[Request] --> B{Route Type?}
    B -->|Health| C[No Auth]
    B -->|Webhook| D[HMAC Signature]
    B -->|API| E[API Key]

    D --> F{Valid Signature?}
    F -->|Yes| G[Process Webhook]
    F -->|No| H[403 Forbidden]

    E --> I{Valid API Key?}
    I -->|Yes| J[Attach Project Context]
    I -->|No| K[401 Unauthorized]

    J --> L[Rate Limit Check]
    L -->|Pass| M[Process Request]
    L -->|Fail| N[429 Too Many Requests]
```

### API Key Security

- Keys hashed with SHA-256 before storage
- Key format: `lp_live_` or `lp_test_` prefix + random string
- Per-key rate limiting (100 req/min)
- Expiration support
- Last-used tracking

### Webhook Signature Verification

```typescript
// Signature verification (HMAC-SHA256)
const signature = crypto
  .createHmac('sha256', webhookSecret)
  .update(rawBody)
  .digest('hex');
```

### Data Isolation

- **Row Level Security (RLS)** on all tables
- All queries scoped to `project_id`
- API keys can only access their own project's data
- Webhook payloads include `project_id` in custom_data

---

## Key Design Decisions

### 1. Idempotency Handling

**Problem**: Lemon Squeezy may retry webhooks, causing duplicate processing.

**Solution**:
- Store `event_id` in `idempotency_keys` table
- 24-hour TTL for cached results
- Return cached response for duplicates

**File**: `/src/services/idempotency.ts`

### 2. Multi-Tenant Architecture

**Pattern**: Single database with project-scoped isolation

**Benefits**:
- Simpler deployment (single instance)
- Centralized webhook endpoint
- Shared Lemon Squeezy store

**Trade-offs**:
- RLS policies required for data isolation
- All projects share rate limits

### 3. Dual-Pool Credit System

**Rationale**: Different credit types have different behaviors

| Pool Type | Expiry | Source | Consumption Order |
|-----------|--------|--------|-------------------|
| Subscription | May expire (period end) | Subscription created/renewed | First (FIFO by expiry) |
| Purchased | Never expires | Credit pack purchase | Second (FIFO by creation) |

**Benefits**:
- Fair credit usage (use expiring credits first)
- Clear audit trail per pool
- Idempotent grants via `idempotency_key`

### 4. Webhook Delivery with Retry

**Strategy**:
- Queue all outbound webhooks via BullMQ
- Exponential backoff: 3 attempts
- 4xx errors (client errors) go to dead letter queue
- 5xx and network errors retry

### 5. Mock Mode for Development

**Flag**: `USE_MOCK_SERVICES=true`

**Behavior**:
- Skips queue initialization
- Returns mock responses from Lemon Squeezy client
- Uses default values for missing env vars
- Allows running without external dependencies

---

## Glossary

| Term | Definition |
|------|------------|
| **Project** | A tenant in the multi-tenant system, represents a client application |
| **API Key** | Authentication credential for a project (`lp_live_*` or `lp_test_*`) |
| **External ID** | Client application's internal user/customer identifier |
| **LS** | Lemon Squeezy - the payment provider |
| **Variant** | A specific pricing option for a Lemon Squeezy product |
| **Credit Pool** | A bucket of credits with specific type and expiry |
| **Subscription Credits** | Credits that may expire at billing period end |
| **Purchased Credits** | Credits that never expire (one-time purchase) |
| **Idempotency Key** | Unique identifier to prevent duplicate processing |
| **RLS** | Row Level Security - PostgreSQL feature for multi-tenant isolation |

---

## Open Questions

1. **Credit Rollover**: Should unused subscription credits roll over to the next period, or expire? Currently they expire.

2. **Webhook Retry Limits**: Current max attempts is 3. Should this be configurable per project?

3. **Usage Reporting**: The usage sync job runs every 5 minutes. Is this granular enough for metered billing?

4. **Credit Reservations**: Reservations expire after 15 minutes. Should this be configurable?

5. **Admin API**: The admin routes at `/admin/*` return 501 Not Implemented. What admin functionality is needed?

6. **License Keys**: PRD-003 mentions license key support. Is this planned for implementation?

7. **Discount Management**: PRD-004 mentions discount management. What are the requirements?

---

## Appendix: Command Reference

```bash
# Development
npm run dev              # Start with hot reload
npm run typecheck        # TypeScript check
npm run test             # Run tests
npm run test:coverage    # Tests with coverage

# Production
npm run build            # Compile TypeScript
npm start                # Start production server
npm run start:pm2        # Start with PM2

# Docker
npm run docker:up        # Start PostgreSQL + Redis
npm run docker:down      # Stop containers

# Database
npm run db:migrate       # Run migrations
npm run seed             # Seed test data
```

---

*Documentation generated by system analysis on 2026-01-08*
