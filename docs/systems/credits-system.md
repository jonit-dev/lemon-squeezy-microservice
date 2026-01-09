# Credits and Usage-Based Billing System

## Overview

The Credits System implements a dual-pool credit management architecture for tracking and billing usage-based consumption. This system is part of **PRD-002: Credits and Usage-Based Billing System**.

**Purpose**: Enable SaaS applications to track API calls, AI tokens, storage, or other metered resources and bill customers accordingly through a hybrid approach that combines real-time credit management with Lemon Squeezy's billing infrastructure.

**Core Principles**:
- **Dual-Pool Architecture**: Separate pools for subscription credits (may expire) and purchased credits (never expire)
- **Consumption Order**: Subscription credits are consumed first (use-it-or-lose-it), then purchased credits
- **Hybrid Billing**: Real-time balance tracking in this microservice, with usage reporting to Lemon Squeezy for billing
- **Atomic Operations**: PostgreSQL transactions ensure credit operations are consistent

---

## Architecture

### High-Level Architecture

```mermaid
flowchart TB
    subgraph Client["Client Application"]
        API["Your API"]
    end

    subgraph MS["Lemon Squeezy Microservice"]
        subgraph Routes["HTTP Layer"]
            CE["Credits Routes<br/>/v1/credits/*"]
        end

        subgraph Services["Service Layer"]
            CS["CreditService"]
            US["UsageService"]
        end

        subgraph Queue["Queue Layer"]
            CQ["Credits Queue<br/>(BullMQ)"]
            UQ["Usage Queue<br/>(BullMQ)"]
            CW["Credits Worker"]
            UW["Usage Worker"]
        end

        subgraph Data["Data Layer"]
            DB[(PostgreSQL<br/>Supabase)]
            Redis[(Redis Cache)]
        end
    end

    subgraph LS["Lemon Squeezy"]
        LSAPI["LS API"]
        LSWH["LS Webhooks"]
    end

    API -->|"Check balance<br/>Consume credits"| CE
    CE --> CS
    CS --> DB
    CS --> Redis

    US -->|"Report usage"| LSAPI
    LSWH -->|"subscription.created<br/>subscription.renewed<br/>order.completed"| CS

    CQ --> CW
    UQ --> UW
    CW --> CS
    UW --> US
```

### Dual-Pool Credit Model

```
+-------------------------------------------------------------+
|                    Customer Credit Balance                   |
+-------------------------------------------------------------+
|                                                              |
|   +---------------------+    +---------------------+         |
|   |  SUBSCRIPTION POOL  |    |   PURCHASED POOL    |         |
|   |  -----------------  |    |  -----------------  |         |
|   |  Credits: 800       |    |  Credits: 500       |         |
|   |  Expires: Feb 1     |    |  Expires: NEVER     |         |
|   |  Source: Pro Plan   |    |  Source: Credit     |         |
|   |                     |    |          Packs      |         |
|   |  >>> CONSUMED >>>   |    |  >>> CONSUMED >>>   |         |
|   |  >>> FIRST    >>>   |    |  >>> SECOND   >>>   |         |
|   +---------------------+    +---------------------+         |
|                                                              |
|   Total Available: 1,300 credits                             |
+-------------------------------------------------------------+
```

| Credit Type | Source | Expiry | Consumption Order |
|-------------|--------|--------|-------------------|
| **Subscription Credits** | Granted with subscription plans on creation/renewal | May expire on renewal cycle | Consumed **FIRST** |
| **Purchased Credits** | One-time credit pack purchases | **Never expire** | Consumed **SECOND** |

---

## Database Schema

**Migration File**: `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/004_credits_system.sql`

### Tables

#### credit_pools

Individual credit pools for the dual-pool system.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `project_id` | UUID | Reference to projects table |
| `customer_id` | UUID | Reference to customers table |
| `pool_type` | ENUM | `'subscription'` or `'purchased'` |
| `total_credits` | BIGINT | Total credits granted to this pool |
| `used_credits` | BIGINT | Credits consumed from this pool |
| `reserved_credits` | BIGINT | Credits reserved for in-flight operations |
| `expires_at` | TIMESTAMPTZ | Expiry date (NULL for purchased pools) |
| `source_id` | VARCHAR(255) | subscription_id or order_id |
| `source_type` | VARCHAR(50) | `'subscription'`, `'order'`, or `'admin'` |
| `source_name` | VARCHAR(255) | Human-readable source name |
| `created_at` | TIMESTAMPTZ | Creation timestamp |
| `updated_at` | TIMESTAMPTZ | Last update timestamp |

**Key Constraints**:
- Unique on `(project_id, customer_id, pool_type, source_id)`
- `total_credits >= 0`
- `used_credits >= 0`
- `reserved_credits >= 0`
- `used_credits + reserved_credits <= total_credits`

#### credit_balances

Aggregated balance cache for quick lookups.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `project_id` | UUID | Reference to projects table |
| `customer_id` | UUID | Reference to customers table |
| `subscription_credits` | BIGINT | Sum of available subscription pool credits |
| `purchased_credits` | BIGINT | Sum of available purchased pool credits |
| `total_reserved` | BIGINT | Total reserved credits across all pools |
| `last_updated_at` | TIMESTAMPTZ | Last sync timestamp |
| `created_at` | TIMESTAMPTZ | Creation timestamp |

**Key Constraint**: Unique on `(project_id, customer_id)`

#### credit_transactions

Audit log of all credit operations.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `project_id` | UUID | Reference to projects table |
| `customer_id` | UUID | Reference to customers table |
| `pool_id` | UUID | Reference to credit_pools table |
| `pool_type` | ENUM | `'subscription'` or `'purchased'` |
| `amount` | BIGINT | Credit amount (positive for grants, negative for consumption) |
| `balance_after` | BIGINT | Pool balance after transaction |
| `total_balance_after` | BIGINT | Total customer balance after transaction |
| `type` | ENUM | `'grant'`, `'consume'`, `'refund'`, `'expire'`, `'adjustment'`, `'purchase'` |
| `source` | ENUM | `'subscription_created'`, `'subscription_renewal'`, `'credit_pack'`, `'api'`, `'admin'`, `'expiry'`, `'refund'` |
| `reference_type` | VARCHAR(50) | `'subscription'`, `'order'`, or `'manual'` |
| `reference_id` | VARCHAR(255) | External reference ID |
| `description` | TEXT | Human-readable description |
| `metadata` | JSONB | Additional metadata |
| `idempotency_key` | VARCHAR(255) | Prevents duplicate operations |
| `created_at` | TIMESTAMPTZ | Transaction timestamp |

**Key Constraint**: Unique on `idempotency_key` (prevents duplicate webhook grants)

#### usage_records

Usage records for syncing to Lemon Squeezy.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `project_id` | UUID | Reference to projects table |
| `customer_id` | UUID | Reference to customers table |
| `subscription_id` | UUID | Reference to subscriptions table |
| `ls_subscription_item_id` | VARCHAR(255) | Lemon Squeezy subscription item ID |
| `quantity` | BIGINT | Usage quantity |
| `action` | VARCHAR(20) | `'increment'` or `'set'` |
| `reported_to_ls` | BOOLEAN | Whether synced to Lemon Squeezy |
| `ls_usage_record_id` | VARCHAR(255) | Lemon Squeezy usage record ID |
| `reported_at` | TIMESTAMPTZ | When reported to LS |
| `period_start` | TIMESTAMPTZ | Billing period start |
| `period_end` | TIMESTAMPTZ | Billing period end |
| `created_at` | TIMESTAMPTZ | Creation timestamp |

### Indexes

```sql
-- Credit pools
idx_credit_pools_customer ON credit_pools(project_id, customer_id)
idx_credit_pools_consumption ON credit_pools(project_id, customer_id, pool_type, expires_at)
    WHERE (total_credits - used_credits - reserved_credits) > 0
idx_credit_pools_expiry ON credit_pools(expires_at)
    WHERE expires_at IS NOT NULL AND (total_credits - used_credits - reserved_credits) > 0

-- Credit balances
idx_credit_balances_customer ON credit_balances(project_id, customer_id)

-- Credit transactions
idx_credit_transactions_customer ON credit_transactions(project_id, customer_id, created_at DESC)
idx_credit_transactions_pool ON credit_transactions(pool_id, created_at DESC)
idx_credit_transactions_idempotency ON credit_transactions(idempotency_key)
    WHERE idempotency_key IS NOT NULL

-- Usage records
idx_usage_records_unreported ON usage_records(reported_to_ls) WHERE reported_to_ls = FALSE
idx_usage_records_customer ON usage_records(project_id, customer_id, created_at DESC)
```

### Database Functions

#### sync_credit_balance(p_project_id, p_customer_id)

Recalculates and updates the `credit_balances` table from `credit_pools`.

---

## Component Details

### CreditService

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/services/credits.ts`

The core service for credit management operations.

#### Key Methods

| Method | Description |
|--------|-------------|
| `getBalance(projectId, customerId)` | Get customer credit balance with Redis caching |
| `grantSubscriptionCredits(options)` | Grant credits to subscription pool (may expire) |
| `grantPurchasedCredits(options)` | Grant credits to purchased pool (never expires) |
| `grantCredits(options)` | Generic grant method with idempotency |
| `consumeCredits(options)` | Consume credits using dual-pool priority |
| `reserveCredits(...)` | Reserve credits for in-flight operations |
| `releaseReservation(...)` | Release or consume reserved credits |
| `listPools(projectId, customerId)` | List all credit pools for a customer |
| `listTransactions(...)` | List credit transactions with pagination |
| `syncBalance(projectId, customerId)` | Sync aggregated balance table |
| `processExpiredCredits(projectId)` | Process expired subscription credits |

#### Credit Consumption Algorithm

```typescript
// 1. Get pools ordered for consumption:
//    - Subscription pools: ordered by expires_at ASC (soonest expiring first)
//    - Purchased pools: ordered by created_at ASC (FIFO)

// 2. Consume from pools in order:
for (const pool of sortedPools) {
    if (remaining <= 0) break;

    const available = pool.total_credits - pool.used_credits - pool.reserved_credits;
    const toConsume = Math.min(available, remaining);

    // Update pool and record transaction
    // ...

    remaining -= toConsume;
}
```

#### Error Classes

| Error | Description |
|-------|-------------|
| `InsufficientCreditsError` | Thrown when requested amount exceeds available balance |
| `DuplicateOperationError` | Thrown when idempotency key already exists |

### UsageService

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/services/usage.ts`

Handles usage recording and syncing to Lemon Squeezy.

#### Key Methods

| Method | Description |
|--------|-------------|
| `recordUsage(input)` | Record usage locally (optionally consumes credits) |
| `syncUsageToLS(projectId?)` | Batch sync unreported records to Lemon Squeezy |
| `getUsageStats(projectId, customerId, options?)` | Get usage statistics |

#### Usage Actions

```typescript
type UsageAction = 'api_call' | 'ai_tokens' | 'storage' | 'compute' | 'bandwidth' | 'custom';
```

---

## Queue System

### Credits Queue

**Files**:
- `/home/joao/projects/lemon-squeezy-microservice/src/queue/credits.queue.ts`
- `/home/joao/projects/lemon-squeezy-microservice/src/queue/credits.worker.ts`

Handles scheduled credit expiry processing.

#### Scheduled Jobs

| Job | Schedule | Description |
|-----|----------|-------------|
| `process-expired-credits` | Daily at 00:00 UTC | Process and expire subscription credits past their expiry date |
| `send-expiry-warnings` | Daily at 09:00 UTC | Send email warnings for credits expiring in 7 days |

#### Job Configuration

```typescript
{
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 60000, // 1 minute base delay
  },
  removeOnComplete: { age: 86400, count: 100 }, // 24 hours
  removeOnFail: { age: 604800 }, // 7 days
}
```

### Usage Queue

**Files**:
- `/home/joao/projects/lemon-squeezy-microservice/src/queue/usage.queue.ts`
- `/home/joao/projects/lemon-squeezy-microservice/src/queue/usage.worker.ts`

Handles periodic usage syncing to Lemon Squeezy.

#### Scheduled Jobs

| Job | Schedule | Description |
|-----|----------|-------------|
| `usage-sync-scheduled` | Every 5 minutes | Batch sync unreported usage records to Lemon Squeezy |

---

## API Endpoints

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/routes/credits.ts`

All endpoints require API key authentication and are rate-limited.

### GET /v1/credits/balance

Get customer credit balance with pool breakdown.

**Query Parameters**:
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `customer_id` | UUID | One of these required | Internal customer ID |
| `external_id` | string | One of these required | External customer ID |

**Response**:
```json
{
  "subscription_credits": 800,
  "purchased_credits": 500,
  "total_available": 1300,
  "total_reserved": 0,
  "subscription_expires_at": "2024-02-01T00:00:00Z"
}
```

### POST /v1/credits/consume

Consume credits (subscription first, then purchased).

**Request Body**:
```json
{
  "customer_id": "uuid",
  "amount": 150,
  "description": "API call usage",
  "metadata": {}
}
```

**Response** (200):
```json
{
  "success": true,
  "consumed": 150,
  "consumed_from": [
    { "pool_type": "subscription", "pool_id": "uuid", "amount": 100 },
    { "pool_type": "purchased", "pool_id": "uuid", "amount": 50 }
  ],
  "remaining": {
    "subscription_credits": 0,
    "purchased_credits": 450,
    "total_available": 450,
    "total_reserved": 0,
    "subscription_expires_at": null
  }
}
```

**Error Response** (402):
```json
{
  "error": "insufficient_credits",
  "message": "Insufficient credits: available 100, requested 150",
  "available": 100,
  "requested": 150
}
```

### POST /v1/credits/grant

Admin: Grant credits manually.

**Request Body**:
```json
{
  "customer_id": "uuid",
  "amount": 500,
  "pool_type": "purchased",
  "description": "Promotional credits",
  "expires_at": "2024-12-31T23:59:59Z",
  "idempotency_key": "promo-2024-abc123",
  "metadata": {}
}
```

**Response** (201):
```json
{
  "success": true,
  "granted": 500,
  "pool_type": "purchased",
  "pool_id": "uuid",
  "new_balance": { ... }
}
```

### GET /v1/credits/pools

List individual credit pools for a customer.

**Response**:
```json
{
  "data": [
    {
      "id": "uuid",
      "pool_type": "subscription",
      "total_credits": 1000,
      "used_credits": 200,
      "reserved_credits": 0,
      "available_credits": 800,
      "expires_at": "2024-02-01T00:00:00Z",
      "source_name": "Pro Plan",
      "created_at": "2024-01-01T00:00:00Z"
    }
  ]
}
```

### GET /v1/credits/transactions

List credit transactions with pagination.

**Query Parameters**:
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `customer_id` | UUID | - | Customer ID |
| `pool_type` | string | - | Filter by pool type |
| `page` | number | 1 | Page number |
| `per_page` | number | 20 | Items per page (max 100) |

**Response**:
```json
{
  "data": [
    {
      "id": "uuid",
      "pool_type": "subscription",
      "amount": -100,
      "balance_after": 700,
      "total_balance_after": 1200,
      "type": "consume",
      "source": "api",
      "description": "API call usage",
      "created_at": "2024-01-15T10:30:00Z"
    }
  ],
  "pagination": {
    "total": 45,
    "page": 1,
    "perPage": 20,
    "totalPages": 3
  }
}
```

### POST /v1/credits/reserve

Reserve credits for an in-flight operation.

**Request Body**:
```json
{
  "customer_id": "uuid",
  "amount": 100,
  "operation_id": "op_abc123"
}
```

**Response**:
```json
{
  "reservation_id": "op_abc123",
  "expires_at": "2024-01-15T11:00:00Z",
  "reserved_from": [
    { "pool_id": "uuid", "pool_type": "subscription", "amount": 100 }
  ]
}
```

### POST /v1/credits/release

Release reserved credits (either consume or release back).

**Request Body**:
```json
{
  "reservation_id": "op_abc123",
  "consume": true,
  "reserved_from": [
    { "pool_id": "uuid", "amount": 100 }
  ]
}
```

**Response**:
```json
{
  "released": 100,
  "consumed": 100
}
```

---

## Webhook Integration

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/services/webhook-processor.ts`

### Credit Grant Events

| Event | Pool Type | Expiry | Idempotency Key |
|-------|-----------|--------|-----------------|
| `subscription.created` | subscription | `currentPeriodEnd` | `sub:{id}:created` |
| `subscription.renewed` | subscription | `currentPeriodEnd` | `sub:{id}:renewed:{periodKey}` |
| `order.completed` (credit pack) | purchased | Never | `order:{identifier}` |

### Credit Source Detection

1. **Explicit in custom_data**: `custom_data.credits_amount` takes priority
2. **Product lookup**: Check `products.credits_amount` and `products.is_credits_pack`

### Credit Pack Detection

Products are identified as credit packs when:
- `products.is_credits_pack = true` (preferred method)
- OR `custom_data.credits_amount` is specified in the order

---

## Data Flow Diagrams

### Credit Consumption Flow

```mermaid
sequenceDiagram
    participant C as Client API
    participant CE as Credits Endpoint
    participant CS as Credit Service
    participant Redis as Redis Cache
    participant DB as PostgreSQL

    C->>CE: POST /credits/consume {amount: 150}
    CE->>CS: consumeCredits(customerId, 150)
    CS->>Redis: GET balance:{customerId}

    alt Cache Hit
        Redis-->>CS: {subscription: 100, purchased: 500, total: 600}
    else Cache Miss
        CS->>DB: SELECT * FROM credit_balances
        DB-->>CS: {subscription: 100, purchased: 500}
        CS->>Redis: SET balance:{customerId}
    end

    alt Sufficient Credits (150 <= 600)
        CS->>DB: BEGIN TRANSACTION
        Note over CS,DB: Consume from subscription pool first (100)
        CS->>DB: UPDATE credit_pools SET used += 100 WHERE pool_type='subscription'
        CS->>DB: INSERT INTO credit_transactions (amount=-100)
        Note over CS,DB: Remaining 50 from purchased pool
        CS->>DB: UPDATE credit_pools SET used += 50 WHERE pool_type='purchased'
        CS->>DB: INSERT INTO credit_transactions (amount=-50)
        CS->>DB: UPDATE credit_balances (sync)
        CS->>DB: COMMIT
        CS->>Redis: DEL balance:{customerId}
        CS-->>CE: {success: true, consumed: 150, remaining: {total: 450}}
    else Insufficient Credits
        CS-->>CE: InsufficientCreditsError
    end

    CE-->>C: Response
```

### Subscription Credit Grant Flow

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as Webhook Processor
    participant CS as Credit Service
    participant DB as PostgreSQL

    LS->>WH: subscription.created
    WH->>WP: processSubscriptionCreated()
    WP->>WP: Extract credits from custom_data or product
    WP->>CS: grantCredits(poolType='subscription', expiresAt=periodEnd)
    CS->>DB: Check idempotency_key

    alt New Grant
        CS->>DB: BEGIN TRANSACTION
        CS->>DB: UPSERT credit_pools (pool_type='subscription')
        CS->>DB: INSERT INTO credit_transactions
        CS->>DB: UPSERT credit_balances
        CS->>DB: COMMIT
        CS-->>WP: {granted: amount, pool_type: 'subscription'}
    else Duplicate
        CS-->>WP: DuplicateOperationError (skipped)
    end

    WP-->>WH: Success
```

### Usage Sync Flow

```mermaid
sequenceDiagram
    participant CQ as Usage Queue
    participant UW as Usage Worker
    participant US as Usage Service
    participant DB as PostgreSQL
    participant LS as Lemon Squeezy API

    Note over CQ: Every 5 minutes
    CQ->>UW: Process usage-sync job
    UW->>US: syncUsageToLS()
    US->>DB: SELECT * FROM usage_records WHERE reported_to_ls = FALSE

    loop For each subscription
        US->>US: Group records by subscription_id
        US->>US: Calculate total quantity
        US->>LS: POST /usage-records (subscriptionItemId, quantity)
        LS-->>US: Created usage record
        US->>DB: UPDATE usage_records SET reported_to_ls = TRUE
    end

    US-->>UW: {synced: 45, failed: 2}
    UW-->>CQ: Job complete
```

---

## Validation Schemas

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/validators/credits.ts`

Uses Zod for request/response validation.

### Key Schemas

| Schema | Purpose |
|--------|---------|
| `creditBalanceQuerySchema` | Validate balance query parameters |
| `creditConsumeRequestSchema` | Validate consume request body |
| `creditGrantRequestSchema` | Validate grant request body |
| `creditReserveRequestSchema` | Validate reserve request body |
| `creditReleaseRequestSchema` | Validate release request body |
| `creditPoolsQuerySchema` | Validate pools query parameters |
| `creditTransactionsQuerySchema` | Validate transactions query parameters |

---

## TypeScript Types

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/db/types.ts`

### Core Types

```typescript
type CreditPoolType = 'subscription' | 'purchased';

type CreditTransactionType =
  | 'grant' | 'consume' | 'refund'
  | 'expire' | 'adjustment' | 'purchase';

type CreditSourceType =
  | 'subscription_created' | 'subscription_renewal'
  | 'credit_pack' | 'api' | 'admin' | 'expiry' | 'refund';

interface CustomerCreditBalance {
  subscription_credits: number;
  purchased_credits: number;
  total_available: number;
  total_reserved: number;
  subscription_expires_at: string | null;
}

interface CreditConsumeResult {
  success: boolean;
  consumed: number;
  consumed_from: Array<{
    pool_type: CreditPoolType;
    pool_id: string;
    amount: number;
  }>;
  remaining: CustomerCreditBalance;
}

interface CreditGrantResult {
  success: boolean;
  granted: number;
  pool_type: CreditPoolType;
  pool_id: string;
  new_balance: CustomerCreditBalance;
}
```

---

## Configuration

### Environment Variables

```env
# Credit System (proposed)
CREDITS_CACHE_TTL_MS=100           # Redis cache TTL
CREDITS_RESERVATION_TTL_MINUTES=15 # Max time for reserved credits
CREDITS_EXPIRY_WARNING_DAYS=7      # Days before expiry to warn
CREDITS_USAGE_SYNC_INTERVAL_MS=300000 # 5 minutes
```

### Current Defaults

| Setting | Value | Location |
|---------|-------|----------|
| Cache TTL | 1 second | `CreditService` constant |
| Cache Prefix | `credits:balance:` | `CreditService` constant |
| Reservation TTL | 15 minutes | `CreditService.reserveCredits()` |
| Usage Sync Interval | 5 minutes | `usage.queue.ts` |
| Expiry Warning Days | 7 days | `credits.worker.ts` |

---

## Integration Points

### Lemon Squeezy API

**File**: `/home/joao/projects/lemon-squeezy-microservice/src/services/lemonsqueezy.ts`

| Method | Purpose |
|--------|---------|
| `createUsageRecord(subscriptionItemId, quantity, action)` | Report usage for metered billing |
| `getSubscriptionItems(subscriptionId)` | Get subscription items for usage reporting |

### Email Notifications

The credits worker integrates with the email queue to send:
- Credit expiry warning emails (7 days before expiry)
- Template: `credits_expiring`

---

## Open Questions and TODOs

1. **Refund Handling**: When an order is refunded, should credits be automatically deducted? Currently, refund handling for credits is not fully implemented.

2. **Concurrent Operations**: While the service uses PostgreSQL transactions, there's no explicit row-level locking for high-concurrency scenarios.

3. **Credit Transfer**: No mechanism exists for transferring credits between customers or pools.

4. **Audit Trail**: Consider adding more detailed audit logging for compliance requirements.

5. **Rate Limiting on Consumption**: Should there be per-operation rate limits on credit consumption separate from API rate limits?

---

## File Reference

| File | Purpose |
|------|---------|
| `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/004_credits_system.sql` | Database migration |
| `/home/joao/projects/lemon-squeezy-microservice/src/db/types.ts` | TypeScript types for database schema |
| `/home/joao/projects/lemon-squeezy-microservice/src/services/credits.ts` | CreditService implementation |
| `/home/joao/projects/lemon-squeezy-microservice/src/services/usage.ts` | UsageService implementation |
| `/home/joao/projects/lemon-squeezy-microservice/src/routes/credits.ts` | HTTP API routes |
| `/home/joao/projects/lemon-squeezy-microservice/src/validators/credits.ts` | Zod validation schemas |
| `/home/joao/projects/lemon-squeezy-microservice/src/queue/credits.queue.ts` | BullMQ queue for credit expiry |
| `/home/joao/projects/lemon-squeezy-microservice/src/queue/credits.worker.ts` | Worker for credit expiry jobs |
| `/home/joao/projects/lemon-squeezy-microservice/src/queue/usage.queue.ts` | BullMQ queue for usage sync |
| `/home/joao/projects/lemon-squeezy-microservice/src/queue/usage.worker.ts` | Worker for usage sync jobs |
| `/home/joao/projects/lemon-squeezy-microservice/src/services/webhook-processor.ts` | Webhook integration for credit grants |
| `/home/joao/projects/lemon-squeezy-microservice/src/services/lemonsqueezy.ts` | Lemon Squeezy API client |
| `/home/joao/projects/lemon-squeezy-microservice/docs/prds/PRD-002-credits-usage-billing.md` | Product Requirements Document |
