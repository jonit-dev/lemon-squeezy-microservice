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
- Create credits database tables (balances, transactions, usage)
- Implement CreditService for balance management with atomic operations
- Add UsageService for tracking and reporting usage to Lemon Squeezy
- Create REST API endpoints for credit operations
- Webhook handlers for credit grants on purchase/renewal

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
    LSWH -->|"subscription_payment_success"| CS
    CS -->|"Grant credits"| DB
```

**Key Decisions:**
- [x] Atomic credit operations using PostgreSQL transactions
- [x] Redis cache for hot balance lookups (100ms TTL)
- [x] Usage reported to LS in batches (every 5 minutes or on threshold)
- [x] Soft limits (warning at 80%) and hard limits (block at 0)
- [x] Credits are project-scoped (multi-tenant)

**Data Changes:**

```sql
-- Credit balances table
CREATE TABLE credit_balances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    total_credits BIGINT NOT NULL DEFAULT 0,
    used_credits BIGINT NOT NULL DEFAULT 0,
    reserved_credits BIGINT NOT NULL DEFAULT 0, -- For in-flight operations
    last_refill_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE, -- Optional expiry
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(project_id, customer_id)
);

-- Credit transactions table
CREATE TABLE credit_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    customer_id UUID NOT NULL REFERENCES customers(id),
    amount BIGINT NOT NULL, -- Positive for grants, negative for consumption
    balance_after BIGINT NOT NULL,
    type VARCHAR(50) NOT NULL, -- 'grant', 'consume', 'refund', 'expire', 'adjustment'
    source VARCHAR(50) NOT NULL, -- 'purchase', 'subscription', 'api', 'admin', 'expiry'
    reference_type VARCHAR(50), -- 'transaction', 'subscription', 'manual'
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
CREATE INDEX idx_credit_balances_customer ON credit_balances(project_id, customer_id);
CREATE INDEX idx_credit_transactions_customer ON credit_transactions(project_id, customer_id, created_at DESC);
CREATE INDEX idx_usage_records_unreported ON usage_records(reported_to_ls) WHERE reported_to_ls = FALSE;
```

---

## 3. Sequence Flow

### Credit Check & Consume Flow

```mermaid
sequenceDiagram
    participant C as Client API
    participant CE as Credits Endpoint
    participant CS as Credit Service
    participant Redis as Redis Cache
    participant DB as PostgreSQL

    C->>CE: POST /credits/consume {amount: 100}
    CE->>CS: consumeCredits(customerId, 100)
    CS->>Redis: GET balance:{customerId}

    alt Cache Hit
        Redis-->>CS: {available: 500}
    else Cache Miss
        CS->>DB: SELECT * FROM credit_balances
        DB-->>CS: {total: 1000, used: 500}
        CS->>Redis: SET balance:{customerId}
    end

    alt Sufficient Credits
        CS->>DB: BEGIN TRANSACTION
        CS->>DB: UPDATE credit_balances SET used += 100
        CS->>DB: INSERT INTO credit_transactions
        CS->>DB: COMMIT
        CS->>Redis: INVALIDATE balance:{customerId}
        CS-->>CE: {success: true, remaining: 400}
    else Insufficient Credits
        CS-->>CE: {success: false, error: 'INSUFFICIENT_CREDITS'}
    end

    CE-->>C: Response
```

### Credit Grant on Subscription Renewal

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
        CS->>DB: UPDATE credit_balances SET total += amount
        CS->>DB: INSERT INTO credit_transactions
        CS->>DB: COMMIT
        CS-->>WP: {granted: amount}
    else Duplicate
        CS-->>WP: {skipped: 'duplicate'}
    end

    WP-->>WH: Success
```

---

## 4. Execution Phases

### Phase 1: Database Schema - Create credit tables

**Files (max 5):**
- `src/supabase/migrations/004_credits_system.sql` - Create tables
- `src/db/types.ts` - Add/update credit types

**Implementation:**
- [ ] Create credit_balances table with constraints
- [ ] Create credit_transactions table with idempotency
- [ ] Create usage_records table for LS sync
- [ ] Add appropriate indexes
- [ ] Update TypeScript types to match schema

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/credits-schema.spec.ts` | `should create credit tables` | Tables exist with correct columns |
| `src/__tests__/db/credits-schema.spec.ts` | `should enforce unique balance per customer` | Duplicate insert fails |

**User Verification:**
- Action: Run migration, inspect database
- Expected: Three new tables created with indexes

**CHECKPOINT** - Reply "continue" to proceed to Phase 2

---

### Phase 2: Credit Service Core - Balance management with atomic operations

**Files (max 5):**
- `src/services/credits.ts` - New CreditService class
- `src/utils/redis.ts` - Add credit cache helpers
- `src/config/env.ts` - Add credit-related env vars

**Implementation:**
- [ ] Implement `getBalance(projectId, customerId)` with Redis caching
- [ ] Implement `grantCredits(...)` with idempotency check
- [ ] Implement `consumeCredits(...)` with atomic decrement
- [ ] Implement `reserveCredits(...)` for in-flight operations
- [ ] Implement `releaseReservation(...)` for rollback
- [ ] Add cache invalidation on mutations

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/credits.spec.ts` | `should get balance from cache when available` | Cache hit, no DB query |
| `src/__tests__/services/credits.spec.ts` | `should grant credits atomically` | Balance increased, transaction logged |
| `src/__tests__/services/credits.spec.ts` | `should reject duplicate grant with same idempotency key` | Second call returns skipped |
| `src/__tests__/services/credits.spec.ts` | `should fail consume when insufficient credits` | Error thrown, balance unchanged |
| `src/__tests__/services/credits.spec.ts` | `should handle concurrent consume requests` | No over-consumption |

**User Verification:**
- Action: Call creditService.grantCredits() then consumeCredits()
- Expected: Balance reflects both operations

**CHECKPOINT** - Reply "continue" to proceed to Phase 3

---

### Phase 3: Credits REST API - Endpoints for credit operations

**Files (max 5):**
- `src/routes/credits.ts` - New credits router
- `src/validators/credits.ts` - Zod schemas for credit operations
- `src/index.ts` - Register credits routes

**Implementation:**
- [ ] `GET /v1/credits/balance` - Get customer credit balance
- [ ] `POST /v1/credits/consume` - Consume credits (returns remaining)
- [ ] `POST /v1/credits/grant` - Admin: Grant credits manually
- [ ] `GET /v1/credits/transactions` - List credit transactions with pagination
- [ ] `POST /v1/credits/reserve` - Reserve credits for operation
- [ ] `POST /v1/credits/release` - Release reserved credits

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/api/credits.spec.ts` | `should return balance for authenticated customer` | 200 with balance object |
| `src/__tests__/api/credits.spec.ts` | `should consume credits and return new balance` | Balance decremented |
| `src/__tests__/api/credits.spec.ts` | `should return 402 when insufficient credits` | 402 Payment Required |
| `src/__tests__/api/credits.spec.ts` | `should list transactions with pagination` | Paginated results |

**User Verification:**
- Action: GET /v1/credits/balance?customer_id=xxx
- Expected: Returns current credit balance

**CHECKPOINT** - Reply "continue" to proceed to Phase 4

---

### Phase 4: Webhook Integration - Grant credits on purchase/renewal

**Files (max 5):**
- `src/services/webhook-processor.ts` - Add credit grant logic
- `src/services/products.ts` - Add getProductCredits() method
- `src/services/credits.ts` - Ensure idempotency key format

**Implementation:**
- [ ] On `order.completed`: Grant product.credits_amount to customer
- [ ] On `subscription.created`: Grant initial credits
- [ ] On `subscription_payment_success`: Grant renewal credits
- [ ] On `order.refunded`: Deduct credits (if still available)
- [ ] Use event_id as idempotency key for all grants

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should grant credits on order.completed` | Credits added to balance |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should grant credits on subscription renewal` | Credits added |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should not duplicate credits on replay` | Second webhook ignored |
| `src/__tests__/webhooks/credit-grants.spec.ts` | `should deduct credits on refund` | Credits removed if available |

**User Verification:**
- Action: Complete checkout for product with credits_amount=100
- Expected: Customer balance shows 100 credits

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

---

## 6. Acceptance Criteria

- [ ] All 6 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes
- [ ] Load test: 100 concurrent consume requests handled correctly
- [ ] Manual: Purchase product, verify credits granted
- [ ] Manual: Consume credits via API, verify balance updated
- [ ] Manual: Check usage synced to Lemon Squeezy

---

## 7. API Reference Summary

```
GET  /v1/credits/balance?customer_id={external_id}
     Response: { total: 1000, used: 300, available: 700, reserved: 0, expires_at: null }

POST /v1/credits/consume
     Body: { customer_id, amount, description?, metadata? }
     Response: { success: true, consumed: 100, remaining: 600 }
     Errors: 402 INSUFFICIENT_CREDITS, 400 INVALID_AMOUNT

POST /v1/credits/grant (Admin only)
     Body: { customer_id, amount, description?, expires_at?, idempotency_key? }
     Response: { success: true, granted: 500, new_balance: 1100 }

POST /v1/credits/reserve
     Body: { customer_id, amount, operation_id }
     Response: { reservation_id, expires_at }

POST /v1/credits/release
     Body: { reservation_id, consume: boolean }
     Response: { released: 100, consumed?: 100 }

GET  /v1/credits/transactions?customer_id={id}&page=1&per_page=20
     Response: { data: [...], pagination: {...} }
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
