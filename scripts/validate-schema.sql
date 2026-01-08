-- ============================================================================
-- Schema Validation Script
-- ============================================================================
-- This script validates that all database objects were created correctly
-- Run this after applying the migration to verify everything works
-- ============================================================================

\echo '============================================================================'
\echo 'Schema Validation Report'
\echo '============================================================================'
\echo ''

-- ----------------------------------------------------------------------------
-- Extensions
-- ----------------------------------------------------------------------------
\echo '1. Checking Extensions...'
SELECT
    extname as extension_name,
    extversion as version
FROM pg_extension
WHERE extname IN ('uuid-ossp', 'pgcrypto')
ORDER BY extname;

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------
\echo ''
\echo '2. Checking Tables...'
SELECT
    tablename as table_name,
    CASE WHEN rowsecurity THEN '✓ Enabled' ELSE '✗ Disabled' END as rls_status
FROM pg_tables
WHERE schemaname = 'public'
    AND tablename IN (
        'projects',
        'api_keys',
        'products',
        'customers',
        'transactions',
        'subscriptions',
        'idempotency_keys',
        'webhook_deliveries',
        'email_logs',
        'audit_logs'
    )
ORDER BY tablename;

-- ----------------------------------------------------------------------------
-- Views
-- ----------------------------------------------------------------------------
\echo ''
\echo '3. Checking Views...'
SELECT
    viewname as view_name,
    '✓ Exists' as status
FROM pg_views
WHERE schemaname = 'public'
    AND viewname IN (
        'active_subscriptions_vw',
        'recent_transactions_vw',
        'webhook_delivery_stats_vw'
    )
ORDER BY viewname;

-- ----------------------------------------------------------------------------
-- Foreign Keys
-- ----------------------------------------------------------------------------
\echo ''
\echo '4. Checking Foreign Keys...'
SELECT
    conrelid::regclass as table_name,
    confrelid::regclass as references_table,
    conname as constraint_name,
    '✓' as status
FROM pg_constraint
WHERE contype = 'f'
    AND conrelid::regclass::text IN (
        'api_keys',
        'products',
        'customers',
        'transactions',
        'subscriptions',
        'webhook_deliveries',
        'email_logs',
        'audit_logs'
    )
ORDER BY conrelid::regclass::text, conname;

-- ----------------------------------------------------------------------------
-- Unique Constraints
-- ----------------------------------------------------------------------------
\echo ''
\echo '5. Checking Unique Constraints...'
SELECT
    conrelid::regclass as table_name,
    conname as constraint_name,
    '✓' as status
FROM pg_constraint
WHERE contype = 'u'
    AND conrelid::regclass::text IN (
        'projects',
        'api_keys',
        'products',
        'customers',
        'transactions',
        'subscriptions',
        'idempotency_keys'
    )
ORDER BY conrelid::regclass::text, conname;

-- ----------------------------------------------------------------------------
-- Check Constraints
-- ----------------------------------------------------------------------------
\echo ''
\echo '6. Checking Check Constraints (Enums)...'
SELECT
    conrelid::regclass as table_name,
    conname as constraint_name,
    '✓' as status
FROM pg_constraint
WHERE contype = 'c'
    AND conrelid::regclass::text IN (
        'products',
        'transactions',
        'subscriptions',
        'webhook_deliveries',
        'email_logs'
    )
ORDER BY conrelid::regclass::text, conname;

-- ----------------------------------------------------------------------------
-- Indexes
-- ----------------------------------------------------------------------------
\echo ''
\echo '7. Checking Indexes (sample)...'
SELECT
    tablename as table_name,
    indexname as index_name,
    indexdef as definition
FROM pg_indexes
WHERE schemaname = 'public'
    AND tablename IN ('projects', 'api_keys', 'products')
ORDER BY tablename, indexname
LIMIT 20;

-- ----------------------------------------------------------------------------
-- RLS Policies
-- ----------------------------------------------------------------------------
\echo ''
\echo '8. Checking RLS Policies (count per table)...'
SELECT
    tablename as table_name,
    COUNT(policyname) as policy_count
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;

-- ----------------------------------------------------------------------------
-- Functions
-- ----------------------------------------------------------------------------
\echo ''
\echo '9. Checking Functions...'
SELECT
    p.proname as function_name,
    pg_get_functiondef(p.oid) ~ 'TRIGGER' as is_trigger,
    '✓' as status
FROM pg_proc p
JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname = 'public'
    AND p.proname IN (
        'update_updated_at_column',
        'cleanup_expired_idempotency_keys'
    )
ORDER BY p.proname;

-- ----------------------------------------------------------------------------
-- Triggers
-- ----------------------------------------------------------------------------
\echo ''
\echo '10. Checking Triggers...'
SELECT
    tgrelid::regclass as table_name,
    tgname as trigger_name,
    '✓' as status
FROM pg_trigger
WHERE tgname IN (
        'update_customers_updated_at',
        'update_subscriptions_updated_at'
    )
ORDER BY tgrelid::regclass::text;

-- ----------------------------------------------------------------------------
-- Row Counts
-- ----------------------------------------------------------------------------
\echo ''
\echo '11. Current Row Counts...'
SELECT
    'projects' as table_name,
    COUNT(*) as row_count
FROM projects
UNION ALL
SELECT 'api_keys', COUNT(*) FROM api_keys
UNION ALL
SELECT 'products', COUNT(*) FROM products
UNION ALL
SELECT 'customers', COUNT(*) FROM customers
UNION ALL
SELECT 'transactions', COUNT(*) FROM transactions
UNION ALL
SELECT 'subscriptions', COUNT(*) FROM subscriptions
UNION ALL
SELECT 'idempotency_keys', COUNT(*) FROM idempotency_keys
UNION ALL
SELECT 'webhook_deliveries', COUNT(*) FROM webhook_deliveries
UNION ALL
SELECT 'email_logs', COUNT(*) FROM email_logs
UNION ALL
SELECT 'audit_logs', COUNT(*) FROM audit_logs;

-- ----------------------------------------------------------------------------
-- Column Comments
-- ----------------------------------------------------------------------------
\echo ''
\echo '12. Checking Table Comments (sample)...'
SELECT
    tablename as table_name,
    obj_description((tablename::regclass)::oid, 'pg_class') as table_comment
FROM pg_tables
WHERE schemaname = 'public'
    AND obj_description((tablename::regclass)::oid, 'pg_class') IS NOT NULL
ORDER BY tablename
LIMIT 5;

-- ----------------------------------------------------------------------------
-- Final Summary
-- ----------------------------------------------------------------------------
\echo ''
\echo '============================================================================'
\echo 'Validation Complete!'
\echo '============================================================================'
\echo ''
\echo 'Expected Objects:'
\echo '  - 10 Tables'
\echo '  - 3 Views'
\echo '  - 2 Functions'
\echo '  - 2 Triggers'
\echo '  - 50+ Indexes'
\echo '  - 30+ RLS Policies'
\echo ''
\echo 'If all checks show ✓, the schema is correctly installed.'
\echo ''
