# Lemon Squeezy Microservice - Feature Gap Analysis & PRDs

## Executive Summary

After analyzing the current implementation against Lemon Squeezy's API documentation, I've identified several feature gaps and created 4 PRDs to address them.

### Current Implementation Status

| Feature Area | Implementation Status | Coverage |
|--------------|----------------------|----------|
| **Subscriptions** | Partial | 85% - Missing 3 webhook events, invoices, enhanced fields |
| **Orders/Transactions** | Complete | 95% - All core features implemented |
| **Customers** | Complete | 100% - CRUD + portal + external ID mapping |
| **Webhooks** | Partial | 65% - 11/17 events handled |
| **Email Notifications** | Complete | 100% - 7 templates, queue-based |
| **Credits/Usage Billing** | Types Only | 0% - Types defined but not implemented |
| **License Keys** | Not Implemented | 0% - Critical for software products |
| **Discounts** | Minimal | 20% - Pass-through only, no management |

---

## Lemon Squeezy Webhook Events Coverage

### Currently Implemented (11 events)
- `order.completed` (as order_created)
- `order.refunded`
- `subscription.created`
- `subscription.updated`
- `subscription.cancelled`
- `subscription.expired`
- `subscription.paused`
- `subscription.resumed`
- `subscription.payment_failed`
- `subscription.payment_recovered`
- `subscription.renewed` (custom)

### Missing Events (6 events)
| Event | PRD | Priority |
|-------|-----|----------|
| `subscription_unpaused` | PRD-001 | Medium |
| `subscription_payment_success` | PRD-001 | High |
| `subscription_payment_refunded` | PRD-001 | Medium |
| `license_key_created` | PRD-003 | High (if selling software) |
| `license_key_updated` | PRD-003 | Medium |
| `affiliate_activated` | Future | Low |

---

## PRD Overview

### PRD-001: Subscription Enhancements
**Complexity:** MEDIUM (5)
**Effort:** ~3-4 days

**Adds:**
- 3 missing subscription webhook events
- Subscription invoices API (list, generate)
- Enhanced subscription fields (trial_ends_at, billing_anchor, card info, renews_at)
- `expired` status handling

**Value:** Completes subscription lifecycle management.

---

### PRD-002: Credits & Usage-Based Billing
**Complexity:** HIGH (8)
**Effort:** ~7-10 days

**Adds:**
- Credit balance management with atomic operations
- Credit consumption API with reservation support
- Usage tracking and reporting to Lemon Squeezy
- Auto-grant credits on purchase/renewal
- Credit expiry with warnings

**Value:** Enables metered/usage-based products (AI tokens, API calls, etc.)

**Key Recommendation:** Track credits in THIS microservice (not just LS) for:
1. Real-time balance checking (<10ms)
2. Over-usage prevention (block before billing)
3. Independent credit grants (promos, referrals)
4. Cross-product credit pooling

---

### PRD-003: License Key Management
**Complexity:** MEDIUM (6)
**Effort:** ~4-5 days

**Adds:**
- License key storage and validation API
- Activation/deactivation with device limits
- License webhook event handlers
- Offline validation support (local DB)
- Validation logging and analytics

**Value:** Essential for desktop software, plugins, API key distribution.

---

### PRD-004: Discount Management
**Complexity:** MEDIUM (4)
**Effort:** ~3 days

**Adds:**
- Programmatic discount creation (referral programs)
- Discount validation endpoint
- Redemption tracking from orders
- Discount analytics (usage, revenue impact)
- Periodic sync with Lemon Squeezy

**Value:** Enables sophisticated marketing campaigns and referral systems.

---

## Implementation Priority

### Recommended Order

```
1. PRD-001 (Subscriptions)     - Foundation, quick wins
   └── Completes existing subscription system

2. PRD-002 (Credits)           - High value, complex
   └── Enables usage-based monetization

3. PRD-003 (License Keys)      - If selling software
   └── Skip if purely SaaS

4. PRD-004 (Discounts)         - Marketing enabler
   └── Can defer if not running campaigns
```

### Based on Your Use Cases

| If you're building... | Priority Order |
|-----------------------|----------------|
| **AI/API SaaS** | Credits → Subscriptions → Discounts |
| **Desktop Software** | Licenses → Subscriptions → Credits |
| **Pure SaaS** | Subscriptions → Discounts → Credits |
| **Marketplace** | Subscriptions → Credits → Licenses → Discounts |

---

## Total Estimated Effort

| PRD | Complexity | Phases | Estimated Days |
|-----|------------|--------|----------------|
| PRD-001 | MEDIUM | 4 | 3-4 days |
| PRD-002 | HIGH | 6 | 7-10 days |
| PRD-003 | MEDIUM | 5 | 4-5 days |
| PRD-004 | MEDIUM | 5 | 3 days |
| **Total** | - | 20 | **17-22 days** |

---

## Credit Tracking Recommendation

**Question:** Should credits be tracked here or on Lemon Squeezy?

**Answer:** **Hybrid approach (both)**

| Aspect | This Microservice | Lemon Squeezy |
|--------|------------------|---------------|
| **Real-time balance** | ✅ Primary source | ❌ Not designed for this |
| **Over-usage prevention** | ✅ Block before API call | ❌ Bills after usage |
| **Billing** | ❌ | ✅ Handles invoicing |
| **Credit grants** | ✅ Any source | ✅ Purchase-triggered |
| **Expiry management** | ✅ Flexible rules | ❌ Limited |
| **Analytics** | ✅ Detailed | ✅ Revenue-focused |

**Flow:**
1. Customer purchases credits → LS webhook → microservice grants credits
2. Customer uses API → microservice deducts credits → reports usage to LS
3. End of billing period → LS invoices based on reported usage
4. Any discrepancy → reconcile from LS invoice data

---

## Files Created

```
docs/prds/
├── README.md                           (this file)
├── PRD-001-subscription-enhancements.md
├── PRD-002-credits-usage-billing.md
├── PRD-003-license-keys.md
└── PRD-004-discount-management.md
```

---

## Next Steps

1. **Review PRDs** - Ensure requirements match your product needs
2. **Prioritize** - Based on your immediate use cases
3. **Start with PRD-001** - Quick wins, completes subscriptions
4. **Plan PRD-002 carefully** - Most complex, highest value

Each PRD follows the Principal Architect planning standards and can be implemented phase-by-phase with checkpoints.
