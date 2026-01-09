# PRD-001: Subscription Feature Enhancements

`Complexity: 5 -> MEDIUM mode`

---

## 1. Context

**Problem:** The current subscription implementation is missing several Lemon Squeezy webhook events, subscription invoice management, and enhanced subscription field tracking needed for production-grade subscription management.

**Files Analyzed:**
- `src/services/webhook-processor.ts`
- `src/db/types.ts`
- `src/services/subscriptions.ts`
- `src/types/lemonsqueezy.ts`

**Current Behavior:**
- Handles 11 webhook event types (missing 4 subscription-related events)
- No subscription invoice management
- Missing `subscription_unpaused`, `subscription_payment_success`, `subscription_payment_refunded` events
- No billing anchor or trial period end tracking
- No payment method info storage (card_brand, card_last_four)

---

## 2. Solution

**Approach:**
- Add missing webhook event handlers for complete Lemon Squeezy coverage
- Implement subscription invoices endpoint for listing/generating invoices
- Extend subscription schema with trial and payment method fields
- Add `subscription_payment_success` distinct from `subscription.renewed`

**Key Decisions:**
- [x] Use existing webhook processor pattern for new events
- [x] Store payment method info locally for display purposes (not for charging)
- [x] Invoice data fetched from LS API on-demand (not cached locally)

**Data Changes:**
```sql
-- Add to subscriptions table
ALTER TABLE subscriptions ADD COLUMN trial_ends_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE subscriptions ADD COLUMN billing_anchor INTEGER; -- Day of month (1-28)
ALTER TABLE subscriptions ADD COLUMN card_brand VARCHAR(50);
ALTER TABLE subscriptions ADD COLUMN card_last_four VARCHAR(4);
ALTER TABLE subscriptions ADD COLUMN renews_at TIMESTAMP WITH TIME ZONE;

-- Add 'expired' to subscription_status enum if not present
-- Current: 'active' | 'past_due' | 'cancelled' | 'unpaid' | 'paused' | 'trialing'
-- Need to add: 'expired' | 'on_trial' (alias handling)
```

---

## 3. Sequence Flow

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as Webhook Processor
    participant SS as Subscription Service
    participant DB as Database
    participant EN as Email Notifications

    LS->>WH: subscription_payment_success
    WH->>WP: processEvent()
    WP->>SS: recordPaymentSuccess()
    SS->>DB: Update subscription + create payment record
    SS-->>WP: Success
    WP->>EN: Send payment confirmation email
    WP-->>WH: Result
```

---

## 4. Execution Phases

### Phase 1: Database Schema Updates - Add missing subscription fields

**Files (max 5):**
- `src/supabase/migrations/003_subscription_enhancements.sql` - Add new columns
- `src/db/types.ts` - Update TypeScript types

**Implementation:**
- [ ] Create migration adding trial_ends_at, billing_anchor, card_brand, card_last_four, renews_at
- [ ] Add 'expired' to subscription_status enum
- [ ] Update Subscription interface with new fields
- [ ] Update SubscriptionInsert and SubscriptionUpdate types

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/db/migrations.spec.ts` | `should apply subscription enhancements migration` | Migration runs without error |

**User Verification:**
- Action: Run `supabase db push` or apply migration
- Expected: New columns visible in subscriptions table

---

### Phase 2: Missing Webhook Events - Add 3 missing subscription payment events

**Files (max 5):**
- `src/services/webhook-processor.ts` - Add new event handlers
- `src/db/types.ts` - Add event types to LemonSqueezyEventType
- `src/types/lemonsqueezy.ts` - Add payload types if needed
- `src/services/email-notifications.ts` - Add email for payment success

**Implementation:**
- [ ] Add `processSubscriptionUnpaused()` handler (payment collection resumed)
- [ ] Add `processSubscriptionPaymentSuccess()` handler (distinct from renewed)
- [ ] Add `processSubscriptionPaymentRefunded()` handler
- [ ] Update `processEvent()` switch statement with new cases
- [ ] Add payment success email template

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/webhooks/subscription-events.spec.ts` | `should handle subscription_unpaused event` | Status updated, no error |
| `src/__tests__/webhooks/subscription-events.spec.ts` | `should handle subscription_payment_success event` | Payment recorded, email queued |
| `src/__tests__/webhooks/subscription-events.spec.ts` | `should handle subscription_payment_refunded event` | Refund recorded correctly |

**User Verification:**
- Action: POST to /webhooks/lemonsqueezy with `subscription_payment_success` event
- Expected: Returns 200, subscription updated, email sent

---

### Phase 3: Subscription Invoices API - Add invoice listing and generation

**Files (max 5):**
- `src/routes/subscriptions.ts` - Add invoice endpoints
- `src/services/subscriptions.ts` - Add invoice methods
- `src/services/lemonsqueezy.ts` - Add LS invoice API calls
- `src/validators/subscription.ts` - Add invoice query validation

**Implementation:**
- [ ] Add `GET /v1/subscriptions/:id/invoices` endpoint
- [ ] Add `POST /v1/subscriptions/:id/invoices` to generate invoice
- [ ] Implement `listSubscriptionInvoices()` in service
- [ ] Implement `generateSubscriptionInvoice()` in service
- [ ] Add LS API methods for invoice operations

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/api/subscriptions.spec.ts` | `should list subscription invoices` | Returns array of invoices |
| `src/__tests__/api/subscriptions.spec.ts` | `should generate subscription invoice` | Returns invoice URL |

**User Verification:**
- Action: GET /v1/subscriptions/{id}/invoices
- Expected: Returns list of invoices with amounts and dates

---

### Phase 4: Enhanced Subscription Data - Parse and store additional fields from webhooks

**Files (max 5):**
- `src/services/subscriptions.ts` - Update parseSubscriptionData()
- `src/services/webhook-processor.ts` - Pass additional fields
- `src/types/lemonsqueezy.ts` - Extend LSSubscriptionAttributes

**Implementation:**
- [ ] Extend LSSubscriptionAttributes with billing_anchor, card_brand, card_last_four, trial_ends_at, renews_at
- [ ] Update parseSubscriptionData() to extract new fields
- [ ] Update createSubscription() to store new fields
- [ ] Update updateSubscription() to update new fields when present

**Tests Required:**
| Test File | Test Name | Assertion |
|-----------|-----------|-----------|
| `src/__tests__/services/subscriptions.spec.ts` | `should parse billing anchor from webhook` | billing_anchor field populated |
| `src/__tests__/services/subscriptions.spec.ts` | `should store card info from webhook` | card_brand, card_last_four populated |

**User Verification:**
- Action: Create subscription via checkout, check database
- Expected: All new fields populated from LS data

---

## 5. Testing Requirements

| What | Required |
|------|----------|
| Test file path | Always |
| Test function name | Always |
| Key assertions | Always |
| Edge cases | subscription without trial, subscription with trial ending, payment retry scenarios |

**Test naming:** `should [expected behavior] when [condition]`

---

## 6. Acceptance Criteria

- [ ] All 4 phases complete
- [ ] All specified tests pass
- [ ] `yarn verify` passes (lint + types + tests)
- [ ] Manual verification: Create subscription, verify all fields stored
- [ ] Manual verification: Process each new webhook event type
- [ ] Manual verification: List and generate invoices

---

## 7. Gap Summary

| Feature | Current State | After Implementation |
|---------|--------------|---------------------|
| Webhook events handled | 11 | 14 (adds unpaused, payment_success, payment_refunded) |
| Subscription fields | 11 | 16 (adds trial_ends_at, billing_anchor, card_brand, card_last_four, renews_at) |
| Invoice management | None | List + Generate |
| Subscription statuses | 6 | 7 (adds expired explicitly) |
