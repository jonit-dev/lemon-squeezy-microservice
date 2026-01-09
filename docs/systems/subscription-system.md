# Subscription System Documentation

> Last Updated: 2026-01-08
> Version: 1.0.0
> Status: Production Ready

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture](#2-architecture)
3. [Database Schema](#3-database-schema)
4. [Webhook Events](#4-webhook-events)
5. [API Endpoints](#5-api-endpoints)
6. [Services](#6-services)
7. [Email Notifications](#7-email-notifications)
8. [Status Lifecycle](#8-status-lifecycle)
9. [Enhanced Fields (PRD-001)](#9-enhanced-fields-prd-001)
10. [Testing](#10-testing)
11. [Open Questions](#11-open-questions)

---

## 1. System Overview

### Purpose

The Subscription System manages the complete lifecycle of recurring billing subscriptions within the LemonPay microservice. It serves as an abstraction layer between client applications and the Lemon Squeezy payment platform, providing:

- **Webhook Processing**: Handles 12 subscription-related webhook events from Lemon Squeezy
- **Subscription Management**: CRUD operations for subscriptions with status tracking
- **Invoice Management**: List and generate subscription invoices via Lemon Squeezy API
- **Email Notifications**: Automated transactional emails for subscription lifecycle events
- **Multi-tenant Support**: Project-based isolation with API key authentication

### Role in the Microservice

```
+-------------------+     +----------------------+     +------------------+
|  Lemon Squeezy    |---->|  LemonPay Webhook    |---->|  Client          |
|  (Payment Source) |     |  Handler             |     |  Application     |
+-------------------+     +----------------------+     +------------------+
                                    |
                                    v
                          +--------------------+
                          | Subscription       |
                          | System             |
                          | - WebhookProcessor |
                          | - SubscriptionSvc  |
                          | - EmailNotify      |
                          +--------------------+
                                    |
                                    v
                          +--------------------+
                          | Supabase Database  |
                          | (subscriptions)    |
                          +--------------------+
```

### Key Files

| File | Purpose |
|------|---------|
| `/src/services/subscriptions.ts` | Core subscription business logic |
| `/src/services/webhook-processor.ts` | Lemon Squeezy webhook event handling |
| `/src/routes/subscriptions.ts` | REST API endpoint definitions |
| `/src/services/email-notifications.ts` | Email trigger functions |
| `/src/db/types.ts` | TypeScript database type definitions |
| `/src/types/lemonsqueezy.ts` | Lemon Squeezy payload types |
| `/src/validators/subscription.ts` | Zod request/response schemas |
| `/supabase/migrations/003_subscription_enhancements.sql` | PRD-001 schema additions |

---

## 2. Architecture

### Component Diagram

```mermaid
graph TB
    subgraph External
        LS[Lemon Squeezy API]
        Client[Client Application]
    end

    subgraph Routes Layer
        WH["/webhooks/lemonsqueezy"]
        SUB["/v1/subscriptions/*"]
    end

    subgraph Services Layer
        WP[WebhookProcessor]
        SS[SubscriptionService]
        EN[EmailNotifications]
        LSC[LemonSqueezyClient]
    end

    subgraph Data Layer
        DB[(Supabase)]
        Redis[(Redis/BullMQ)]
    end

    LS -->|Webhook Events| WH
    Client -->|REST API| SUB

    WH --> WP
    SUB --> SS

    WP --> SS
    WP --> EN
    SS --> DB
    SS --> LSC
    EN --> Redis

    LSC -->|API Calls| LS
```

### Data Flow: Subscription Creation

```mermaid
sequenceDiagram
    participant LS as Lemon Squeezy
    participant WH as Webhook Handler
    participant WP as WebhookProcessor
    participant CS as CustomerService
    participant SS as SubscriptionService
    participant DB as Supabase
    participant EN as EmailNotifications
    participant Q as BullMQ Queue

    LS->>WH: POST /webhooks/lemonsqueezy (subscription.created)
    WH->>WH: Verify signature
    WH->>WP: processEvent(payload, "subscription.created")

    WP->>WP: Extract projectId from custom_data
    WP->>CS: findOrCreateByEmail()
    CS->>DB: UPSERT customers
    CS-->>WP: customerData

    WP->>SS: parseSubscriptionData(attributes)
    SS-->>WP: subscriptionData

    WP->>SS: createSubscription(projectId, customerId, lsSubId, data)
    SS->>DB: INSERT subscriptions
    DB-->>SS: subscription record
    SS-->>WP: subscription

    WP->>EN: handleWebhookEmailNotification() [async]
    EN->>Q: addEmailJob(subscription_created)

    WP-->>WH: {success: true, subscriptionId}
    WH-->>LS: 200 OK
```

### Data Flow: Subscription Cancellation via API

```mermaid
sequenceDiagram
    participant Client as Client App
    participant API as /v1/subscriptions/:id/cancel
    participant SS as SubscriptionService
    participant LSC as LemonSqueezyClient
    participant LS as Lemon Squeezy API
    participant DB as Supabase

    Client->>API: POST /v1/subscriptions/:id/cancel {immediately: false}
    API->>API: Authenticate via API key
    API->>SS: cancelSubscription(projectId, subId, immediately=false)

    SS->>DB: SELECT subscription WHERE id = :id
    DB-->>SS: subscription record

    SS->>SS: Validate: not cancelled/expired

    SS->>LSC: PATCH /subscriptions/:ls_sub_id {cancelled: true}
    LSC->>LS: API Request
    LS-->>LSC: Updated subscription
    LSC-->>SS: Response

    SS->>DB: UPDATE subscriptions SET cancel_at_period_end = true
    DB-->>SS: updated record

    SS-->>API: {id, status, cancel_at_period_end: true, ends_at}
    API-->>Client: 200 OK
```

---

## 3. Database Schema

### Subscriptions Table

**Location**: `/supabase/migrations/001_initial_schema.sql` (base) + `/supabase/migrations/003_subscription_enhancements.sql` (enhancements)

```sql
CREATE TABLE IF NOT EXISTS subscriptions (
    -- Primary identifiers
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,

    -- Lemon Squeezy identifiers
    ls_subscription_id VARCHAR(100) NOT NULL UNIQUE,
    ls_variant_id VARCHAR(100) NOT NULL,

    -- Status and lifecycle
    status VARCHAR(50) NOT NULL,
    cancel_at_period_end BOOLEAN DEFAULT FALSE,
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    paused_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,

    -- PRD-001 Enhanced fields
    trial_ends_at TIMESTAMPTZ,
    billing_anchor INTEGER,           -- Day of month (1-28)
    card_brand VARCHAR(50),           -- e.g., 'visa', 'mastercard'
    card_last_four VARCHAR(4),        -- Last 4 digits
    renews_at TIMESTAMPTZ,            -- Next renewal date

    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Column Reference

| Column | Type | Nullable | Description |
|--------|------|----------|-------------|
| `id` | UUID | No | Internal subscription identifier |
| `project_id` | UUID | No | Foreign key to projects table (tenant isolation) |
| `customer_id` | UUID | No | Foreign key to customers table |
| `product_id` | UUID | Yes | Foreign key to products table (nullable for legacy data) |
| `ls_subscription_id` | VARCHAR(100) | No | Lemon Squeezy subscription ID (unique) |
| `ls_variant_id` | VARCHAR(100) | No | Lemon Squeezy variant ID for the subscribed plan |
| `status` | VARCHAR(50) | No | Current subscription status (see Status Lifecycle) |
| `cancel_at_period_end` | BOOLEAN | No | If true, subscription will cancel at period end |
| `current_period_start` | TIMESTAMPTZ | Yes | Start of current billing period |
| `current_period_end` | TIMESTAMPTZ | Yes | End of current billing period |
| `paused_at` | TIMESTAMPTZ | Yes | When subscription was paused |
| `cancelled_at` | TIMESTAMPTZ | Yes | When subscription was cancelled |
| `trial_ends_at` | TIMESTAMPTZ | Yes | Trial period end date (PRD-001) |
| `billing_anchor` | INTEGER | Yes | Day of month for billing (PRD-001) |
| `card_brand` | VARCHAR(50) | Yes | Payment card brand (PRD-001) |
| `card_last_four` | VARCHAR(4) | Yes | Last 4 digits of card (PRD-001) |
| `renews_at` | TIMESTAMPTZ | Yes | Next renewal date (PRD-001) |
| `created_at` | TIMESTAMPTZ | No | Record creation timestamp |
| `updated_at` | TIMESTAMPTZ | No | Record update timestamp (auto-updated via trigger) |

### Indexes

```sql
CREATE INDEX idx_subscriptions_project_id ON subscriptions(project_id);
CREATE INDEX idx_subscriptions_customer_id ON subscriptions(customer_id);
CREATE INDEX idx_subscriptions_product_id ON subscriptions(product_id);
CREATE INDEX idx_subscriptions_ls_subscription_id ON subscriptions(ls_subscription_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
CREATE INDEX idx_subscriptions_current_period_end ON subscriptions(current_period_end);
CREATE INDEX idx_subscriptions_project_status ON subscriptions(project_id, status);
CREATE INDEX idx_subscriptions_customer_status ON subscriptions(customer_id, status);
CREATE INDEX idx_subscriptions_trial_ends_at ON subscriptions(trial_ends_at);
CREATE INDEX idx_subscriptions_renews_at ON subscriptions(renews_at);
```

### Relationships

```mermaid
erDiagram
    projects ||--o{ subscriptions : "has many"
    customers ||--o{ subscriptions : "has many"
    products ||--o{ subscriptions : "has many"

    subscriptions {
        uuid id PK
        uuid project_id FK
        uuid customer_id FK
        uuid product_id FK
        varchar ls_subscription_id UK
        varchar status
        boolean cancel_at_period_end
        timestamptz current_period_start
        timestamptz current_period_end
        timestamptz trial_ends_at
        integer billing_anchor
        varchar card_brand
        varchar card_last_four
        timestamptz renews_at
    }

    projects {
        uuid id PK
        varchar name
        varchar slug
    }

    customers {
        uuid id PK
        uuid project_id FK
        varchar email
        varchar name
    }

    products {
        uuid id PK
        uuid project_id FK
        varchar name
        varchar type
    }
```

### Status Constraint

```sql
ALTER TABLE subscriptions
ADD CONSTRAINT subscriptions_status_check
CHECK (status IN ('active', 'past_due', 'cancelled', 'unpaid', 'paused', 'trialing', 'expired'));
```

### TypeScript Types

**Location**: `/src/db/types.ts`

```typescript
export interface Subscription {
  id: string;
  project_id: string;
  customer_id: string;
  product_id: string | null;
  ls_subscription_id: string;
  status: 'active' | 'past_due' | 'cancelled' | 'unpaid' | 'paused' | 'trialing' | 'expired';
  ls_variant_id: string;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  paused_at: string | null;
  cancelled_at: string | null;
  trial_ends_at: string | null;
  billing_anchor: number | null;
  card_brand: string | null;
  card_last_four: string | null;
  renews_at: string | null;
  created_at: string;
  updated_at: string;
}
```

---

## 4. Webhook Events

### Supported Events

The system handles **12 subscription-related webhook events** from Lemon Squeezy:

| Event | Handler Method | Description |
|-------|---------------|-------------|
| `subscription.created` | `processSubscriptionCreated()` | New subscription created |
| `subscription.updated` | `processSubscriptionUpdated()` | Subscription details changed |
| `subscription.cancelled` | `processSubscriptionCancelled()` | Subscription cancelled |
| `subscription.paused` | `processSubscriptionPaused()` | Subscription paused |
| `subscription.resumed` | `processSubscriptionResumed()` | Paused subscription resumed |
| `subscription.unpaused` | `processSubscriptionUnpaused()` | Payment collection resumed |
| `subscription.expired` | `processSubscriptionExpired()` | Subscription expired |
| `subscription.renewed` | `processSubscriptionRenewed()` | Subscription successfully renewed |
| `subscription.payment_failed` | `processSubscriptionPaymentFailed()` | Payment attempt failed |
| `subscription.payment_recovered` | `processSubscriptionPaymentRecovered()` | Failed payment recovered |
| `subscription.payment_success` | `processSubscriptionPaymentSuccess()` | Payment successful |
| `subscription.payment_refunded` | `processSubscriptionPaymentRefunded()` | Payment refunded |

### Event Processing Flow

**Location**: `/src/services/webhook-processor.ts`

```mermaid
flowchart TD
    A[Webhook Received] --> B{Event Type?}

    B -->|subscription.created| C[processSubscriptionCreated]
    B -->|subscription.updated| D[processSubscriptionUpdated]
    B -->|subscription.cancelled| E[processSubscriptionCancelled]
    B -->|subscription.paused| F[processSubscriptionPaused]
    B -->|subscription.resumed| G[processSubscriptionResumed]
    B -->|subscription.unpaused| H[processSubscriptionUnpaused]
    B -->|subscription.expired| I[processSubscriptionExpired]
    B -->|subscription.renewed| J[processSubscriptionRenewed]
    B -->|subscription.payment_failed| K[processSubscriptionPaymentFailed]
    B -->|subscription.payment_recovered| L[processSubscriptionPaymentRecovered]
    B -->|subscription.payment_success| M[processSubscriptionPaymentSuccess]
    B -->|subscription.payment_refunded| N[processSubscriptionPaymentRefunded]

    C --> O[Create Customer if needed]
    O --> P[Create Subscription Record]
    P --> Q[Send Email Notification]

    D --> R[Update Subscription Record]

    E --> S[Update Status to cancelled]
    S --> T[Send Cancellation Email]

    F --> U[Update Status to paused]

    G --> V[Update Status to active]

    K --> W[Update Status to past_due]
    W --> X[Send Payment Failed Email]

    L --> Y[Update Status to active]

    M --> Z[Update Period Dates]
    Z --> AA[Send Payment Success Email]

    N --> AB[Send Refund Email]
```

### Event Handler Details

#### subscription.created

```typescript
async processSubscriptionCreated(payload: LSWebhookPayload): Promise<{
  success: boolean;
  subscriptionId?: string;
  error?: string;
}> {
  // 1. Extract project ID from custom_data
  // 2. Find or create customer
  // 3. Parse subscription data from attributes
  // 4. Create subscription record
  // 5. Trigger subscription_created email
}
```

**Database Changes**: Creates new row in `subscriptions` table

**Email Triggered**: `subscription_created`

#### subscription.cancelled

```typescript
async processSubscriptionCancelled(payload: LSWebhookPayload): Promise<{
  success: boolean;
  error?: string;
}> {
  // 1. Extract project ID
  // 2. Call cancelSubscription() service method
  // 3. Trigger subscription_cancelled email
}
```

**Database Changes**: Updates `status` to 'cancelled', sets `cancelled_at`

**Email Triggered**: `subscription_cancelled`

#### subscription.payment_failed

```typescript
async processSubscriptionPaymentFailed(payload: LSWebhookPayload): Promise<{
  success: boolean;
  error?: string;
}> {
  // 1. Update subscription status to 'past_due'
  // 2. Trigger payment_failed email
}
```

**Database Changes**: Updates `status` to 'past_due'

**Email Triggered**: `payment_failed`

### Webhook Payload Structure

**Location**: `/src/types/lemonsqueezy.ts`

```typescript
interface LSWebhookPayload {
  meta: {
    event_id: string;
    event_name?: string;
    custom_data?: Record<string, unknown>;
    test_mode: boolean;
  };
  data: {
    type: string;
    id: string;
    attributes: LSSubscriptionAttributes;
    relationships?: {
      order?: { data: { id: string; type: string } };
    };
  };
}

interface LSSubscriptionAttributes {
  id?: number;
  customer_id: number;
  order_id: number;
  product_id: number;
  variant_id: number;
  product_name: string;
  variant_name: string;
  user_id: number;
  user_name: string;
  user_email: string;
  status: string;
  status_formatted: string;
  card_brand: string;
  card_last_four: string;
  pause: {
    renew_at: string | null;
    resumes_at: string | null;
  };
  cancelled: boolean;
  cancellation_reason: string | null;
  trial_ends_at: string | null;
  billing_anchor: number | null;
  renews_at: string | null;
  ends_at: string | null;
  first_subscription_item: {
    id: number;
    subscription_id: number;
    price_id: number;
    quantity: number;
    price: number;
    setup_fee: number;
    is_usage_based: boolean;
  };
  urls: {
    update_payment_method: string;
    customer_portal: string;
  };
  created_at: string;
  updated_at: string;
  test_mode: boolean;
}
```

---

## 5. API Endpoints

### Endpoint Summary

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/subscriptions` | List subscriptions with filters |
| POST | `/v1/subscriptions/:id/cancel` | Cancel a subscription |
| POST | `/v1/subscriptions/:id/resume` | Resume a cancelled subscription |
| POST | `/v1/subscriptions/:id/pause` | Pause a subscription |
| POST | `/v1/subscriptions/:id/change` | Change subscription plan |
| GET | `/v1/subscriptions/:id/invoices` | List subscription invoices |
| POST | `/v1/subscriptions/:id/invoices` | Generate subscription invoice |

### Authentication

All endpoints require API key authentication via the `Authorization` header:

```
Authorization: Bearer lp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### GET /v1/subscriptions

List subscriptions for the authenticated project with optional filters.

**Query Parameters**:

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `customer_id` | UUID | No | - | Filter by customer ID |
| `status` | String | No | - | Filter by status |
| `product_id` | UUID | No | - | Filter by product ID |
| `page` | Integer | No | 1 | Page number |
| `per_page` | Integer | No | 20 | Items per page (max: 100) |

**Response** (200 OK):

```json
{
  "subscriptions": [
    {
      "id": "uuid",
      "customer_id": "uuid",
      "product_id": "uuid",
      "ls_subscription_id": "ls_sub_123",
      "product": {
        "id": "uuid",
        "name": "Pro Monthly",
        "type": "subscription"
      },
      "status": "active",
      "current_period_start": "2026-01-01T00:00:00Z",
      "current_period_end": "2026-02-01T00:00:00Z",
      "cancel_at_period_end": false,
      "paused_at": null,
      "cancelled_at": null,
      "trial_ends_at": null,
      "billing_anchor": 15,
      "card_brand": "visa",
      "card_last_four": "4242",
      "renews_at": "2026-02-01T00:00:00Z",
      "created_at": "2025-12-01T00:00:00Z",
      "updated_at": "2026-01-01T00:00:00Z"
    }
  ],
  "pagination": {
    "total": 42,
    "page": 1,
    "per_page": 20,
    "total_pages": 3
  }
}
```

### POST /v1/subscriptions/:id/cancel

Cancel a subscription either immediately or at period end.

**Request Body**:

```json
{
  "immediately": false,
  "reason": "Optional cancellation reason"
}
```

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `immediately` | Boolean | No | false | If true, cancel immediately; otherwise at period end |
| `reason` | String | No | - | Cancellation reason (not stored, for logging) |

**Response** (200 OK):

```json
{
  "id": "uuid",
  "status": "active",
  "cancel_at_period_end": true,
  "ends_at": "2026-02-01T00:00:00Z"
}
```

**Error Responses**:

- `404 Not Found`: Subscription not found
- `400 Bad Request (invalid_state)`: Subscription already cancelled or expired

### POST /v1/subscriptions/:id/resume

Resume a subscription that is scheduled for cancellation.

**Request Body**: None required

**Response** (200 OK):

```json
{
  "id": "uuid",
  "status": "active",
  "cancel_at_period_end": false
}
```

**Error Responses**:

- `404 Not Found`: Subscription not found
- `400 Bad Request (invalid_state)`: Subscription not scheduled for cancellation, or already cancelled/expired

### POST /v1/subscriptions/:id/pause

Pause an active subscription.

**Request Body**:

```json
{
  "resumes_at": "2026-03-01T00:00:00Z",
  "mode": "void"
}
```

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `resumes_at` | ISO DateTime | No | - | Auto-resume date |
| `mode` | String | No | "void" | Pause mode: "void" or "free" |

**Response** (200 OK):

```json
{
  "id": "uuid",
  "status": "paused",
  "paused_at": "2026-01-08T12:00:00Z",
  "resumes_at": "2026-03-01T00:00:00Z"
}
```

### POST /v1/subscriptions/:id/change

Change subscription to a different plan (upgrade/downgrade).

**Request Body**:

```json
{
  "new_product_id": "uuid",
  "proration": "immediate",
  "quantity": 1
}
```

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `new_product_id` | UUID | Yes | - | Target product ID (must be subscription type) |
| `proration` | String | No | "immediate" | "immediate" or "next_renewal" |
| `quantity` | Integer | No | 1 | Quantity for the new plan |

**Response** (200 OK):

```json
{
  "id": "uuid",
  "old_product": {
    "id": "uuid",
    "name": "Pro Monthly"
  },
  "new_product": {
    "id": "uuid",
    "name": "Enterprise Monthly"
  },
  "effective_at": "2026-01-08T12:00:00Z",
  "proration_amount_cents": 1500
}
```

### GET /v1/subscriptions/:id/invoices

List invoices for a subscription.

**Query Parameters**:

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `page` | Integer | No | 1 | Page number |
| `per_page` | Integer | No | 10 | Items per page (max: 100) |

**Response** (200 OK):

```json
{
  "invoices": [
    {
      "id": "inv_123",
      "billing_reason": "initial",
      "status": "paid",
      "status_formatted": "Paid",
      "currency": "USD",
      "subtotal_cents": 2999,
      "discount_cents": 0,
      "tax_cents": 0,
      "total_cents": 2999,
      "refunded": false,
      "refunded_at": null,
      "invoice_url": "https://lemonsqueezy.com/invoice/...",
      "created_at": "2026-01-01T00:00:00Z"
    }
  ],
  "pagination": {
    "total": 12,
    "page": 1,
    "per_page": 10,
    "total_pages": 2
  }
}
```

### POST /v1/subscriptions/:id/invoices

Generate a new invoice for an active subscription.

**Request Body**: None required

**Response** (201 Created):

```json
{
  "id": "inv_456",
  "billing_reason": "manual",
  "status": "pending",
  "status_formatted": "Pending",
  "currency": "USD",
  "subtotal_cents": 2999,
  "discount_cents": 0,
  "tax_cents": 0,
  "total_cents": 2999,
  "invoice_url": "https://lemonsqueezy.com/invoice/...",
  "created_at": "2026-01-08T12:00:00Z"
}
```

**Error Responses**:

- `400 Bad Request (invalid_state)`: Can only generate invoices for active or past_due subscriptions

---

## 6. Services

### SubscriptionService

**Location**: `/src/services/subscriptions.ts`

The `SubscriptionService` class provides all business logic for subscription management.

#### Constructor

```typescript
class SubscriptionService {
  private lsClient: LemonSqueezyClient;

  constructor(private db: Database) {
    this.lsClient = new LemonSqueezyClient();
  }
}
```

#### Method Reference

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `createSubscription` | projectId, customerId, lsSubscriptionId, subscriptionData | `Record<string, unknown>` | Create new subscription record |
| `updateSubscription` | projectId, lsSubscriptionId, subscriptionData | `Record<string, unknown>` | Update existing subscription |
| `cancelSubscription` | projectId, subscriptionId, immediately | `Record<string, unknown>` | Cancel subscription via API + DB |
| `resumeSubscription` | projectId, subscriptionId | `Record<string, unknown>` | Resume cancelled subscription |
| `pauseSubscription` | projectId, subscriptionId, resumeAt?, mode | `Record<string, unknown>` | Pause subscription |
| `changeSubscriptionPlan` | projectId, subscriptionId, newProductId, proration | Plan change result | Change to different plan |
| `getSubscriptions` | projectId, filters, page, perPage | Paginated subscriptions | List with filters |
| `getSubscriptionById` | subscriptionId | `Record<string, unknown> \| null` | Get by internal ID |
| `getSubscriptionByLsId` | projectId, lsSubscriptionId | `Record<string, unknown> \| null` | Get by LS ID |
| `getCustomerSubscriptions` | projectId, customerId, status? | `Record<string, unknown>[]` | Get customer's subscriptions |
| `parseSubscriptionData` | attributes | `SubscriptionData` | Parse LS webhook data |
| `listSubscriptionInvoices` | projectId, subscriptionId, page, perPage | Paginated invoices | List invoices |
| `generateSubscriptionInvoice` | projectId, subscriptionId | Invoice data | Generate new invoice |

#### Status Mapping

The `mapStatus` method translates Lemon Squeezy statuses to internal statuses:

```typescript
private mapStatus(lsStatus: string): SubscriptionData['status'] {
  const statusMap: Record<string, SubscriptionData['status']> = {
    active: 'active',
    paused: 'paused',
    cancelled: 'cancelled',
    expired: 'expired',
    past_due: 'past_due',
    unpaid: 'past_due',      // Map unpaid to past_due
    on_trial: 'trialing',    // Lemon Squeezy uses on_trial
    trialing: 'trialing',
  };

  return statusMap[lsStatus] || 'active';
}
```

### WebhookProcessor

**Location**: `/src/services/webhook-processor.ts`

The `WebhookProcessor` class handles all incoming Lemon Squeezy webhook events.

#### Main Entry Point

```typescript
async processEvent(
  payload: LSWebhookPayload,
  eventType: string
): Promise<{ success: boolean; data?: unknown; error?: string }> {
  switch (eventType) {
    case 'subscription.created':
      return await this.processSubscriptionCreated(payload);
    case 'subscription.updated':
      return await this.processSubscriptionUpdated(payload);
    // ... other cases
    default:
      return { success: false, error: `Unhandled event type: ${eventType}` };
  }
}
```

#### Project ID Extraction

```typescript
private extractProjectId(
  customData: Record<string, unknown> | undefined
): string {
  const projectId = customData?.project_id as string;
  if (projectId) {
    return projectId;
  }
  // Fallback for testing
  return 'default-project';
}
```

### LemonSqueezyClient

**Location**: `/src/services/lemonsqueezy.ts`

The `LemonSqueezyClient` provides typed access to the Lemon Squeezy API.

#### Invoice Methods

```typescript
// List subscription invoices
async getSubscriptionInvoices(
  subscriptionId: string,
  params?: { page?: number; per_page?: number; status?: string }
): Promise<LSInvoicesResponse>

// Generate new invoice
async generateSubscriptionInvoice(
  subscriptionId: string
): Promise<LSInvoiceResponse>

// Get single invoice
async getSubscriptionInvoice(
  invoiceId: string
): Promise<LSInvoiceResponse>
```

#### Retry Logic

All API calls support automatic retry with exponential backoff:

```typescript
await withRetry(() => this.lsClient.someMethod(), {
  maxRetries: 3,
  baseDelay: 1000,
  maxDelay: 10000
});
```

---

## 7. Email Notifications

### Subscription Email Triggers

**Location**: `/src/services/email-notifications.ts`

| Event | Email Function | Template |
|-------|---------------|----------|
| `subscription.created` | `sendSubscriptionCreatedEmail()` | `subscription_created` |
| `subscription.cancelled` | `sendSubscriptionCancelledEmail()` | `subscription_cancelled` |
| `subscription.payment_failed` | `sendPaymentFailedEmail()` | `payment_failed` |
| `subscription.payment_success` | `sendSubscriptionPaymentSuccessEmail()` | `subscription_payment_success` |
| `subscription.payment_refunded` | `sendSubscriptionPaymentRefundedEmail()` | `subscription_payment_refunded` |
| Scheduled (3 days before expiry) | `sendSubscriptionExpiringEmail()` | `subscription_expiring` |

### Email Configuration

Project-level email settings:

```typescript
interface ProjectEmailSettings {
  projectId: string;
  emailsEnabled: boolean;
  fromEmail?: string;
  emailSettings: {
    payment_success?: boolean;
    payment_failed?: boolean;
    subscription_created?: boolean;
    subscription_renewed?: boolean;
    subscription_cancelled?: boolean;
    subscription_expiring?: boolean;
    subscription_payment_success?: boolean;
    subscription_payment_refunded?: boolean;
    refund_issued?: boolean;
  };
}
```

### Email Routing

The `handleWebhookEmailNotification()` function routes events to appropriate email functions:

```typescript
async function handleWebhookEmailNotification(
  event: LemonSqueezyWebhookEvent,
  projectId: string
): Promise<{ success: boolean; message?: string }> {
  switch (event.meta.event_name) {
    case 'subscription.created':
      return await sendSubscriptionCreatedEmail(event, projectId);
    case 'subscription.cancelled':
      return await sendSubscriptionCancelledEmail(event, projectId);
    case 'subscription.payment_failed':
      return await sendPaymentFailedEmail(event, projectId);
    // ... other cases
  }
}
```

### Events Without Email Notifications

These events are processed but do not trigger emails:

- `subscription.updated`
- `subscription.paused`
- `subscription.resumed`
- `subscription.unpaused`
- `subscription.expired`

---

## 8. Status Lifecycle

### Status Definitions

| Status | Description |
|--------|-------------|
| `active` | Subscription is active and billing normally |
| `trialing` | In trial period, not yet billing |
| `paused` | Subscription paused, no billing |
| `past_due` | Payment failed, in grace period |
| `cancelled` | Subscription cancelled, access may still be valid until period end |
| `expired` | Subscription has ended completely |
| `unpaid` | Payment failed and no longer retrying (mapped to `past_due` internally) |

### Status Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> trialing: subscription.created (with trial)
    [*] --> active: subscription.created (no trial)

    trialing --> active: Trial ends, first payment
    trialing --> past_due: Trial ends, payment fails
    trialing --> cancelled: User cancels during trial

    active --> paused: subscription.paused
    active --> past_due: subscription.payment_failed
    active --> cancelled: subscription.cancelled
    active --> active: subscription.renewed

    paused --> active: subscription.resumed / subscription.unpaused
    paused --> cancelled: subscription.cancelled
    paused --> expired: Pause duration exceeded

    past_due --> active: subscription.payment_recovered
    past_due --> cancelled: Max retries exceeded
    past_due --> expired: Grace period exceeded

    cancelled --> expired: Period end reached
    cancelled --> active: subscription.resumed (before period end)

    expired --> [*]
```

### Transition Rules

1. **active -> paused**: Only via explicit pause action
2. **paused -> active**: Via resume/unpause action
3. **active -> cancelled**: Via webhook or API cancel
4. **cancelled -> active**: Only if `cancel_at_period_end=true` and before period end
5. **past_due -> active**: Only via successful payment recovery
6. **expired**: Terminal state, no transitions out

### Cancel at Period End Flow

```mermaid
sequenceDiagram
    participant U as User
    participant API as Cancel API
    participant DB as Database
    participant LS as Lemon Squeezy

    U->>API: POST /cancel {immediately: false}
    API->>LS: PATCH subscription {cancelled: true}
    LS-->>API: OK
    API->>DB: UPDATE cancel_at_period_end = true
    Note over DB: Status remains 'active'

    Note over LS: Period end reached
    LS->>API: Webhook: subscription.cancelled
    API->>DB: UPDATE status = 'cancelled'

    Note over LS: Access period ends
    LS->>API: Webhook: subscription.expired
    API->>DB: UPDATE status = 'expired'
```

---

## 9. Enhanced Fields (PRD-001)

### Overview

PRD-001 added five new fields to the subscriptions table for enhanced tracking:

| Field | Type | Source | Purpose |
|-------|------|--------|---------|
| `trial_ends_at` | TIMESTAMPTZ | `attributes.trial_ends_at` | Track trial expiration |
| `billing_anchor` | INTEGER (1-28) | `attributes.billing_anchor` | Day of month for billing |
| `card_brand` | VARCHAR(50) | `attributes.card_brand` | Payment card brand |
| `card_last_four` | VARCHAR(4) | `attributes.card_last_four` | Last 4 digits for display |
| `renews_at` | TIMESTAMPTZ | `attributes.renews_at` | Next renewal date |

### Data Parsing

**Location**: `/src/services/subscriptions.ts` - `parseSubscriptionData()`

```typescript
parseSubscriptionData(attributes: LSSubscriptionAttributes): SubscriptionData {
  return {
    // ... existing fields

    // PRD-001: Enhanced subscription fields
    billingAnchor: attributes.billing_anchor ?? undefined,
    cardBrand: attributes.card_brand || undefined,
    cardLastFour: attributes.card_last_four || undefined,
    renewsAt: attributes.renews_at
      ? new Date(attributes.renews_at)
      : undefined,
    trialEndsAt: attributes.trial_ends_at
      ? new Date(attributes.trial_ends_at)
      : undefined,
  };
}
```

### Create Subscription

```typescript
await this.db.from('subscriptions').insert({
  // ... existing fields

  // PRD-001 fields
  trial_ends_at: subscriptionData.trialEndsAt?.toISOString() || null,
  billing_anchor: subscriptionData.billingAnchor || null,
  card_brand: subscriptionData.cardBrand || null,
  card_last_four: subscriptionData.cardLastFour || null,
  renews_at: subscriptionData.renewsAt?.toISOString() || null,
});
```

### Update Subscription

```typescript
// Only update if field is present in the update data
if (subscriptionData.billingAnchor !== undefined) {
  updateData.billing_anchor = subscriptionData.billingAnchor;
}
if (subscriptionData.cardBrand !== undefined) {
  updateData.card_brand = subscriptionData.cardBrand;
}
// ... similar for other fields
```

### API Response Format

Enhanced fields are included in subscription responses:

```json
{
  "id": "uuid",
  "status": "active",
  "trial_ends_at": "2026-01-15T00:00:00Z",
  "billing_anchor": 15,
  "card_brand": "visa",
  "card_last_four": "4242",
  "renews_at": "2026-02-15T00:00:00Z"
}
```

---

## 10. Testing

### Test Files

| File | Coverage |
|------|----------|
| `/tests/integration/subscriptions.test.ts` | Integration tests for all subscription endpoints |
| `/src/__tests__/services/subscriptions.spec.ts` | Unit tests for SubscriptionService |
| `/src/__tests__/webhooks/subscription-events.spec.ts` | Webhook event handling tests |

### Key Test Cases

#### List Subscriptions
- List subscriptions for authenticated project
- Filter by customer_id
- Filter by status
- Filter by product_id
- Pagination support
- Project isolation (only return own subscriptions)

#### Cancel Subscription
- Cancel at period end (default)
- Cancel immediately
- 404 for non-existent subscription
- 400 for already cancelled subscription

#### Resume Subscription
- Resume scheduled cancellation
- 404 for non-existent subscription
- 400 for expired subscription

#### Pause Subscription
- Pause active subscription
- Pause with resume date
- 400 for already paused subscription

#### Change Plan
- Change to different subscription product
- Support next_renewal proration
- 400 for non-subscription product
- 404 for non-existent subscription/product

### Running Tests

```bash
# Run all tests
npm test

# Run subscription tests only
npm test -- subscriptions

# Run with coverage
npm run test:coverage
```

---

## 11. Open Questions

### Technical Questions

1. **Invoice Caching**: Should invoices be cached locally, or always fetched from Lemon Squeezy API? Current implementation fetches on-demand.

2. **Webhook Retry Handling**: What happens if a webhook is received multiple times? Current implementation uses idempotency keys but behavior for duplicate events should be verified.

3. **Status Sync**: If local status diverges from Lemon Squeezy, which takes precedence? Should there be a reconciliation job?

### Business Questions

1. **Grace Period**: What is the grace period for past_due subscriptions before they become cancelled?

2. **Pause Duration Limits**: Are there maximum pause durations enforced?

3. **Plan Change Restrictions**: Should there be restrictions on which plans can be upgraded/downgraded to?

### Future Enhancements

1. **Subscription Metrics Dashboard**: Add aggregate statistics for subscription health
2. **Dunning Management**: Customize retry behavior for failed payments
3. **Usage-Based Billing**: Support for metered billing models
4. **Subscription Analytics**: Churn prediction and retention metrics

---

## Glossary

| Term | Definition |
|------|------------|
| **Billing Anchor** | The day of the month when recurring billing occurs |
| **Cancel at Period End** | Subscription remains active until current period ends, then cancels |
| **Dunning** | The process of retrying failed payments |
| **Grace Period** | Time after payment failure before subscription is cancelled |
| **Idempotency Key** | Unique identifier to prevent duplicate webhook processing |
| **Lemon Squeezy (LS)** | Third-party payment processor used by this microservice |
| **Past Due** | Status when payment has failed but subscription is still in grace period |
| **Proration** | Calculating partial charges when changing plans mid-cycle |
| **Trial Period** | Free period before first billing |
| **Webhook** | HTTP callback from Lemon Squeezy when events occur |

---

## Commands Reference

```bash
# Apply database migrations
supabase db push

# Generate API key for a project
npm run scripts/generate-key.ts

# Run tests
npm test

# Type checking
npm run typecheck

# Full verification
npm run verify
```

---

*Documentation generated from codebase analysis. For the latest information, refer to the source files listed in Key Files section.*
