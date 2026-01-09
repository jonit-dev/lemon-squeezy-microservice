# Lemon Squeezy Microservice - API Overview

## Overview

The Lemon Squeezy Microservice provides a REST API for integrating Lemon Squeezy payment processing into your applications. It acts as a middleware layer that handles:

- **Checkout Session Creation**: Generate checkout URLs for products
- **Subscription Management**: List, cancel, pause, resume, and change subscription plans
- **Transaction Management**: List transactions and process refunds
- **Customer Management**: Retrieve customer data and portal URLs
- **Product Catalog**: List and retrieve product information
- **Webhook Processing**: Receive and process Lemon Squeezy webhook events

The service is built with Fastify and uses Supabase for data persistence and Redis for caching and rate limiting.

---

## Authentication

### API Key Authentication

All API endpoints (except health checks and webhooks) require authentication via API key.

**Supported Methods:**

| Method | Header/Parameter | Example |
|--------|------------------|---------|
| X-API-Key Header | `X-API-Key: lp_live_xxxx...` | Recommended |
| Bearer Token | `Authorization: Bearer lp_live_xxxx...` | Alternative |
| Query Parameter | `?api_key=lp_live_xxxx...` | Testing only |

**Authentication Errors:**

| HTTP Status | Error Code | Description |
|-------------|------------|-------------|
| 401 | `MISSING_API_KEY` | No API key provided |
| 401 | `INVALID_API_KEY` | API key is invalid or expired |

**Example Request:**
```bash
curl -X GET "https://api.example.com/v1/products" \
  -H "X-API-Key: lp_live_your_api_key_here"
```

### Webhook Authentication

Webhook endpoints use HMAC signature verification instead of API keys.

- **Header**: `X-Signature`
- **Format**: `sha256=<hex_signature>`
- **Secret**: Configured via `LS_WEBHOOK_SECRET` environment variable

---

## Base URL and Versioning

### Base URL

```
https://your-domain.com
```

### API Versioning

The API uses URL path versioning for authenticated endpoints:

| Endpoint Type | Path Pattern | Example |
|--------------|--------------|---------|
| Versioned API | `/v1/*` | `/v1/checkout`, `/v1/subscriptions` |
| Health Checks | `/health/*` | `/health`, `/health/ready` |
| Webhooks | `/webhooks/*` | `/webhooks/lemonsqueezy` |

### Rate Limiting

- **Default Limit**: 100 requests per minute per API key
- **Rate Limit Headers**:
  - `X-RateLimit-Limit`: Maximum requests allowed
  - `X-RateLimit-Remaining`: Requests remaining in window
  - `X-RateLimit-Reset`: Timestamp when limit resets
  - `Retry-After`: Seconds until retry is allowed

**Rate Limit Response (HTTP 429):**
```json
{
  "statusCode": 429,
  "success": false,
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Rate limit exceeded. Please try again later."
  },
  "meta": {
    "requestId": "req_123456789_abc",
    "timestamp": "2024-01-15T10:30:00.000Z",
    "rateLimit": {
      "limit": 100,
      "reset": "2024-01-15T10:31:00.000Z",
      "retryAfter": 60
    }
  }
}
```

---

## Endpoints by Domain

### Health Endpoints

Health endpoints are **not rate limited** and **do not require authentication**.

#### GET /health

Basic liveness check - returns 200 if service is running.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/health` |
| **Authentication** | None |
| **Rate Limited** | No |

**Response (200 OK):**
```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "uptime": 3600.5,
  "version": "1.0.0",
  "environment": "production"
}
```

---

#### GET /health/ready

Readiness check - verifies all dependencies (database, Redis, Lemon Squeezy API) are healthy.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/health/ready` |
| **Authentication** | None |
| **Rate Limited** | No |

**Response (200 OK):**
```json
{
  "status": "ready",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "checks": {
    "database": { "status": "healthy", "latency": 15 },
    "redis": { "status": "healthy", "latency": 5 },
    "lemonSqueezy": { "status": "healthy", "latency": 120 }
  }
}
```

**Response (503 Service Unavailable):**
```json
{
  "status": "not_ready",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "checks": {
    "database": { "status": "unhealthy", "latency": 5000 },
    "redis": { "status": "healthy", "latency": 5 }
  },
  "errors": {
    "database": "Connection timeout"
  }
}
```

---

#### GET /health/metrics

Prometheus-format metrics for monitoring.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/health/metrics` |
| **Authentication** | None |
| **Rate Limited** | No |
| **Content-Type** | `text/plain; version=0.0.4; charset=utf-8` |

**Response (200 OK):**
```
# HELP app_info Application information
# TYPE app_info gauge
app_info{version="1.0.0",environment="production"} 1

# HELP app_uptime_seconds Application uptime in seconds
# TYPE app_uptime_seconds gauge
app_uptime_seconds 3600.50

# HELP app_memory_bytes Memory usage in bytes
# TYPE app_memory_bytes gauge
app_memory_bytes{type="rss"} 52428800
app_memory_bytes{type="heap_total"} 20971520
app_memory_bytes{type="heap_used"} 15728640
```

---

#### GET /health/version

Version and build information.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/health/version` |
| **Authentication** | None |
| **Rate Limited** | No |

**Response (200 OK):**
```json
{
  "version": "1.0.0",
  "commit": "abc123def",
  "buildTime": "2024-01-15T10:00:00.000Z",
  "environment": "production"
}
```

---

### Checkout Endpoints

#### POST /v1/checkout

Create a new checkout session with Lemon Squeezy.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/checkout` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |
| **Idempotency** | Supported via `Idempotency-Key` header |

**Request Headers:**

| Header | Required | Description |
|--------|----------|-------------|
| `X-API-Key` | Yes | Your API key |
| `Idempotency-Key` | No | Unique key to prevent duplicate checkouts |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `product_id` | string | Yes | UUID of the product |
| `customer_email` | string | Yes | Customer's email address |
| `customer_id` | string | Yes | Your external customer identifier |
| `customer_name` | string | No | Customer's name |
| `success_url` | string (URL) | Yes | Redirect URL after successful payment |
| `cancel_url` | string (URL) | Yes | Redirect URL if customer cancels |
| `discount_code` | string | No | Discount/coupon code to apply |
| `custom_price` | integer | No | Custom price in cents (for variable pricing) |
| `quantity` | integer | No | Quantity (default: 1) |
| `metadata` | object | No | Custom key-value metadata |

**Example Request:**
```json
{
  "product_id": "550e8400-e29b-41d4-a716-446655440000",
  "customer_email": "customer@example.com",
  "customer_id": "cust_123456",
  "customer_name": "John Doe",
  "success_url": "https://example.com/success",
  "cancel_url": "https://example.com/cancel",
  "discount_code": "SAVE20",
  "quantity": 1,
  "metadata": {
    "source": "website",
    "campaign": "summer_sale"
  }
}
```

**Response (200 OK):**
```json
{
  "checkout_id": "550e8400-e29b-41d4-a716-446655440001",
  "checkout_url": "https://lemonsqueezy.com/checkout/custom/abc123",
  "expires_at": "2024-01-16T10:30:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `validation_error` | Invalid request body |
| 400 | `invalid_discount` | Discount code is invalid or expired |
| 404 | `not_found` | Product does not exist or is inactive |
| 404 | `product_not_found` | Product/variant not found in Lemon Squeezy |
| 502 | `upstream_error` | Failed to create checkout with Lemon Squeezy |

---

### Product Endpoints

#### GET /v1/products

List all products for the authenticated project.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/products` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `active_only` | boolean | `true` | Only return active products |
| `type` | string | - | Filter by type: `subscription`, `one_time`, `credits` |

**Example Request:**
```bash
curl -X GET "https://api.example.com/v1/products?active_only=true&type=subscription" \
  -H "X-API-Key: lp_live_xxxx"
```

**Response (200 OK):**
```json
{
  "products": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "name": "Pro Plan Monthly",
      "type": "subscription",
      "ls_product_id": "123456",
      "ls_variant_id": "789012",
      "credits_amount": null,
      "is_active": true,
      "metadata": { "tier": "pro" },
      "project_id": "proj_abc123"
    }
  ]
}
```

---

#### GET /v1/products/:id

Get a specific product by ID.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/products/:id` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string (UUID) | Product ID |

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Pro Plan Monthly",
  "type": "subscription",
  "ls_product_id": "123456",
  "ls_variant_id": "789012",
  "credits_amount": null,
  "is_active": true,
  "metadata": { "tier": "pro" },
  "project_id": "proj_abc123"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `validation_error` | Invalid product ID format |
| 404 | `not_found` | Product not found |

---

### Customer Endpoints

#### GET /v1/customers/:external_id

Get or create a customer by external ID.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/customers/:external_id` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `external_id` | string | Your external customer identifier |

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `create_if_not_found` | boolean | `false` | Create customer if not found |
| `email` | string | - | Required when creating new customer |
| `name` | string | - | Optional customer name |

**Example Request:**
```bash
curl -X GET "https://api.example.com/v1/customers/cust_123?create_if_not_found=true&email=user@example.com" \
  -H "X-API-Key: lp_live_xxxx"
```

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "external_id": "cust_123",
  "email": "user@example.com",
  "name": "John Doe",
  "ls_customer_id": "ls_cust_456",
  "created_at": "2024-01-15T10:00:00.000Z",
  "updated_at": "2024-01-15T10:00:00.000Z",
  "subscriptions": [...],
  "transactions": [...]
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `validation_error` | Email required when creating customer |
| 404 | `not_found` | Customer not found |

---

#### GET /v1/customers/:external_id/portal

Get the Lemon Squeezy customer portal URL.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/customers/:external_id/portal` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Response (200 OK):**
```json
{
  "portal_url": "https://lemonsqueezy.com/billing/abc123",
  "expires_at": "2024-01-15T11:30:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `no_active_subscription` | Customer needs active subscription for portal |
| 404 | `not_found` | Customer not found |

---

#### PATCH /v1/customers/:external_id

Update customer information.

| Property | Value |
|----------|-------|
| **Method** | PATCH |
| **Path** | `/v1/customers/:external_id` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `email` | string | No | New email address |
| `name` | string | No | New name |
| `metadata` | object | No | Metadata to merge with existing |

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "external_id": "cust_123",
  "email": "new@example.com",
  "name": "John Updated",
  "ls_customer_id": "ls_cust_456",
  "created_at": "2024-01-15T10:00:00.000Z",
  "updated_at": "2024-01-15T12:00:00.000Z"
}
```

---

### Subscription Endpoints

#### GET /v1/subscriptions

List subscriptions with optional filtering.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/subscriptions` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `customer_id` | string (UUID) | - | Filter by customer ID |
| `status` | string | - | Filter by status: `active`, `paused`, `cancelled`, `expired`, `past_due`, `trialing` |
| `product_id` | string (UUID) | - | Filter by product ID |
| `page` | integer | 1 | Page number |
| `per_page` | integer | 20 | Results per page (max: 100) |

**Response (200 OK):**
```json
{
  "subscriptions": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "customer_id": "550e8400-e29b-41d4-a716-446655440001",
      "ls_subscription_id": "sub_123456",
      "product": {
        "id": "550e8400-e29b-41d4-a716-446655440002",
        "name": "Pro Plan",
        "type": "subscription"
      },
      "status": "active",
      "current_period_start": "2024-01-01T00:00:00.000Z",
      "current_period_end": "2024-02-01T00:00:00.000Z",
      "cancel_at_period_end": false,
      "paused_at": null,
      "cancelled_at": null,
      "created_at": "2024-01-01T00:00:00.000Z",
      "updated_at": "2024-01-15T10:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 50,
    "page": 1,
    "per_page": 20,
    "total_pages": 3
  }
}
```

---

#### POST /v1/subscriptions/:id/cancel

Cancel a subscription.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/subscriptions/:id/cancel` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string (UUID) | Subscription ID |

**Request Body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `immediately` | boolean | `false` | Cancel immediately or at period end |
| `reason` | string | - | Cancellation reason |

**Example Request:**
```json
{
  "immediately": false,
  "reason": "Customer requested downgrade"
}
```

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "active",
  "cancel_at_period_end": true,
  "ends_at": "2024-02-01T00:00:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_state` | Subscription already cancelled or expired |
| 404 | `not_found` | Subscription not found |

---

#### POST /v1/subscriptions/:id/resume

Resume a cancelled subscription (before period end).

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/subscriptions/:id/resume` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "active",
  "cancel_at_period_end": false
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_state` | Subscription not scheduled for cancellation |
| 404 | `not_found` | Subscription not found |

---

#### POST /v1/subscriptions/:id/pause

Pause a subscription.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/subscriptions/:id/pause` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Request Body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `resumes_at` | string (ISO 8601) | - | When to auto-resume (optional) |
| `mode` | string | `void` | Pause mode: `void` or `free` |

**Example Request:**
```json
{
  "resumes_at": "2024-03-01T00:00:00.000Z",
  "mode": "void"
}
```

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "paused",
  "paused_at": "2024-01-15T10:00:00.000Z",
  "resumes_at": "2024-03-01T00:00:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_state` | Can only pause active subscriptions |
| 404 | `not_found` | Subscription not found |

---

#### POST /v1/subscriptions/:id/change

Change subscription to a different plan.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/subscriptions/:id/change` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Request Body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `new_product_id` | string (UUID) | Required | New product/plan ID |
| `proration` | string | `immediate` | Proration mode: `immediate` or `next_renewal` |
| `quantity` | integer | 1 | Quantity for new plan |

**Example Request:**
```json
{
  "new_product_id": "550e8400-e29b-41d4-a716-446655440003",
  "proration": "immediate",
  "quantity": 1
}
```

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "old_product": {
    "id": "550e8400-e29b-41d4-a716-446655440002",
    "name": "Pro Plan"
  },
  "new_product": {
    "id": "550e8400-e29b-41d4-a716-446655440003",
    "name": "Enterprise Plan"
  },
  "effective_at": "2024-01-15T10:00:00.000Z",
  "proration_amount_cents": 2500
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_product` | New product must be a subscription type |
| 404 | `not_found` | Subscription or product not found |

---

#### GET /v1/subscriptions/:id/invoices

List invoices for a subscription.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/subscriptions/:id/invoices` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `page` | integer | 1 | Page number |
| `per_page` | integer | 10 | Results per page (max: 100) |
| `status` | string | - | Filter by status: `pending`, `paid`, `void`, `refunded` |

**Response (200 OK):**
```json
{
  "invoices": [
    {
      "id": "inv_123456",
      "billing_reason": "renewal",
      "status": "paid",
      "status_formatted": "Paid",
      "currency": "USD",
      "subtotal_cents": 9900,
      "discount_cents": 0,
      "tax_cents": 0,
      "total_cents": 9900,
      "refunded": false,
      "refunded_at": null,
      "invoice_url": "https://lemonsqueezy.com/invoice/abc123",
      "created_at": "2024-01-15T00:00:00.000Z"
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

---

#### POST /v1/subscriptions/:id/invoices

Generate an invoice for a subscription.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/subscriptions/:id/invoices` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Response (201 Created):**
```json
{
  "id": "inv_123457",
  "billing_reason": "manual",
  "status": "pending",
  "status_formatted": "Pending",
  "currency": "USD",
  "subtotal_cents": 9900,
  "discount_cents": 0,
  "tax_cents": 0,
  "total_cents": 9900,
  "invoice_url": "https://lemonsqueezy.com/invoice/def456",
  "created_at": "2024-01-15T10:00:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `invalid_state` | Can only generate invoices for active subscriptions |
| 404 | `not_found` | Subscription not found |

---

### Transaction Endpoints

#### GET /v1/transactions

List transactions with optional filtering.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/transactions` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `customer_id` | string (UUID) | - | Filter by customer ID |
| `status` | string | - | Filter by status: `pending`, `paid`, `refunded`, `failed` |
| `product_id` | string (UUID) | - | Filter by product ID |
| `from` | string (ISO 8601) | - | Start date filter |
| `to` | string (ISO 8601) | - | End date filter |
| `page` | integer | 1 | Page number |
| `per_page` | integer | 20 | Results per page (max: 100) |

**Response (200 OK):**
```json
{
  "transactions": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "customer_id": "550e8400-e29b-41d4-a716-446655440001",
      "product": {
        "id": "550e8400-e29b-41d4-a716-446655440002",
        "name": "Pro Plan",
        "type": "subscription",
        "credits_amount": null
      },
      "amount_cents": 9900,
      "refunded_amount_cents": 0,
      "currency": "USD",
      "status": "paid",
      "receipt_url": "https://lemonsqueezy.com/receipt/abc123",
      "metadata": { "source": "website" },
      "created_at": "2024-01-15T10:00:00.000Z",
      "refunded_at": null
    }
  ],
  "pagination": {
    "total": 100,
    "page": 1,
    "per_page": 20,
    "total_pages": 5
  }
}
```

---

#### GET /v1/transactions/:id

Get a specific transaction by ID.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/v1/transactions/:id` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "customer_id": "550e8400-e29b-41d4-a716-446655440001",
  "product": {
    "id": "550e8400-e29b-41d4-a716-446655440002",
    "name": "Pro Plan",
    "type": "subscription",
    "credits_amount": null
  },
  "amount_cents": 9900,
  "refunded_amount_cents": 0,
  "currency": "USD",
  "status": "paid",
  "receipt_url": "https://lemonsqueezy.com/receipt/abc123",
  "metadata": {},
  "created_at": "2024-01-15T10:00:00.000Z",
  "refunded_at": null
}
```

---

#### POST /v1/transactions/:id/refund

Refund a transaction (full or partial).

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/v1/transactions/:id/refund` |
| **Authentication** | Required (API Key) |
| **Rate Limited** | Yes |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `amount_cents` | integer | No | Refund amount in cents (omit for full refund) |
| `reason` | string | No | Refund reason |
| `note` | string | No | Internal note |

**Example Request (Partial Refund):**
```json
{
  "amount_cents": 5000,
  "reason": "Customer complaint",
  "note": "Partial refund for service issues"
}
```

**Response (200 OK):**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "refunded",
  "original_amount_cents": 9900,
  "refunded_amount_cents": 5000,
  "refunded_at": "2024-01-15T12:00:00.000Z"
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `already_refunded` | Transaction has already been fully refunded |
| 400 | `exceeds_original` | Refund amount exceeds remaining balance |
| 400 | `invalid_state` | Cannot refund non-paid transactions |
| 404 | `not_found` | Transaction not found |

---

### Webhook Endpoints

Webhook endpoints are **not rate limited** and use **HMAC signature authentication**.

#### POST /webhooks/lemonsqueezy

Receive and process Lemon Squeezy webhook events.

| Property | Value |
|----------|-------|
| **Method** | POST |
| **Path** | `/webhooks/lemonsqueezy` |
| **Authentication** | HMAC Signature (X-Signature header) |
| **Rate Limited** | No |

**Required Headers:**

| Header | Description |
|--------|-------------|
| `X-Signature` | HMAC signature in format: `sha256=<hex_signature>` |
| `Content-Type` | `application/json` |

**Supported Event Types:**

| Event Type | Description |
|------------|-------------|
| `order.created` | New order created |
| `order.updated` | Order updated |
| `order.completed` | Order payment completed |
| `order.refunded` | Order refunded |
| `subscription.created` | New subscription created |
| `subscription.updated` | Subscription updated |
| `subscription.cancelled` | Subscription cancelled |
| `subscription.expired` | Subscription expired |
| `subscription.paused` | Subscription paused |
| `subscription.resumed` | Subscription resumed |
| `subscription.payment_failed` | Subscription payment failed |
| `subscription.payment_recovered` | Subscription payment recovered |

**Request Body (Example - Order Completed):**
```json
{
  "meta": {
    "event_id": "evt_123456789",
    "event_name": "order.completed",
    "test_mode": false,
    "custom_data": {
      "project_id": "proj_abc123",
      "customer_id": "cust_xyz789",
      "product_id": "prod_def456"
    }
  },
  "data": {
    "type": "orders",
    "id": "ord_123456",
    "attributes": {
      "identifier": "ORD-001",
      "user_email": "customer@example.com",
      "currency": "USD",
      "total": 9900,
      "status": "completed"
    }
  }
}
```

**Response (200 OK):**
```json
{
  "received": true,
  "eventType": "order.completed",
  "eventId": "evt_123456789",
  "success": true,
  "error": null
}
```

**Error Responses:**

| Status | Error Code | Description |
|--------|------------|-------------|
| 400 | `validation_error` | Invalid webhook payload structure |
| 401 | `unauthorized` | Missing X-Signature header |
| 403 | `forbidden` | Invalid webhook signature |

**Note:** The endpoint returns 200 even when processing fails to prevent Lemon Squeezy from retrying. Errors are logged for manual investigation.

---

#### GET /webhooks/lemonsqueezy/test

Test endpoint to verify webhook configuration.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/webhooks/lemonsqueezy/test` |
| **Authentication** | None |
| **Rate Limited** | No |

**Response (200 OK):**
```json
{
  "message": "Lemon Squeezy webhook endpoint is ready",
  "endpoint": "/webhooks/lemonsqueezy",
  "method": "POST",
  "headers": {
    "X-Signature": "sha256=<signature>"
  },
  "testPayload": { ... }
}
```

---

#### GET /webhooks/health

Health check for webhook processing system.

| Property | Value |
|----------|-------|
| **Method** | GET |
| **Path** | `/webhooks/health` |
| **Authentication** | None |
| **Rate Limited** | No |

**Response (200 OK):**
```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "idempotency": {
    "processedEvents": 1234,
    "cacheHitRate": 0.15
  }
}
```

---

## Common Response Format

### Success Response

```json
{
  "data": { ... },
  "meta": {
    "requestId": "req_123456789_abc",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

### Error Response

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message",
    "details": [...]
  },
  "meta": {
    "requestId": "req_123456789_abc",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

### Pagination Response

```json
{
  "data": [...],
  "pagination": {
    "total": 100,
    "page": 1,
    "per_page": 20,
    "total_pages": 5
  }
}
```

---

## Source Files Reference

| Component | File Path |
|-----------|-----------|
| Main Application | `src/index.ts` |
| Health Routes | `src/routes/health.ts` |
| Checkout Routes | `src/routes/checkout.ts` |
| Product Routes | `src/routes/products.ts` |
| Customer Routes | `src/routes/customers.ts` |
| Subscription Routes | `src/routes/subscriptions.ts` |
| Transaction Routes | `src/routes/transactions.ts` |
| Webhook Routes | `src/routes/webhooks/lemonsqueezy.ts` |
| Auth Middleware | `src/middleware/auth.ts` |
| Checkout Validators | `src/validators/checkout.ts` |
| Subscription Validators | `src/validators/subscription.ts` |
| Webhook Validators | `src/validators/ls-webhook.ts` |
| Auth Validators | `src/validators/auth.ts` |
