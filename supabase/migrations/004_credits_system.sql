-- ============================================================================
-- Migration: Credits & Usage-Based Billing System (Dual-Pool)
-- Version: 1.0.0
-- Description: Create credit tables with dual-pool support (subscription + purchased)
-- PRD: PRD-002 - Credits & Usage-Based Billing System
-- ============================================================================

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- Credit Pool Types
-- ============================================================================

-- Pool type enum for type safety
DO $$ BEGIN
    CREATE TYPE credit_pool_type AS ENUM ('subscription', 'purchased');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Credit transaction type enum
DO $$ BEGIN
    CREATE TYPE credit_transaction_type AS ENUM (
        'grant',
        'consume',
        'refund',
        'expire',
        'adjustment',
        'purchase'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Credit source enum
DO $$ BEGIN
    CREATE TYPE credit_source AS ENUM (
        'subscription_created',
        'subscription_renewal',
        'credit_pack',
        'api',
        'admin',
        'expiry',
        'refund'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ============================================================================
-- Credit Pools Table
-- Stores individual credit pools (subscription vs purchased)
-- ============================================================================

CREATE TABLE IF NOT EXISTS credit_pools (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    pool_type credit_pool_type NOT NULL,
    total_credits BIGINT NOT NULL DEFAULT 0,
    used_credits BIGINT NOT NULL DEFAULT 0,
    reserved_credits BIGINT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ, -- NULL for purchased (never expires)
    source_id VARCHAR(255), -- subscription_id for subscription pools, order_id for purchased
    source_type VARCHAR(50), -- 'subscription', 'order', 'admin'
    source_name VARCHAR(255), -- Human-readable source name (e.g., "Pro Plan", "500 Credit Pack")
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Ensure unique pool per customer+type+source combination
    CONSTRAINT credit_pools_unique_source UNIQUE(project_id, customer_id, pool_type, source_id),

    -- Ensure credits are never negative
    CONSTRAINT credit_pools_non_negative_total CHECK (total_credits >= 0),
    CONSTRAINT credit_pools_non_negative_used CHECK (used_credits >= 0),
    CONSTRAINT credit_pools_non_negative_reserved CHECK (reserved_credits >= 0),

    -- Ensure used + reserved doesn't exceed total
    CONSTRAINT credit_pools_valid_balance CHECK (used_credits + reserved_credits <= total_credits)
);

-- Add comments
COMMENT ON TABLE credit_pools IS 'Individual credit pools for dual-pool credit system (subscription vs purchased)';
COMMENT ON COLUMN credit_pools.pool_type IS 'Type of credit pool: subscription (may expire) or purchased (never expires)';
COMMENT ON COLUMN credit_pools.expires_at IS 'Expiry date for subscription credits. NULL for purchased credits (never expire)';
COMMENT ON COLUMN credit_pools.reserved_credits IS 'Credits reserved for in-flight operations';
COMMENT ON COLUMN credit_pools.source_id IS 'Reference to source: subscription_id or order_id';

-- ============================================================================
-- Credit Balances Table
-- Aggregated view of customer credit balances across all pools
-- ============================================================================

CREATE TABLE IF NOT EXISTS credit_balances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    subscription_credits BIGINT NOT NULL DEFAULT 0,
    purchased_credits BIGINT NOT NULL DEFAULT 0,
    total_reserved BIGINT NOT NULL DEFAULT 0,
    last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Ensure unique balance per customer
    CONSTRAINT credit_balances_unique_customer UNIQUE(project_id, customer_id),

    -- Ensure non-negative values
    CONSTRAINT credit_balances_non_negative_subscription CHECK (subscription_credits >= 0),
    CONSTRAINT credit_balances_non_negative_purchased CHECK (purchased_credits >= 0),
    CONSTRAINT credit_balances_non_negative_reserved CHECK (total_reserved >= 0)
);

-- Add comments
COMMENT ON TABLE credit_balances IS 'Aggregated credit balances per customer (cache for quick lookups)';
COMMENT ON COLUMN credit_balances.subscription_credits IS 'Available credits from subscription pools';
COMMENT ON COLUMN credit_balances.purchased_credits IS 'Available credits from purchased pools';
COMMENT ON COLUMN credit_balances.total_reserved IS 'Total credits reserved across all pools';

-- ============================================================================
-- Credit Transactions Table
-- Audit log of all credit operations
-- ============================================================================

CREATE TABLE IF NOT EXISTS credit_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    pool_id UUID REFERENCES credit_pools(id) ON DELETE SET NULL,
    pool_type credit_pool_type NOT NULL,
    amount BIGINT NOT NULL, -- Positive for grants, negative for consumption
    balance_after BIGINT NOT NULL, -- Balance in that specific pool after transaction
    total_balance_after BIGINT NOT NULL, -- Total balance across all pools after transaction
    type credit_transaction_type NOT NULL,
    source credit_source NOT NULL,
    reference_type VARCHAR(50), -- 'subscription', 'order', 'manual'
    reference_id VARCHAR(255),
    description TEXT,
    metadata JSONB DEFAULT '{}',
    idempotency_key VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Prevent duplicate operations with same idempotency key
    CONSTRAINT credit_transactions_unique_idempotency UNIQUE(idempotency_key)
);

-- Add comments
COMMENT ON TABLE credit_transactions IS 'Audit log of all credit operations';
COMMENT ON COLUMN credit_transactions.amount IS 'Credit amount: positive for grants, negative for consumption';
COMMENT ON COLUMN credit_transactions.balance_after IS 'Pool balance after this transaction';
COMMENT ON COLUMN credit_transactions.total_balance_after IS 'Total customer balance after this transaction';
COMMENT ON COLUMN credit_transactions.idempotency_key IS 'Unique key to prevent duplicate operations (e.g., webhook replays)';

-- ============================================================================
-- Usage Records Table
-- For syncing usage to Lemon Squeezy
-- ============================================================================

CREATE TABLE IF NOT EXISTS usage_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
    ls_subscription_item_id VARCHAR(255),
    quantity BIGINT NOT NULL,
    action VARCHAR(20) NOT NULL DEFAULT 'increment',
    reported_to_ls BOOLEAN NOT NULL DEFAULT FALSE,
    ls_usage_record_id VARCHAR(255),
    reported_at TIMESTAMPTZ,
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Validate action type
    CONSTRAINT usage_records_valid_action CHECK (action IN ('increment', 'set'))
);

-- Add comments
COMMENT ON TABLE usage_records IS 'Usage records for syncing to Lemon Squeezy for metered billing';
COMMENT ON COLUMN usage_records.action IS 'How to apply the quantity: increment (add) or set (replace)';
COMMENT ON COLUMN usage_records.reported_to_ls IS 'Whether this record has been reported to Lemon Squeezy';

-- ============================================================================
-- Add is_credits_pack to products table
-- ============================================================================

ALTER TABLE products
ADD COLUMN IF NOT EXISTS is_credits_pack BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN products.is_credits_pack IS 'Whether this product is a credit pack (one-time purchase, credits never expire)';

-- ============================================================================
-- Indexes
-- ============================================================================

-- Credit pools indexes
CREATE INDEX IF NOT EXISTS idx_credit_pools_customer
    ON credit_pools(project_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_credit_pools_consumption
    ON credit_pools(project_id, customer_id, pool_type, expires_at)
    WHERE (total_credits - used_credits - reserved_credits) > 0;

CREATE INDEX IF NOT EXISTS idx_credit_pools_expiry
    ON credit_pools(expires_at)
    WHERE expires_at IS NOT NULL AND (total_credits - used_credits - reserved_credits) > 0;

-- Credit balances indexes
CREATE INDEX IF NOT EXISTS idx_credit_balances_customer
    ON credit_balances(project_id, customer_id);

-- Credit transactions indexes
CREATE INDEX IF NOT EXISTS idx_credit_transactions_customer
    ON credit_transactions(project_id, customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_pool
    ON credit_transactions(pool_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_idempotency
    ON credit_transactions(idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- Usage records indexes
CREATE INDEX IF NOT EXISTS idx_usage_records_unreported
    ON usage_records(reported_to_ls)
    WHERE reported_to_ls = FALSE;

CREATE INDEX IF NOT EXISTS idx_usage_records_customer
    ON usage_records(project_id, customer_id, created_at DESC);

-- ============================================================================
-- Triggers for updated_at
-- ============================================================================

-- Trigger function for updated_at (if not exists)
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Add updated_at trigger to credit_pools
DROP TRIGGER IF EXISTS update_credit_pools_updated_at ON credit_pools;
CREATE TRIGGER update_credit_pools_updated_at
    BEFORE UPDATE ON credit_pools
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- Function to sync credit_balances from credit_pools
-- ============================================================================

CREATE OR REPLACE FUNCTION sync_credit_balance(p_project_id UUID, p_customer_id UUID)
RETURNS void AS $$
DECLARE
    v_subscription_credits BIGINT;
    v_purchased_credits BIGINT;
    v_total_reserved BIGINT;
BEGIN
    -- Calculate subscription credits (available = total - used - reserved, only non-expired)
    SELECT COALESCE(SUM(total_credits - used_credits - reserved_credits), 0)
    INTO v_subscription_credits
    FROM credit_pools
    WHERE project_id = p_project_id
      AND customer_id = p_customer_id
      AND pool_type = 'subscription'
      AND (expires_at IS NULL OR expires_at > NOW());

    -- Calculate purchased credits (available = total - used - reserved)
    SELECT COALESCE(SUM(total_credits - used_credits - reserved_credits), 0)
    INTO v_purchased_credits
    FROM credit_pools
    WHERE project_id = p_project_id
      AND customer_id = p_customer_id
      AND pool_type = 'purchased';

    -- Calculate total reserved
    SELECT COALESCE(SUM(reserved_credits), 0)
    INTO v_total_reserved
    FROM credit_pools
    WHERE project_id = p_project_id
      AND customer_id = p_customer_id;

    -- Upsert the credit balance
    INSERT INTO credit_balances (project_id, customer_id, subscription_credits, purchased_credits, total_reserved, last_updated_at)
    VALUES (p_project_id, p_customer_id, v_subscription_credits, v_purchased_credits, v_total_reserved, NOW())
    ON CONFLICT (project_id, customer_id)
    DO UPDATE SET
        subscription_credits = EXCLUDED.subscription_credits,
        purchased_credits = EXCLUDED.purchased_credits,
        total_reserved = EXCLUDED.total_reserved,
        last_updated_at = NOW();
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION sync_credit_balance IS 'Syncs the credit_balances table from credit_pools for a specific customer';

-- ============================================================================
-- END OF MIGRATION
-- ============================================================================
