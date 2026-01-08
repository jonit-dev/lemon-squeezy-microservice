# Database Schema Reference Guide

## Quick Reference

### File Locations

- **Migration SQL**: `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/001_initial_schema.sql`
- **TypeScript Types**: `/home/joao/projects/lemon-squeezy-microservice/src/db/types.ts`
- **Documentation**: `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/README.md`

### Schema Statistics

- **Total Tables**: 10
- **Total Views**: 3
- **Total Indexes**: 50+
- **Total RLS Policies**: 30+
- **Migration File Size**: 32KB
- **Lines of SQL**: 827

## Table Summary

| Table | Purpose | Primary Key | Foreign Keys |
|-------|---------|-------------|--------------|
| projects | Tenant management | id | - |
| api_keys | API authentication | id | project_id |
| products | Product catalog | id | project_id |
| customers | Customer records | id | project_id |
| transactions | One-time purchases | id | project_id, product_id, customer_id |
| subscriptions | Recurring billing | id | project_id, customer_id, product_id |
| idempotency_keys | Deduplication | id | - |
| webhook_deliveries | Webhook tracking | id | project_id, idempotency_key |
| email_logs | Email tracking | id | project_id, customer_id |
| audit_logs | Audit trail | id | project_id |

## Key Features

### Security
- Row Level Security (RLS) enabled on all tables
- API keys stored as hashes using crypt()
- Service role has full access
- Authenticated users (API keys) have scoped access

### Performance
- Comprehensive indexes on all foreign keys
- Composite indexes for common query patterns
- JSONB columns for flexible metadata
- Automated timestamp updates via triggers

### Data Integrity
- Foreign key constraints with CASCADE deletes
- Unique constraints on natural keys
- CHECK constraints for enum-like columns
- NOT NULL constraints on required fields

### Audit Trail
- Complete audit log table
- Tracks actor, action, resource, and changes
- IP address logging
- Before/after state capture

## Common Query Patterns

### Get project by slug
```sql
SELECT * FROM projects WHERE slug = 'my-project';
```

### Get active subscriptions for a project
```sql
SELECT * FROM active_subscriptions_vw
WHERE project_id = 'uuid'
AND status = 'active';
```

### Get recent transactions for a customer
```sql
SELECT * FROM recent_transactions_vw
WHERE customer_id = 'uuid'
ORDER BY created_at DESC
LIMIT 10;
```

### Check for failed webhook deliveries
```sql
SELECT * FROM webhook_deliveries
WHERE project_id = 'uuid'
AND status = 'failed'
AND created_at > NOW() - INTERVAL '24 hours';
```

### Get customer credit balance (from metadata)
```sql
SELECT
    id,
    email,
    metadata->>'credits' as total_credits
FROM customers
WHERE project_id = 'uuid'
AND external_id = 'customer_123';
```

## Status Enums

### Transaction Status
- `pending` - Order created, awaiting payment
- `paid` - Payment successful
- `refunded` - Order refunded
- `failed` - Payment failed

### Subscription Status
- `active` - Subscription is active
- `past_due` - Payment failed, retrying
- `cancelled` - Subscription cancelled
- `unpaid` - Payment failed, not retrying
- `paused` - Subscription paused
- `trialing` - In trial period

### Webhook Delivery Status
- `pending` - Queued for delivery
- `delivered` - Successfully delivered
- `failed` - Failed after max retries
- `retrying` - Retrying after failure

### Email Log Status
- `pending` - Queued for sending
- `sent` - Sent to email provider
- `delivered` - Delivered to recipient
- `bounced` - Email bounced
- `failed` - Send failed

## Cascade Rules

### Project Deletion (CASCADE)
When a project is deleted, ALL related records are automatically deleted:
- All API keys
- All products
- All customers
- All transactions
- All subscriptions
- All webhook deliveries
- All email logs
- All audit logs

### Product Deletion (SET NULL)
When a product is deleted:
- References in transactions → NULL
- References in subscriptions → NULL

### Customer Deletion (CASCADE)
When a customer is deleted:
- All transactions
- All subscriptions
- Email logs → NULL (reference set to NULL)

## Index Strategy

### Single Column Indexes
- All foreign keys
- All status columns
- All timestamps
- Unique identifiers (LS IDs)

### Composite Indexes
- `(project_id, ls_product_id, ls_variant_id)` - Products lookup
- `(project_id, external_id)` - Customer lookup
- `(project_id, status)` - Filtering by status
- `(customer_id, created_at DESC)` - Recent transactions

### Special Indexes
- `(key_hash)` - API key authentication
- `(ls_order_id)` - Transaction lookup
- `(ls_subscription_id)` - Subscription lookup
- `(next_retry_at)` - Webhook retry queue

## Row Level Security

### Service Role
- Full CRUD access to all tables
- Used by backend services and cron jobs

### Authenticated (API Keys)
- Scoped access based on project_id
- Can only access their own project's data
- Can insert idempotency keys
- Can manage their own API key usage

## Triggers

### Automatic Timestamp Updates
- `customers.updated_at` - Updated on row modification
- `subscriptions.updated_at` - Updated on row modification

## Views

### active_subscriptions_vw
Combines subscription, customer, and product data for active subscriptions.

**Use Case**: Dashboard display, billing reports

### recent_transactions_vw
Combines transaction, customer, and product data, ordered by date.

**Use Case**: Transaction history, customer portal

### webhook_delivery_stats_vw
Aggregates webhook delivery statistics.

**Use Case**: Monitoring, alerting, health checks

## Maintenance Tasks

### Daily
- Check failed webhook deliveries
- Monitor bounced emails
- Review subscription expirations

### Weekly
- Clean expired idempotency keys
- Analyze query performance
- Review audit logs for anomalies

### Monthly
- Index maintenance (VACUUM ANALYZE)
- Storage usage review
- Security audit

## TypeScript Usage

### Import Types
```typescript
import {
  Project,
  Customer,
  Transaction,
  Subscription,
  TablesInsert,
  TablesUpdate
} from '@/db/types';
```

### Query with Types
```typescript
const { data: customer } = await supabase
  .from('customers')
  .select('*')
  .eq('project_id', projectId)
  .single();

// customer is typed as Customer
```

### Insert with Types
```typescript
const newCustomer: TablesInsert<'customers'> = {
  project_id: projectId,
  ls_customer_id: 'ls_123',
  email: 'user@example.com',
  // ... other fields
};
```

## Testing

### Seed Data
```sql
-- Create test project
INSERT INTO projects (name, slug, webhook_url)
VALUES ('Test Project', 'test-project', 'https://example.com/webhook');

-- Create test product
INSERT INTO products (project_id, ls_product_id, ls_variant_id, name, type, credits_amount)
VALUES ((SELECT id FROM projects WHERE slug = 'test-project'), 'ls_prod_123', 'ls_var_456', 'Test Product', 'one_time', 100);
```

### Verification Queries
```sql
-- Count all tables
SELECT
    'projects' as table_name, COUNT(*) as count FROM projects
UNION ALL SELECT 'api_keys', COUNT(*) FROM api_keys
UNION ALL SELECT 'products', COUNT(*) FROM products
UNION ALL SELECT 'customers', COUNT(*) FROM customers
UNION ALL SELECT 'transactions', COUNT(*) FROM transactions
UNION ALL SELECT 'subscriptions', COUNT(*) FROM subscriptions
UNION ALL SELECT 'idempotency_keys', COUNT(*) FROM idempotency_keys
UNION ALL SELECT 'webhook_deliveries', COUNT(*) FROM webhook_deliveries
UNION ALL SELECT 'email_logs', COUNT(*) FROM email_logs
UNION ALL SELECT 'audit_logs', COUNT(*) FROM audit_logs;

-- Check RLS is enabled
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```

## Support

For detailed documentation, see:
- Full README: `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/README.md`
- Migration file: `/home/joao/projects/lemon-squeezy-microservice/supabase/migrations/001_initial_schema.sql`
- Type definitions: `/home/joao/projects/lemon-squeezy-microservice/src/db/types.ts`
