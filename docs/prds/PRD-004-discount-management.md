# PRD-004: Discount Management System

`Complexity: 4 -> MEDIUM mode`

---

## 1. Context

**Problem:** The microservice supports passing discount codes during checkout but has no visibility into discount management, redemption tracking, or the ability to create discounts programmatically.

**Files Analyzed:**
- `src/routes/checkout.ts` - Accepts discount_code but doesn't track usage
- `src/services/lemonsqueezy.ts` - No discount API methods
- Lemon Squeezy docs - Discounts API, Discount Redemptions API

**Current Behavior:**
- Checkout accepts `discount_code` parameter
- No local storage of discount information
- No visibility into discount redemptions
- Cannot create discounts programmatically (e.g., for referral programs)
- No discount analytics

**Use Cases:**
1. Programmatic discount creation for referral programs
2. Tracking discount usage and ROI
3. Limited-use discount codes for campaigns
4. Customer-specific discount codes

---

## 2. Solution

**Approach:**
- Store discounts locally for fast lookup and analytics
- Sync discounts from Lemon Squeezy via API (no webhook events for discounts)
- Track redemptions from order data
- Provide API for creating and managing discounts
- Enable discount analytics (usage count, revenue impact)

**Key Decisions:**
- [x] Discounts created via our API are synced to Lemon Squeezy
- [x] Redemptions tracked locally from order webhook data
- [x] Periodic sync job to refresh discount data from LS
- [x] Local discount code validation before checkout redirect

**Data Changes:**

```sql
-- Discounts table
CREATE TABLE discounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    ls_discount_id VARCHAR(255) NOT NULL,
    name VARCHAR(255) NOT NULL,
    code VARCHAR(100) NOT NULL,
    amount INTEGER NOT NULL, -- In cents for fixed, basis points for percent
    amount_type VARCHAR(20) NOT NULL, -- 'fixed' or 'percent'
    is_limited_to_products BOOLEAN NOT NULL DEFAULT FALSE,
    is_limited_redemptions BOOLEAN NOT NULL DEFAULT FALSE,
    max_redemptions INTEGER,
    redemptions_count INTEGER NOT NULL DEFAULT 0,
    starts_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    duration VARCHAR(20) NOT NULL DEFAULT 'once', -- 'once', 'repeating', 'forever'
    duration_in_months INTEGER, -- For 'repeating'
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(project_id, ls_discount_id),
    UNIQUE(project_id, code)
);

-- Discount-product associations
CREATE TABLE discount_products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    discount_id UUID NOT NULL REFERENCES discounts(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    ls_variant_id VARCHAR(255), -- Optional: specific variant only
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(discount_id, product_id, ls_variant_id)
);

-- Discount redemptions tracking
CREATE TABLE discount_redemptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id),
    discount_id UUID NOT NULL REFERENCES discounts(id),
    customer_id UUID REFERENCES customers(id),
    transaction_id UUID REFERENCES transactions(id),
    ls_order_id VARCHAR(255) NOT NULL,
    discount_amount_cents INTEGER NOT NULL,
    order_total_cents INTEGER NOT NULL,
    redeemed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(ls_order_id, discount_id)
);

-- Indexes
CREATE INDEX idx_discounts_code ON discounts(project_id, code);
CREATE INDEX idx_discounts_active ON discounts(project_id, is_active, expires_at);
CREATE INDEX idx_discount_redemptions_discount ON discount_redemptions(discount_id, redeemed_at DESC);
CREATE INDEX idx_discount_redemptions_customer ON discount_redemptions(customer_id, redeemed_at DESC);
```

---

## 3. Sequence Flow

### Discount Creation Flow

```mermaid
sequenceDiagram
    participant Admin as Admin API
    participant DE as Discount Endpoint
    participant DS as Discount Service
    participant LSAPI as Lemon Squeezy API
    participant DB as PostgreSQL

    Admin->>DE: POST /discounts {name, code, amount, ...}
    DE->>DS: createDiscount(data)
    DS->>LSAPI: POST /v1/discounts
    LSAPI-->>DS: {discount_id, ...}
    DS->>DB: INSERT INTO discounts
    DB-->>DS: Discount record
    DS-->>DE: Created discount
    DE-->>Admin: 201 Created
```

### Redemption Tracking Flow

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as Webhook Processor
    participant DS as Discount Service
    participant DB as PostgreSQL

    LS->>WH: order.completed (with discount_total)
    WH->>WP: processOrderCompleted()
    WP->>WP: Extract discount info from payload

    alt Has Discount
        WP->>DS: recordRedemption(orderId, discountCode, amount)
        DS->>DB: SELECT discount by code
        DS->>DB: INSERT discount_redemption
        DS->>DB: UPDATE discounts SET redemptions_count += 1
        DS-->>WP: Redemption recorded
    end

    WP-->>WH: Success
```

---

## 4. Execution Phases

### Phase 1: Database Schema - Create discount tables

**Files (max 5):**
- `src/supabase/migrations/006_discounts.sql` - Create tables
- `src/db/types.ts` - Add discount types

**Implementation:**
- [ ] Create discounts table with all fields
- [ ] Create discount_products junction table
- [ ] Create discount_redemptions tracking table
- [ ] Add appropriate indexes
- [ ] Update TypeScript types

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/discount-schema.spec.ts` | `should create discount tables` | Tables exist |
| `src/__tests__/db/discount-schema.spec.ts` | `should enforce unique code per project` | Duplicate fails |

**User Verification:**
- Action: Run migration
- Expected: Three discount tables created

---

### Phase 2: Discount Service - Core discount management

**Files (max 5):**
- `src/services/discounts.ts` - New DiscountService class
- `src/services/lemonsqueezy.ts` - Add discount API methods
- `src/types/discounts.ts` - Discount-specific types

**Implementation:**
- [ ] Implement `createDiscount(projectId, data)` - Create in LS + local
- [ ] Implement `getDiscountByCode(projectId, code)` - Lookup by code
- [ ] Implement `validateDiscount(projectId, code)` - Check if usable
- [ ] Implement `deleteDiscount(projectId, discountId)` - Delete from LS + local
- [ ] Implement `recordRedemption(...)` - Track usage
- [ ] Add LS API methods: createDiscount, getDiscount, deleteDiscount, listDiscounts

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/discounts.spec.ts` | `should create discount in LS and locally` | Both records created |
| `src/__tests__/services/discounts.spec.ts` | `should validate active discount` | Returns valid=true |
| `src/__tests__/services/discounts.spec.ts` | `should reject expired discount` | Returns valid=false |
| `src/__tests__/services/discounts.spec.ts` | `should reject when max redemptions reached` | Returns valid=false |
| `src/__tests__/services/discounts.spec.ts` | `should record redemption and increment count` | Count increased |

**User Verification:**
- Action: Create discount via service
- Expected: Discount appears in LS dashboard and local DB

---

### Phase 3: Discount REST API - CRUD endpoints

**Files (max 5):**
- `src/routes/discounts.ts` - Discount routes
- `src/validators/discounts.ts` - Zod validation schemas
- `src/index.ts` - Register routes

**Implementation:**
- [ ] `POST /v1/discounts` - Create new discount (Admin)
- [ ] `GET /v1/discounts` - List discounts with filters
- [ ] `GET /v1/discounts/:id` - Get discount details with stats
- [ ] `DELETE /v1/discounts/:id` - Delete discount
- [ ] `GET /v1/discounts/validate?code=XXX` - Public: validate code
- [ ] `GET /v1/discounts/:id/redemptions` - List redemptions

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/api/discounts.spec.ts` | `POST /discounts creates discount` | 201, discount created |
| `src/__tests__/api/discounts.spec.ts` | `GET /discounts/validate returns validity` | 200 with valid/invalid |
| `src/__tests__/api/discounts.spec.ts` | `GET /discounts/:id/redemptions lists usage` | Paginated redemptions |

**User Verification:**
- Action: POST /v1/discounts with valid data
- Expected: 201 response, discount in LS

---

### Phase 4: Webhook Integration - Track redemptions from orders

**Files (max 5):**
- `src/services/webhook-processor.ts` - Add redemption tracking
- `src/services/discounts.ts` - Add findByCode method
- `src/types/lemonsqueezy.ts` - Extend order attributes with discount fields

**Implementation:**
- [ ] Extend LSOrderAttributes with discount_total, discount_total_formatted
- [ ] In processOrderCompleted(): extract discount info
- [ ] Call discountService.recordRedemption() when discount present
- [ ] Handle case where discount code not in local DB (log warning)

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/discount-tracking.spec.ts` | `should record redemption on order with discount` | Redemption logged |
| `src/__tests__/webhooks/discount-tracking.spec.ts` | `should increment discount usage count` | Count increased |
| `src/__tests__/webhooks/discount-tracking.spec.ts` | `should handle unknown discount gracefully` | Warning logged, no error |

**User Verification:**
- Action: Complete checkout with discount code
- Expected: Redemption appears in /discounts/:id/redemptions

---

### Phase 5: Discount Sync Job - Keep local data fresh

**Files (max 5):**
- `src/services/discounts.ts` - Add sync methods
- `src/queue/discounts.queue.ts` - Scheduled sync job
- `src/queue/discounts.worker.ts` - Process sync

**Implementation:**
- [ ] Implement `syncDiscountsFromLS(projectId)` - Fetch all, upsert locally
- [ ] Create BullMQ job running every hour
- [ ] Handle deleted discounts (mark inactive locally)
- [ ] Update redemption counts from LS data

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/discounts.spec.ts` | `should sync new discounts from LS` | New discounts created locally |
| `src/__tests__/services/discounts.spec.ts` | `should update existing discounts` | Changes reflected |

**User Verification:**
- Action: Create discount directly in LS dashboard, wait for sync
- Expected: Discount appears in local API

---

## 5. Testing Requirements

| What | Required |
|------|----------|
| Test file path | Always |
| Test function name | Always |
| Key assertions | Always |
| Edge cases | Expired discount, max redemptions, product-specific discounts |

---

## 6. Acceptance Criteria

- [ ] All 5 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes
- [ ] Manual: Create discount via API, verify in LS
- [ ] Manual: Use discount at checkout, verify redemption tracked
- [ ] Manual: Validate discount returns correct status
- [ ] Manual: View discount analytics (redemptions, revenue impact)

---

## 7. API Reference Summary

```
POST /v1/discounts (Admin)
     Body: {
       name: string,
       code: string,
       amount: number, // Cents for fixed, basis points (100 = 1%) for percent
       amount_type: 'fixed' | 'percent',
       duration: 'once' | 'repeating' | 'forever',
       duration_in_months?: number,
       max_redemptions?: number,
       starts_at?: string,
       expires_at?: string,
       product_ids?: string[] // Limit to specific products
     }
     Response: { discount: {...} }

GET  /v1/discounts?active_only=true&page=1&per_page=20
     Response: { data: [...], pagination: {...} }

GET  /v1/discounts/:id
     Response: {
       discount: {...},
       stats: { redemptions_count, total_discount_given, avg_order_value }
     }

DELETE /v1/discounts/:id
     Response: { success: true }

GET  /v1/discounts/validate?code=SUMMER20
     Response: {
       valid: boolean,
       discount?: { name, amount, amount_type, expires_at },
       error?: 'INVALID_CODE' | 'EXPIRED' | 'MAX_REDEMPTIONS' | 'NOT_STARTED'
     }

GET  /v1/discounts/:id/redemptions?page=1&per_page=20
     Response: {
       data: [{ customer, order_total, discount_amount, redeemed_at }],
       pagination: {...}
     }
```

---

## 8. Configuration

```env
# Discount System
DISCOUNT_SYNC_INTERVAL_MS=3600000  # 1 hour
DISCOUNT_VALIDATION_CACHE_TTL=60  # 1 minute
```
