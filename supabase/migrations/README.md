# LemonPay Database Schema

## Overview

This document describes the database schema for the LemonPay microservice, which handles payment processing, webhook management, and credit systems using LemonSqueezy as the payment provider.

## Migration Files

### 001_initial_schema.sql

The initial schema migration creates all necessary tables, indexes, functions, views, and Row Level Security (RLS) policies.

## Tables

### 1. projects

Represents a tenant/project using the LemonPay microservice.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| name | VARCHAR(255) | Project name |
| slug | VARCHAR(100) | Unique URL-friendly identifier |
| webhook_url | TEXT | URL to receive webhook events |
| webhook_secret | VARCHAR(255) | Secret for webhook signature verification |
| from_email | VARCHAR(255) | Default sender email |
| emails_enabled | BOOLEAN | Whether email notifications are enabled |
| email_settings | JSONB | Additional email configuration |
| metadata | JSONB | Additional project data |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Indexes:**
- `idx_projects_slug`
- `idx_projects_webhook_url`

### 2. api_keys

Authentication credentials for API access.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| key_hash | VARCHAR(255) | Hashed API key |
| key_prefix | VARCHAR(20) | Key prefix for identification |
| name | VARCHAR(100) | Key name/description |
| is_active | BOOLEAN | Active status |
| last_used_at | TIMESTAMPTZ | Last usage timestamp |
| expires_at | TIMESTAMPTZ | Optional expiration |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Indexes:**
- `idx_api_keys_project_id`
- `idx_api_keys_key_hash`
- `idx_api_keys_key_prefix`
- `idx_api_keys_is_active`

### 3. products

Products synchronized from LemonSqueezy.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| ls_product_id | VARCHAR(100) | LemonSqueezy product ID |
| ls_variant_id | VARCHAR(100) | LemonSqueezy variant ID |
| name | VARCHAR(255) | Product name |
| type | VARCHAR(50) | Product type (one_time/subscription) |
| credits_amount | INTEGER | Credits granted on purchase |
| is_active | BOOLEAN | Active status |
| metadata | JSONB | Additional product data |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Unique Constraint:** `(project_id, ls_product_id, ls_variant_id)`

**Indexes:**
- `idx_products_project_id`
- `idx_products_ls_product_id`
- `idx_products_ls_variant_id`
- `idx_products_type`
- `idx_products_is_active`

### 4. customers

Customer records synchronized from LemonSqueezy.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| external_id | VARCHAR(100) | External customer ID |
| ls_customer_id | VARCHAR(100) | LemonSqueezy customer ID |
| email | VARCHAR(255) | Customer email |
| name | VARCHAR(255) | Customer name |
| metadata | JSONB | Additional customer data |
| created_at | TIMESTAMPTZ | Creation timestamp |
| updated_at | TIMESTAMPTZ | Last update timestamp |

**Unique Constraints:**
- `(project_id, ls_customer_id)`
- `(project_id, external_id)`

**Indexes:**
- `idx_customers_project_id`
- `idx_customers_ls_customer_id`
- `idx_customers_external_id`
- `idx_customers_email`

### 5. transactions

One-time purchase transactions.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| product_id | UUID | Foreign key to products (SET NULL) |
| customer_id | UUID | Foreign key to customers (CASCADE) |
| ls_order_id | VARCHAR(100) | LemonSqueezy order ID |
| status | VARCHAR(50) | Transaction status |
| amount_cents | INTEGER | Amount in cents |
| refunded_amount_cents | INTEGER | Refunded amount |
| currency | VARCHAR(3) | Currency code (default: USD) |
| receipt_url | TEXT | Receipt URL |
| ls_payload | JSONB | Full LemonSqueezy data |
| metadata | JSONB | Additional transaction data |
| created_at | TIMESTAMPTZ | Creation timestamp |
| refunded_at | TIMESTAMPTZ | Refund timestamp |

**Status Values:** `pending`, `paid`, `refunded`, `failed`

**Indexes:**
- `idx_transactions_project_id`
- `idx_transactions_product_id`
- `idx_transactions_customer_id`
- `idx_transactions_ls_order_id`
- `idx_transactions_status`
- `idx_transactions_created_at`

### 6. subscriptions

Subscription records from LemonSqueezy.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| customer_id | UUID | Foreign key to customers (CASCADE) |
| product_id | UUID | Foreign key to products (SET NULL) |
| ls_subscription_id | VARCHAR(100) | LemonSqueezy subscription ID |
| status | VARCHAR(50) | Subscription status |
| ls_variant_id | VARCHAR(100) | LemonSqueezy variant ID |
| cancel_at_period_end | BOOLEAN | Cancel at period end |
| current_period_start | TIMESTAMPTZ | Current period start |
| current_period_end | TIMESTAMPTZ | Current period end |
| paused_at | TIMESTAMPTZ | Paused timestamp |
| cancelled_at | TIMESTAMPTZ | Cancelled timestamp |
| created_at | TIMESTAMPTZ | Creation timestamp |
| updated_at | TIMESTAMPTZ | Last update timestamp |

**Status Values:** `active`, `past_due`, `cancelled`, `unpaid`, `paused`, `trialing`

**Indexes:**
- `idx_subscriptions_project_id`
- `idx_subscriptions_customer_id`
- `idx_subscriptions_product_id`
- `idx_subscriptions_ls_subscription_id`
- `idx_subscriptions_status`
- `idx_subscriptions_current_period_end`

### 7. idempotency_keys

Prevents duplicate processing of webhook events.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| key | VARCHAR(255) | Unique idempotency key |
| event_type | VARCHAR(100) | Event type |
| result | JSONB | Cached processing result |
| created_at | TIMESTAMPTZ | Creation timestamp |
| expires_at | TIMESTAMPTZ | Expiration timestamp (24h default) |

**Indexes:**
- `idx_idempotency_keys_key`
- `idx_idempotency_keys_event_type`
- `idx_idempotency_keys_expires_at`

### 8. webhook_deliveries

Tracks webhook deliveries to client applications.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| idempotency_key | UUID | Foreign key to idempotency_keys (SET NULL) |
| event_type | VARCHAR(100) | Event type |
| payload | JSONB | Webhook payload |
| status | VARCHAR(50) | Delivery status |
| attempts | INTEGER | Number of attempts |
| max_attempts | INTEGER | Maximum retry attempts (default: 3) |
| last_error | TEXT | Last error message |
| last_status_code | INTEGER | Last HTTP status code |
| next_retry_at | TIMESTAMPTZ | Next retry timestamp |
| delivered_at | TIMESTAMPTZ | Delivery timestamp |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Status Values:** `pending`, `delivered`, `failed`, `retrying`

**Indexes:**
- `idx_webhook_deliveries_project_id`
- `idx_webhook_deliveries_idempotency_key`
- `idx_webhook_deliveries_event_type`
- `idx_webhook_deliveries_status`
- `idx_webhook_deliveries_next_retry_at`

### 9. email_logs

Tracks email notifications sent via Resend.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| customer_id | UUID | Foreign key to customers (SET NULL) |
| resend_id | VARCHAR(100) | Resend email ID |
| template | VARCHAR(100) | Email template name |
| to_email | VARCHAR(255) | Recipient email |
| subject | VARCHAR(500) | Email subject |
| status | VARCHAR(50) | Email status |
| metadata | JSONB | Additional email data |
| sent_at | TIMESTAMPTZ | Sent timestamp |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Status Values:** `pending`, `sent`, `delivered`, `bounced`, `failed`

**Indexes:**
- `idx_email_logs_project_id`
- `idx_email_logs_customer_id`
- `idx_email_logs_resend_id`
- `idx_email_logs_status`
- `idx_email_logs_template`
- `idx_email_logs_to_email`

### 10. audit_logs

Audit trail for all operations.

| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| project_id | UUID | Foreign key to projects (CASCADE) |
| actor | VARCHAR(255) | Actor (user_id or system) |
| action | VARCHAR(100) | Action performed |
| resource_type | VARCHAR(100) | Resource type |
| resource_id | VARCHAR(100) | Resource ID |
| before_state | JSONB | State before change |
| after_state | JSONB | State after change |
| ip_address | INET | Actor IP address |
| created_at | TIMESTAMPTZ | Creation timestamp |

**Indexes:**
- `idx_audit_logs_project_id`
- `idx_audit_logs_actor`
- `idx_audit_logs_action`
- `idx_audit_logs_resource`
- `idx_audit_logs_created_at`

## Views

### active_subscriptions_vw

Active subscriptions with customer and product details.

```sql
SELECT
    s.id, s.project_id, s.ls_subscription_id, s.status,
    s.current_period_start, s.current_period_end, s.cancel_at_period_end,
    c.id as customer_id, c.email as customer_email, c.name as customer_name,
    c.external_id as customer_external_id,
    p.id as product_id, p.name as product_name, p.type as product_type,
    p.credits_amount
FROM subscriptions s
JOIN customers c ON s.customer_id = c.id
LEFT JOIN products p ON s.product_id = p.id
WHERE s.status = 'active'
```

### recent_transactions_vw

Recent transactions with customer and product details (ordered by created_at DESC).

### webhook_delivery_stats_vw

Webhook delivery statistics grouped by project, event_type, and status.

## Functions

### update_updated_at_column()

Automatically updates the `updated_at` timestamp on rows in tables that have this column.

**Applied to:**
- customers
- subscriptions

### cleanup_expired_idempotency_keys()

Removes expired idempotency keys from the database. Can be scheduled as a periodic job.

## Row Level Security (RLS)

All tables have RLS enabled with the following policies:

### Service Role
- Full access to all tables (CRUD operations)

### Authenticated (API Keys)
- **Projects**: Can view their own project
- **API Keys**: Can view and update their own keys
- **Products**: Can view their project's products
- **Customers**: Can view, insert, and update their project's customers
- **Transactions**: Can view and insert their project's transactions
- **Subscriptions**: Can view, insert, and update their project's subscriptions
- **Idempotency Keys**: Can insert and view keys
- **Webhook Deliveries**: Can view, insert, and update their project's deliveries
- **Email Logs**: Can view and insert their project's logs
- **Audit Logs**: Can view and insert their project's logs

## Foreign Key Relationships

```
projects (1) ──< (N) api_keys
projects (1) ──< (N) products
projects (1) ──< (N) customers
projects (1) ──< (N) transactions
projects (1) ──< (N) subscriptions
projects (1) ──< (N) webhook_deliveries
projects (1) ──< (N) email_logs
projects (1) ──< (N) audit_logs

products (1) ──< (N) transactions
products (1) ──< (N) subscriptions

customers (1) ──< (N) transactions
customers (1) ──< (N) subscriptions
customers (1) ──< (N) email_logs

idempotency_keys (1) ──< (N) webhook_deliveries
```

## Cascade Delete Rules

- **CASCADE**: When a project is deleted, all related records are deleted
  - api_keys
  - products
  - customers
  - transactions
  - subscriptions
  - webhook_deliveries
  - email_logs
  - audit_logs

- **SET NULL**: When a product is deleted, references in transactions/subscriptions are set to NULL
- **SET NULL**: When a customer is deleted, references in email_logs are set to NULL

## Data Types

### JSONB Columns

Most tables include a `metadata` JSONB column for storing additional flexible data:

- `projects.metadata`: Project-specific configuration
- `products.metadata`: Product attributes
- `customers.metadata`: Customer attributes
- `transactions.metadata`: Transaction metadata
- `email_logs.metadata`: Email delivery metadata

### Enum-like Constraints

Several columns use CHECK constraints to enforce valid values:

- `products.type`: 'one_time', 'subscription'
- `transactions.status`: 'pending', 'paid', 'refunded', 'failed'
- `subscriptions.status`: 'active', 'past_due', 'cancelled', 'unpaid', 'paused', 'trialing'
- `webhook_deliveries.status`: 'pending', 'delivered', 'failed', 'retrying'
- `email_logs.status`: 'pending', 'sent', 'delivered', 'bounced', 'failed'

## Performance Optimization

### Indexes

All frequently queried columns have indexes for optimal performance:
- Foreign keys
- Status columns
- Timestamp columns (created_at, updated_at)
- Unique identifiers (ls_order_id, ls_subscription_id, etc.)
- Composite indexes for common query patterns

### Composite Indexes

Several composite indexes exist for common query patterns:
- `idx_products_project_ls`: (project_id, ls_product_id, ls_variant_id)
- `idx_customers_project_external`: (project_id, external_id)
- `idx_transactions_project_status`: (project_id, status)
- `idx_subscriptions_project_status`: (project_id, status)
- `idx_webhook_deliveries_project_status`: (project_id, status)

## Migration Usage

### Applying the Migration

```bash
# Using Supabase CLI
supabase db push

# Or manually
psql -h your-db-host -U postgres -d your-database -f 001_initial_schema.sql
```

### Rolling Back

To rollback this migration, you would need to manually drop all objects:

```sql
DROP VIEW IF EXISTS active_subscriptions_vw;
DROP VIEW IF EXISTS recent_transactions_vw;
DROP VIEW IF EXISTS webhook_delivery_stats_vw;

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS email_logs;
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS idempotency_keys;
DROP TABLE IF EXISTS subscriptions;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS projects;

DROP FUNCTION IF EXISTS cleanup_expired_idempotency_keys();
DROP FUNCTION IF EXISTS update_updated_at_column();
```

## TypeScript Types

TypeScript types matching this schema are available in:

```
src/db/types.ts
```

This file includes:
- All table row types
- Insert and update types
- View types
- Enum types
- Utility types for queries
- API response types

## Security Considerations

1. **API Key Hash**: All API keys are stored hashed using `crypt()` function
2. **Webhook Secrets**: Stored securely for signature verification
3. **Row Level Security**: All tables protected with RLS policies
4. **Audit Trail**: All operations logged for compliance
5. **IP Tracking**: IP addresses logged in audit_logs

## Maintenance

### Regular Tasks

1. **Cleanup Idempotency Keys**: Run `cleanup_expired_idempotency_keys()` periodically
2. **Monitor Webhook Retries**: Check webhook_deliveries for failed deliveries
3. **Audit Log Review**: Regular review of audit_logs for security
4. **Index Maintenance**: Regular `VACUUM ANALYZE` for optimal performance

### Monitoring Queries

```sql
-- Failed webhook deliveries
SELECT * FROM webhook_deliveries
WHERE status = 'failed'
AND created_at > NOW() - INTERVAL '24 hours';

-- Bounced emails
SELECT * FROM email_logs
WHERE status = 'bounced'
AND created_at > NOW() - INTERVAL '7 days';

-- Expiring subscriptions
SELECT * FROM subscriptions
WHERE status = 'active'
AND current_period_end < NOW() + INTERVAL '3 days';
```

## Support

For questions or issues related to the database schema, please refer to the main project documentation or contact the development team.
