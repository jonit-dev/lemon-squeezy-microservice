# PRD-002: Credits & Usage-Based Billing System

`Complexity: 8 -> HIGH mode`

---

## 1. Context

**Problem:** The microservice lacks support for usage-based billing (metered billing) and credit-based consumption tracking. Many SaaS products need to track API calls, AI tokens, storage, or other metered resources and bill customers accordingly.

**Files Analyzed:**
- `src/db/types.ts` - Has CreditTransaction and CreditBalance types (unused)
- `src/services/` - No credit or usage services exist
- Lemon Squeezy docs - Usage Records API, Subscription Items API

**Current Behavior:**
- Products can have `credits_amount` field but it's not used
- CreditTransaction and CreditBalance types defined but not implemented
- No usage tracking or reporting
- No integration with Lemon Squeezy usage-based billing

**Key Decision - Credit Sources (Dual-Pool System):**

This system supports **two types of credit acquisition**:

| Credit Type | Source | Expiry | Consumption Order |
|-------------|--------|--------|-------------------|
| **Subscription Credits** | Granted with subscription plans on creation/renewal | May expire on renewal cycle | Consumed **FIRST** |
| **Purchased Credits** | One-time credit pack purchases (not tied to subscription) | **Never expire** | Consumed **SECOND** |

**Why Dual Pools?**
- Subscription credits are "use it or lose it" - consumed first to maximize value
- Purchased credits are customer's investment - never expire, serve as backup
- Clear accounting separation for financial/reporting purposes
- Customers can top-up anytime without changing subscription

**Key Decision - Where to Track Credits:**

| Option | Pros | Cons |
|--------|------|------|
| **Lemon Squeezy Only** | Single source of truth, auto-billing | No real-time balance, can't prevent over-usage |
| **This Microservice Only** | Real-time, preventable, flexible | Manual billing sync needed |
| **Hybrid (Recommended)** | Best of both: real-time + auto-billing | More complex, needs reconciliation |

**Recommendation: Hybrid Approach**
- This microservice is the **real-time source of truth** for credit balances
- Report usage to Lemon Squeezy for **billing purposes**
- Webhook events from LS confirm charges, trigger reconciliation
- Allows credit grants, adjustments, and over-usage prevention

---

## 2. Solution

**Approach:**
- Create credits database tables (pools, balances, transactions, usage)
- Implement CreditService for dual-pool balance management with atomic operations
- Add UsageService for tracking and reporting usage to Lemon Squeezy
- Create REST API endpoints for credit operations
- Webhook handlers for credit grants on subscription AND one-time purchases

**Architecture Diagram:**

```mermaid
flowchart TB
    subgraph Client["Client Application"]
        API["Your API"]
    end

    subgraph MS["This Microservice"]
        CE["Credits Endpoints"]
        CS["Credit Service"]
        US["Usage Service"]
        DB[(PostgreSQL)]
        Redis[(Redis Cache)]
    end

    subgraph LS["Lemon Squeezy"]
        LSAPI["LS API"]
        LSWH["LS Webhooks"]
    end

    API -->|"Check balance\nConsume credits"| CE
    CE --> CS
    CS --> DB
    CS --> Redis

    US -->|"Report usage"| LSAPI
    LSWH -->|"subscription_payment_success\norder.completed"| CS
    CS -->|"Grant to pools"| DB
```

**Dual-Pool Credit Model:**

```
┌─────────────────────────────────────────────────────────────┐
│                    Customer Credit Balance                   │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│   ┌─────────────────────┐    ┌─────────────────────┐        │
│   │  SUBSCRIPTION POOL  │    │   PURCHASED POOL    │        │
│   │  ─────────────────  │    │  ─────────────────  │        │
│   │  Credits: 800       │    │  Credits: 500       │        │
│   │  Expires: Feb 1     │    │  Expires: NEVER     │        │
│   │  Source: Pro Plan   │    │  Source: Credit     │        │
│   │                     │    │          Packs      │        │
│   │  >>> CONSUMED >>>   │    │  >>> CONSUMED >>>   │        │
│   │  >>> FIRST    >>>   │    │  >>> SECOND   >>>   │        │
│   └─────────────────────┘    └─────────────────────┘        │
│                                                              │
│   Total Available: 1,300 credits                            │
└─────────────────────────────────────────────────────────────┘
```

**Key Decisions:**
- [x] Atomic credit operations using PostgreSQL transactions
- [x] Redis cache for hot balance lookups (100ms TTL)
- [x] Usage reported to LS in batches (every 5 minutes or on threshold)
- [x] Soft limits (warning at 80%) and hard limits (block at 0)
- [x] Credits are project-scoped (multi-tenant)
- [x] **Dual-pool system**: Subscription credits consumed first, purchased credits second
- [x] **Subscription credits**: May expire on renewal cycle
- [x] **Purchased credits**: Never expire, persist until consumed

**Data Changes:**

```sql
-- Credit pools table (separate pools for subscription vs purchased credits)
CREATE TABLE credit_pools (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    pool_type VARCHAR(20) NOT NULL, -- 'subscription' or 'purchased'
    total_credits BIGINT NOT NULL DEFAULT 0,
    used_credits BIGINT NOT NULL DEFAULT 0,
    reserved_credits BIGINT NOT NULL DEFAULT 0, -- For in-flight operations
    expires_at TIMESTAMP WITH TIME ZONE, -- NULL for purchased (never expires)
    source_id VARCHAR(255), -- subscription_id for subscription pools, order_id for purchased
    source_type VARCHAR(50), -- 'subscription', 'order', 'admin'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(project_id, customer_id, pool_type, source_id)
);

-- Credit balances view (aggregated view across all pools)
-- This provides a quick lookup for total available credits
CREATE TABLE credit_balances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    subscription_credits BIGINT NOT NULL DEFAULT 0, -- Sum from subscription pools
    purchased_credits BIGINT NOT NULL DEFAULT 0,    -- Sum from purchased pools
    total_reserved BIGINT NOT NULL DEFAULT 0,       -- Total reserved across pools
    last_updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(project_id, customer_id)
);

-- Credit transactions table
CREATE TABLE credit_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    pool_id UUID REFERENCES credit_pools(id), -- Which pool was affected
    pool_type VARCHAR(20) NOT NULL, -- 'subscription' or 'purchased'
    amount BIGINT NOT NULL, -- Positive for grants, negative for consumption
    balance_after BIGINT NOT NULL, -- Balance in that specific pool after transaction
    total_balance_after BIGINT NOT NULL, -- Total balance across all pools after transaction
    type VARCHAR(50) NOT NULL, -- 'grant', 'consume', 'refund', 'expire', 'adjustment', 'purchase'
    source VARCHAR(50) NOT NULL, -- 'subscription_renewal', 'subscription_created', 'credit_pack', 'api', 'admin', 'expiry'
    reference_type VARCHAR(50), -- 'subscription', 'order', 'manual'
    reference_id VARCHAR(255),
    description TEXT,
    metadata JSONB DEFAULT '{}',
    idempotency_key VARCHAR(255), -- Prevent duplicate grants
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(idempotency_key) WHERE idempotency_key IS NOT NULL
);

-- Usage records table (for LS sync)
CREATE TABLE usage_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    subscription_id UUID REFERENCES subscriptions(id),
    ls_subscription_item_id VARCHAR(255),
    quantity BIGINT NOT NULL,
    action VARCHAR(20) NOT NULL DEFAULT 'increment', -- 'increment' or 'set'
    reported_to_ls BOOLEAN DEFAULT FALSE,
    ls_usage_record_id VARCHAR(255),
    reported_at TIMESTAMP WITH TIME ZONE,
    period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    period_end TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_credit_pools_customer ON credit_pools(project_id, customer_id);
CREATE INDEX idx_credit_pools_consumption ON credit_pools(project_id, customer_id, pool_type, expires_at)
    WHERE (total_credits - used_credits - reserved_credits) > 0;
CREATE INDEX idx_credit_balances_customer ON credit_balances(project_id, customer_id);
CREATE INDEX idx_credit_transactions_customer ON credit_transactions(project_id, customer_id, created_at DESC);
CREATE INDEX idx_credit_transactions_pool ON credit_transactions(pool_id, created_at DESC);
CREATE INDEX idx_usage_records_unreported ON usage_records(reported_to_ls) WHERE reported_to_ls = FALSE;
```

**Pool Consumption Order (Critical Logic):**

When consuming credits, the system follows this order:
1. **Subscription pools** - ordered by `expires_at ASC` (soonest expiring first)
2. **Purchased pools** - ordered by `created_at ASC` (oldest first, FIFO)

```sql
-- Example: Consume 150 credits, customer has subscription(100) + purchased(500)
-- Result: subscription pool depleted (100), purchased pool reduced by 50
```

---

## 3. Sequence Flow

### Credit Check & Consume Flow (Dual-Pool)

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
        CS->>DB: INSERT INTO credit_transactions (pool_type='subscription', amount=-100)
        Note over CS,DB: Remaining 50 from purchased pool
        CS->>DB: UPDATE credit_pools SET used += 50 WHERE pool_type='purchased'
        CS->>DB: INSERT INTO credit_transactions (pool_type='purchased', amount=-50)
        CS->>DB: UPDATE credit_balances (sync aggregates)
        CS->>DB: COMMIT
        CS->>Redis: INVALIDATE balance:{customerId}
        CS-->>CE: {success: true, consumed: 150, remaining: {subscription: 0, purchased: 450, total: 450}}
    else Insufficient Credits
        CS-->>CE: {success: false, error: 'INSUFFICIENT_CREDITS', available: 600, requested: 700}
    end

    CE-->>C: Response
```

### Credit Grant on Subscription (Renewal/Created)

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as Webhook Processor
    participant CS as Credit Service
    participant DB as PostgreSQL

    LS->>WH: subscription_payment_success
    WH->>WP: processEvent()
    WP->>WP: Extract product.credits_amount
    WP->>CS: grantCredits(customerId, amount, 'subscription', subscriptionId)
    CS->>DB: Check idempotency_key

    alt New Grant
        CS->>DB: BEGIN TRANSACTION
        Note over CS,DB: Create/update subscription pool
        CS->>DB: UPSERT credit_pools (pool_type='subscription')
        CS->>DB: INSERT INTO credit_transactions
        CS->>DB: UPDATE credit_balances (sync aggregates)
        CS->>DB: COMMIT
        CS-->>WP: {granted: amount, pool_type: 'subscription'}
    else Duplicate
        CS-->>WP: {skipped: 'duplicate'}
    end

    WP-->>WH: Success
```

### Credit Pack Purchase (One-Time, Never Expires)

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as Webhook Processor
    participant CS as Credit Service
    participant DB as PostgreSQL

    LS->>WH: order.completed
    WH->>WP: processEvent()
    WP->>WP: Check if product is credit_pack type

    alt Is Credit Pack Product
        WP->>WP: Extract product.credits_amount
        WP->>CS: grantCredits(customerId, amount, 'purchased', orderId)
        CS->>DB: Check idempotency_key

        alt New Grant
            CS->>DB: BEGIN TRANSACTION
            Note over CS,DB: Create new purchased pool (never expires)
            CS->>DB: INSERT credit_pools (pool_type='purchased', expires_at=NULL)
            CS->>DB: INSERT INTO credit_transactions
            CS->>DB: UPDATE credit_balances (sync aggregates)
            CS->>DB: COMMIT
            CS-->>WP: {granted: amount, pool_type: 'purchased'}
        else Duplicate
            CS-->>WP: {skipped: 'duplicate'}
        end
    else Regular Product
        WP->>WP: Process as normal order
    end

    WP-->>WH: Success
```

---

## 4. Execution Phases

### Phase 1: Database Schema - Create credit tables with dual-pool support

**Files (max 5):**
- `src/supabase/migrations/004_credits_system.sql` - Create tables
- `src/db/types.ts` - Add/update credit types

**Implementation:**
- [ ] Create credit_pools table with pool_type (subscription/purchased)
- [ ] Create credit_balances table (aggregated view)
- [ ] Create credit_transactions table with pool reference and idempotency
- [ ] Create usage_records table for LS sync
- [ ] Add appropriate indexes including consumption optimization index
- [ ] Update TypeScript types to match schema (CreditPool, CreditBalance, CreditTransaction)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/credits-schema.spec.ts` | `should create credit tables` | All 4 tables exist with correct columns |
| `src/__tests__/db/credits-schema.spec.ts` | `should enforce unique pool per customer+type+source` | Duplicate pool insert fails |
| `src/__tests__/db/credits-schema.spec.ts` | `should enforce unique balance per customer` | Duplicate balance insert fails |

**User Verification:**
- Action: Run migration, inspect database
- Expected: Four new tables created (credit_pools, credit_balances, credit_transactions, usage_records)

**CHECKPOINT** - Reply "continue" to proceed to Phase 2

---

### Phase 2: Credit Service Core - Dual-pool balance management with atomic operations

**Files (max 5):**
- `src/services/credits.ts` - New CreditService class with dual-pool logic
- `src/utils/redis.ts` - Add credit cache helpers
- `src/config/env.ts` - Add credit-related env vars

**Implementation:**
- [ ] Implement `getBalance(projectId, customerId)` with Redis caching (returns subscription + purchased breakdown)
- [ ] Implement `grantSubscriptionCredits(...)` with idempotency check (may set expiry)
- [ ] Implement `grantPurchasedCredits(...)` with idempotency check (never expires)
- [ ] Implement `consumeCredits(...)` with dual-pool consumption order:
  - First: subscription pools (ordered by expires_at ASC)
  - Second: purchased pools (ordered by created_at ASC)
- [ ] Implement `reserveCredits(...)` for in-flight operations
- [ ] Implement `releaseReservation(...)` for rollback
- [ ] Add cache invalidation on mutations
- [ ] Implement `syncBalanceAggregates(...)` to update credit_balances table

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/credits.spec.ts` | `should get balance from cache when available` | Cache hit, returns {subscription, purchased, total} |
| `src/__tests__/services/credits.spec.ts` | `should grant subscription credits with expiry` | Pool created with expires_at, transaction logged |
| `src/__tests__/services/credits.spec.ts` | `should grant purchased credits without expiry` | Pool created with expires_at=NULL, transaction logged |
| `src/__tests__/services/credits.spec.ts` | `should reject duplicate grant with same idempotency key` | Second call returns skipped |
| `src/__tests__/services/credits.spec.ts` | `should consume subscription credits first` | Subscription pool depleted before purchased |
| `src/__tests__/services/credits.spec.ts` | `should consume from multiple pools when needed` | Cross-pool consumption works correctly |
| `src/__tests__/services/credits.spec.ts` | `should fail consume when insufficient total credits` | Error thrown, all pools unchanged |
| `src/__tests__/services/credits.spec.ts` | `should handle concurrent consume requests` | No over-consumption across pools |

**User Verification:**
- Action: Grant 100 subscription credits + 200 purchased credits, consume 150
- Expected: Subscription pool = 0, Purchased pool = 150, Total = 150

**CHECKPOINT** - Reply "continue" to proceed to Phase 3

---

### Phase 3: Credits REST API - Endpoints for credit operations

**Files (max 5):**
- `src/routes/credits.ts` - New credits router
- `src/validators/credits.ts` - Zod schemas for credit operations
- `src/index.ts` - Register credits routes

**Implementation:**
- [ ] `GET /v1/credits/balance` - Get customer credit balance (shows subscription + purchased breakdown)
- [ ] `POST /v1/credits/consume` - Consume credits (dual-pool, returns remaining by type)
- [ ] `POST /v1/credits/grant` - Admin: Grant credits manually (specify pool_type)
- [ ] `GET /v1/credits/transactions` - List credit transactions with pagination (includes pool_type)
- [ ] `GET /v1/credits/pools` - List individual credit pools for a customer
- [ ] `POST /v1/credits/reserve` - Reserve credits for operation
- [ ] `POST /v1/credits/release` - Release reserved credits

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/api/credits.spec.ts` | `should return balance with pool breakdown` | 200 with {subscription, purchased, total} |
| `src/__tests__/api/credits.spec.ts` | `should consume credits from subscription pool first` | Subscription depleted before purchased |
| `src/__tests__/api/credits.spec.ts` | `should return 402 when insufficient total credits` | 402 Payment Required |
| `src/__tests__/api/credits.spec.ts` | `should list transactions with pool_type` | Paginated results with pool info |
| `src/__tests__/api/credits.spec.ts` | `should list individual pools` | Returns all pools for customer |
| `src/__tests__/api/credits.spec.ts` | `should grant to specific pool type` | Admin grant creates correct pool |

**User Verification:**
- Action: GET /v1/credits/balance?customer_id=xxx
- Expected: Returns `{ subscription_credits: 100, purchased_credits: 500, total_available: 600, reserved: 0 }`

**CHECKPOINT** - Reply "continue" to proceed to Phase 4

---

### Phase 4: Webhook Integration - Grant credits on subscription AND credit pack purchases

**Files (max 5):**
- `src/services/webhook-processor.ts` - Add dual-pool credit grant logic
- `src/services/products.ts` - Add getProductCredits() and isCreditsPackProduct() methods
- `src/services/credits.ts` - Ensure idempotency key format
- `src/db/types.ts` - Add `is_credits_pack` field to Product type

**Implementation:**
- [ ] Add `is_credits_pack` boolean field to products table (identifies credit pack products)
- [ ] On `subscription.created`: Grant initial credits → **subscription pool** (with expiry = next billing date)
- [ ] On `subscription_payment_success`: Grant renewal credits → **subscription pool** (with expiry = next billing date)
- [ ] On `order.completed` for **credit pack products**: Grant credits → **purchased pool** (no expiry)
- [ ] On `order.completed` for **regular products**: Grant credits → **subscription pool** (if product has credits_amount)
- [ ] On `order.refunded`: Deduct credits from appropriate pool (if still available)
- [ ] On `subscription.cancelled`: Handle remaining subscription credits (optional: allow to expire or keep)
- [ ] Use event_id as idempotency key for all grants

**How to identify Credit Pack Products:**
- Option A: Product has `is_credits_pack: true` in metadata
- Option B: Product variant name contains "Credit Pack" or similar
- Option C: Dedicated `is_credits_pack` boolean field on products table (recommended)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should grant subscription credits on subscription.created` | Subscription pool created with expiry |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should grant subscription credits on renewal` | Subscription pool updated |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should grant purchased credits on credit pack order` | Purchased pool created, no expiry |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should not duplicate credits on webhook replay` | Second webhook ignored (idempotency) |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should deduct from correct pool on refund` | Credits removed from appropriate pool |

**User Verification:**
- Action 1: Subscribe to plan with credits_amount=1000
- Expected 1: subscription_credits = 1000, purchased_credits = 0
- Action 2: Purchase credit pack with credits_amount=500
- Expected 2: subscription_credits = 1000, purchased_credits = 500

**CHECKPOINT** - Reply "continue" to proceed to Phase 5

---

### Phase 5: Usage Reporting to Lemon Squeezy - Sync usage for billing

**Files (max 5):**
- `src/services/usage.ts` - New UsageService for LS sync
- `src/services/lemonsqueezy.ts` - Add createUsageRecord() method
- `src/queue/usage.queue.ts` - BullMQ queue for batch reporting
- `src/queue/usage.worker.ts` - Worker to process usage batches

**Implementation:**
- [ ] Implement `recordUsage(customerId, quantity, action)` to store locally
- [ ] Implement `syncUsageToLS()` to batch report unreported records
- [ ] Add LS API method `createUsageRecord(subscriptionItemId, quantity, action)`
- [ ] Create BullMQ job that runs every 5 minutes
- [ ] Mark records as reported after successful sync

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/usage.spec.ts` | `should record usage locally` | Record created in DB |
| `src/__tests__/services/usage.spec.ts` | `should batch sync usage to LS` | LS API called, records marked reported |
| `src/__tests__/services/usage.spec.ts` | `should handle LS API errors gracefully` | Records remain unreported for retry |

**User Verification:**
- Action: Record usage, wait for sync job, check LS dashboard
- Expected: Usage appears in Lemon Squeezy subscription

**CHECKPOINT** - Reply "continue" to proceed to Phase 6

---

### Phase 6: Credit Expiry & Cleanup - Handle expiring credits

**Files (max 5):**
- `src/services/credits.ts` - Add expiry logic
- `src/queue/credits.queue.ts` - Scheduled job for expiry
- `src/queue/credits.worker.ts` - Process expiring credits
- `src/services/email-notifications.ts` - Add credit expiry warning email

**Implementation:**
- [ ] Add `processExpiredCredits()` to deduct expired credits
- [ ] Create daily BullMQ job to check for expired credits
- [ ] Send warning email 7 days before expiry
- [ ] Log expiry as credit_transaction with type='expire'

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/credits.spec.ts` | `should expire credits past expiry date` | Balance reduced, transaction logged |
| `src/__tests__/services/credits.spec.ts` | `should send warning email before expiry` | Email queued 7 days before |

**User Verification:**
- Action: Create balance with expires_at in past, run expiry job
- Expected: Credits expired, transaction logged

---

## 5. Testing Requirements

| What | Required |
|------|----------|
| Test file path | Always |
| Test function name | Always |
| Key assertions | Always |
| Edge cases | Concurrent access, zero balance, negative prevention, cache inconsistency |

**Critical Edge Cases:**
- Race condition: Two concurrent consume requests for same amount
- Idempotency: Webhook replayed multiple times
- Overflow: Grant that would exceed BIGINT max
- Partial refund: Credits already consumed when refund occurs
- **Dual-pool edge cases:**
  - Cross-pool consumption: Request exceeds subscription pool, must span to purchased
  - Subscription expiry: Subscription credits expire but purchased remain
  - Refund targeting: Determine which pool to deduct on refund (same pool as original grant)
  - Empty subscription pool: All consumption goes to purchased pool
  - Multiple subscription pools: Customer has multiple subscriptions (consume from soonest-expiring first)

---

## 6. Acceptance Criteria

- [ ] All 6 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes
- [ ] Load test: 100 concurrent consume requests handled correctly (no over-consumption)
- [ ] **Dual-Pool Tests:**
  - [ ] Manual: Subscribe to plan → subscription_credits granted
  - [ ] Manual: Purchase credit pack → purchased_credits granted (separate pool)
  - [ ] Manual: Consume credits → subscription pool depleted first
  - [ ] Manual: Verify purchased credits untouched until subscription exhausted
- [ ] Manual: Consume credits via API, verify balance breakdown returned
- [ ] Manual: Check usage synced to Lemon Squeezy
- [ ] Manual: Verify subscription credit expiry works (purchased credits unaffected)

---

## 7. API Reference Summary

```
GET  /v1/credits/balance?customer_id={external_id}
     Response: {
       subscription_credits: 800,    // From subscription plans
       purchased_credits: 500,       // From credit pack purchases
       total_available: 1300,        // subscription + purchased
       total_reserved: 0,            // Credits reserved for in-flight operations
       subscription_expires_at: "2024-02-01T00:00:00Z"  // When subscription credits expire
     }

POST /v1/credits/consume
     Body: { customer_id, amount, description?, metadata? }
     Response: {
       success: true,
       consumed: 150,
       consumed_from: [
         { pool_type: "subscription", amount: 100 },
         { pool_type: "purchased", amount: 50 }
       ],
       remaining: {
         subscription_credits: 0,
         purchased_credits: 450,
         total_available: 450
       }
     }
     Errors: 402 INSUFFICIENT_CREDITS, 400 INVALID_AMOUNT

POST /v1/credits/grant (Admin only)
     Body: {
       customer_id,
       amount,
       pool_type: "subscription" | "purchased",  // Which pool to grant to
       description?,
       expires_at?,         // Only for subscription type
       idempotency_key?
     }
     Response: { success: true, granted: 500, pool_type: "purchased", new_balance: {...} }

GET  /v1/credits/pools?customer_id={external_id}
     Response: {
       data: [
         { id, pool_type: "subscription", total: 1000, used: 200, available: 800, expires_at: "...", source: "Pro Plan" },
         { id, pool_type: "purchased", total: 500, used: 0, available: 500, expires_at: null, source: "500 Credit Pack" }
       ]
     }

POST /v1/credits/reserve
     Body: { customer_id, amount, operation_id }
     Response: { reservation_id, expires_at, reserved_from: [...] }

POST /v1/credits/release
     Body: { reservation_id, consume: boolean }
     Response: { released: 100, consumed?: 100 }

GET  /v1/credits/transactions?customer_id={id}&page=1&per_page=20&pool_type?={subscription|purchased}
     Response: {
       data: [
         { id, pool_type, amount, balance_after, type, source, created_at, ... }
       ],
       pagination: {...}
     }
```

---

## 8. Configuration

```env
# Credit System
CREDITS_CACHE_TTL_MS=100           # Redis cache TTL
CREDITS_RESERVATION_TTL_MINUTES=15 # Max time for reserved credits
CREDITS_EXPIRY_WARNING_DAYS=7      # Days before expiry to warn
CREDITS_USAGE_SYNC_INTERVAL_MS=300000 # 5 minutes
```
