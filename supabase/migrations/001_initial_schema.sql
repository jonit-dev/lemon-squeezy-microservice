-- ============================================================================
-- LemonPay Microservice - Initial Database Schema
-- Version: 1.0.0
-- Description: Complete schema for payment processing, webhooks, and credits
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- TABLES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Projects Table
-- ----------------------------------------------------------------------------
-- Represents a tenant/project using the LemonPay microservice
-- Each project has its own API keys, products, customers, and transactions
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    webhook_url TEXT,
    webhook_secret VARCHAR(255),
    from_email VARCHAR(255),
    emails_enabled BOOLEAN DEFAULT FALSE,
    email_settings JSONB DEFAULT '{}',
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE projects IS 'Tenant projects that use the LemonPay microservice';
COMMENT ON COLUMN projects.webhook_url IS 'URL to receive webhook events from LemonSqueezy';
COMMENT ON COLUMN projects.webhook_secret IS 'Secret for verifying webhook signatures';
COMMENT ON COLUMN projects.from_email IS 'Default sender email for notifications';
COMMENT ON COLUMN projects.emails_enabled IS 'Whether email notifications are enabled';
COMMENT ON COLUMN projects.email_settings IS 'Additional email configuration (templates, etc.)';
COMMENT ON COLUMN projects.metadata IS 'Additional project-specific data';

-- ----------------------------------------------------------------------------
-- API Keys Table
-- ----------------------------------------------------------------------------
-- Authentication credentials for API access
CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key_hash VARCHAR(255) NOT NULL UNIQUE,
    key_prefix VARCHAR(20) NOT NULL,
    name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE api_keys IS 'API authentication keys for projects';
COMMENT ON COLUMN api_keys.key_hash IS 'Hashed API key using crypt()';
COMMENT ON COLUMN api_keys.key_prefix IS 'First few characters for identification';
COMMENT ON COLUMN api_keys.last_used_at IS 'Timestamp of last API usage';
COMMENT ON COLUMN api_keys.expires_at IS 'Optional expiration date for the key';

-- ----------------------------------------------------------------------------
-- Products Table
-- ----------------------------------------------------------------------------
-- Products and variants from LemonSqueezy
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ls_product_id VARCHAR(100) NOT NULL,
    ls_variant_id VARCHAR(100) NOT NULL,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('one_time', 'subscription')),
    credits_amount INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(project_id, ls_product_id, ls_variant_id)
);

COMMENT ON TABLE products IS 'Products synchronized from LemonSqueezy';
COMMENT ON COLUMN products.ls_product_id IS 'LemonSqueezy product ID';
COMMENT ON COLUMN products.ls_variant_id IS 'LemonSqueezy variant ID';
COMMENT ON COLUMN products.type IS 'Product type: one_time or subscription';
COMMENT ON COLUMN products.credits_amount IS 'Credits granted on purchase';

-- ----------------------------------------------------------------------------
-- Customers Table
-- ----------------------------------------------------------------------------
-- Customer records synchronized from LemonSqueezy
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    external_id VARCHAR(100),
    ls_customer_id VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL,
    name VARCHAR(255),
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(project_id, ls_customer_id),
    UNIQUE(project_id, external_id)
);

COMMENT ON TABLE customers IS 'Customers synchronized from LemonSqueezy';
COMMENT ON COLUMN customers.external_id IS 'External customer ID from client application';
COMMENT ON COLUMN customers.ls_customer_id IS 'LemonSqueezy customer ID';

-- ----------------------------------------------------------------------------
-- Transactions Table
-- ----------------------------------------------------------------------------
-- One-time purchase transactions
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    ls_order_id VARCHAR(100) NOT NULL UNIQUE,
    status VARCHAR(50) NOT NULL CHECK (status IN ('pending', 'paid', 'refunded', 'failed')),
    amount_cents INTEGER NOT NULL,
    refunded_amount_cents INTEGER DEFAULT 0,
    currency VARCHAR(3) NOT NULL DEFAULT 'USD',
    receipt_url TEXT,
    ls_payload JSONB DEFAULT '{}',
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    refunded_at TIMESTAMPTZ
);

COMMENT ON TABLE transactions IS 'One-time purchase transactions';
COMMENT ON COLUMN transactions.ls_order_id IS 'LemonSqueezy order ID';
COMMENT ON COLUMN transactions.amount_cents IS 'Transaction amount in cents';
COMMENT ON COLUMN transactions.refunded_amount_cents IS 'Amount refunded in cents';
COMMENT ON COLUMN transactions.ls_payload IS 'Full LemonSqueezy order data';

-- ----------------------------------------------------------------------------
-- Subscriptions Table
-- ----------------------------------------------------------------------------
-- Subscription records
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,
    ls_subscription_id VARCHAR(100) NOT NULL UNIQUE,
    status VARCHAR(50) NOT NULL CHECK (status IN ('active', 'past_due', 'cancelled', 'unpaid', 'paused', 'trialing')),
    ls_variant_id VARCHAR(100) NOT NULL,
    cancel_at_period_end BOOLEAN DEFAULT FALSE,
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    paused_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE subscriptions IS 'Subscription records from LemonSqueezy';
COMMENT ON COLUMN subscriptions.ls_subscription_id IS 'LemonSqueezy subscription ID';
COMMENT ON COLUMN subscriptions.status IS 'Current subscription status';
COMMENT ON COLUMN subscriptions.cancel_at_period_end IS 'Will cancel at period end';
COMMENT ON COLUMN subscriptions.current_period_start IS 'Start of current billing period';
COMMENT ON COLUMN subscriptions.current_period_end IS 'End of current billing period';

-- ----------------------------------------------------------------------------
-- Idempotency Keys Table
-- ----------------------------------------------------------------------------
-- Prevent duplicate processing of webhook events
CREATE TABLE IF NOT EXISTS idempotency_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    key VARCHAR(255) NOT NULL UNIQUE,
    event_type VARCHAR(100) NOT NULL,
    result JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ DEFAULT NOW() + INTERVAL '24 hours'
);

COMMENT ON TABLE idempotency_keys IS 'Idempotency keys for webhook event deduplication';
COMMENT ON COLUMN idempotency_keys.key IS 'Unique idempotency key (usually LS event ID)';
COMMENT ON COLUMN idempotency_keys.event_type IS 'Type of event (order_created, etc.)';
COMMENT ON COLUMN idempotency_keys.result IS 'Cached result of processing';
COMMENT ON COLUMN idempotency_keys.expires_at IS 'When the key expires (24 hours default)';

-- ----------------------------------------------------------------------------
-- Webhook Deliveries Table
-- ----------------------------------------------------------------------------
-- Track webhook deliveries to client applications
CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    idempotency_key UUID REFERENCES idempotency_keys(id) ON DELETE SET NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    status VARCHAR(50) NOT NULL CHECK (status IN ('pending', 'delivered', 'failed', 'retrying')),
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    last_error TEXT,
    last_status_code INTEGER,
    next_retry_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE webhook_deliveries IS 'Webhook delivery attempts to client applications';
COMMENT ON COLUMN webhook_deliveries.event_type IS 'Type of event being delivered';
COMMENT ON COLUMN webhook_deliveries.payload IS 'Webhook payload data';
COMMENT ON COLUMN webhook_deliveries.status IS 'Delivery status';
COMMENT ON COLUMN webhook_deliveries.attempts IS 'Number of delivery attempts';
COMMENT ON COLUMN webhook_deliveries.last_error IS 'Last error message if failed';
COMMENT ON COLUMN webhook_deliveries.last_status_code IS 'HTTP status code from last attempt';
COMMENT ON COLUMN webhook_deliveries.next_retry_at IS 'Scheduled time for next retry';

-- ----------------------------------------------------------------------------
-- Email Logs Table
-- ----------------------------------------------------------------------------
-- Track email notifications sent via Resend
CREATE TABLE IF NOT EXISTS email_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    resend_id VARCHAR(100),
    template VARCHAR(100) NOT NULL,
    to_email VARCHAR(255) NOT NULL,
    subject VARCHAR(500) NOT NULL,
    status VARCHAR(50) NOT NULL CHECK (status IN ('pending', 'sent', 'delivered', 'bounced', 'failed')),
    metadata JSONB DEFAULT '{}',
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE email_logs IS 'Email notification logs sent via Resend';
COMMENT ON COLUMN email_logs.resend_id IS 'Resend email ID';
COMMENT ON COLUMN email_logs.template IS 'Email template name';
COMMENT ON COLUMN email_logs.to_email IS 'Recipient email';
COMMENT ON COLUMN email_logs.subject IS 'Email subject line';
COMMENT ON COLUMN email_logs.status IS 'Email delivery status';

-- ----------------------------------------------------------------------------
-- Audit Logs Table
-- ----------------------------------------------------------------------------
-- Audit trail for all operations
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    actor VARCHAR(255) NOT NULL,
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100) NOT NULL,
    resource_id VARCHAR(100) NOT NULL,
    before_state JSONB,
    after_state JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE audit_logs IS 'Audit trail for all operations';
COMMENT ON COLUMN audit_logs.actor IS 'Who performed the action (user_id or system)';
COMMENT ON COLUMN audit_logs.action IS 'Action performed (create, update, delete, etc.)';
COMMENT ON COLUMN audit_logs.resource_type IS 'Type of resource affected';
COMMENT ON COLUMN audit_logs.resource_id IS 'ID of the affected resource';
COMMENT ON COLUMN audit_logs.before_state IS 'State before the change';
COMMENT ON COLUMN audit_logs.after_state IS 'State after the change';
COMMENT ON COLUMN audit_logs.ip_address IS 'IP address of the actor';

-- ============================================================================
-- INDEXES
-- ============================================================================

-- Projects indexes
CREATE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);
CREATE INDEX IF NOT EXISTS idx_projects_webhook_url ON projects(webhook_url);

-- API Keys indexes
CREATE INDEX IF NOT EXISTS idx_api_keys_project_id ON api_keys(project_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_key_prefix ON api_keys(key_prefix);
CREATE INDEX IF NOT EXISTS idx_api_keys_is_active ON api_keys(is_active);

-- Products indexes
CREATE INDEX IF NOT EXISTS idx_products_project_id ON products(project_id);
CREATE INDEX IF NOT EXISTS idx_products_ls_product_id ON products(ls_product_id);
CREATE INDEX IF NOT EXISTS idx_products_ls_variant_id ON products(ls_variant_id);
CREATE INDEX IF NOT EXISTS idx_products_type ON products(type);
CREATE INDEX IF NOT EXISTS idx_products_is_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_project_ls ON products(project_id, ls_product_id, ls_variant_id);

-- Customers indexes
CREATE INDEX IF NOT EXISTS idx_customers_project_id ON customers(project_id);
CREATE INDEX IF NOT EXISTS idx_customers_ls_customer_id ON customers(ls_customer_id);
CREATE INDEX IF NOT EXISTS idx_customers_external_id ON customers(external_id);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_customers_project_external ON customers(project_id, external_id);

-- Transactions indexes
CREATE INDEX IF NOT EXISTS idx_transactions_project_id ON transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_transactions_product_id ON transactions(product_id);
CREATE INDEX IF NOT EXISTS idx_transactions_customer_id ON transactions(customer_id);
CREATE INDEX IF NOT EXISTS idx_transactions_ls_order_id ON transactions(ls_order_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_transactions_project_status ON transactions(project_id, status);
CREATE INDEX IF NOT EXISTS idx_transactions_customer_created ON transactions(customer_id, created_at DESC);

-- Subscriptions indexes
CREATE INDEX IF NOT EXISTS idx_subscriptions_project_id ON subscriptions(project_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer_id ON subscriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_product_id ON subscriptions(product_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_ls_subscription_id ON subscriptions(ls_subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_current_period_end ON subscriptions(current_period_end);
CREATE INDEX IF NOT EXISTS idx_subscriptions_project_status ON subscriptions(project_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer_status ON subscriptions(customer_id, status);

-- Idempotency Keys indexes
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_key ON idempotency_keys(key);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_event_type ON idempotency_keys(event_type);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at ON idempotency_keys(expires_at);

-- Webhook Deliveries indexes
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_project_id ON webhook_deliveries(project_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_idempotency_key ON webhook_deliveries(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event_type ON webhook_deliveries(event_type);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_next_retry_at ON webhook_deliveries(next_retry_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_project_status ON webhook_deliveries(project_id, status);

-- Email Logs indexes
CREATE INDEX IF NOT EXISTS idx_email_logs_project_id ON email_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_customer_id ON email_logs(customer_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_resend_id ON email_logs(resend_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_status ON email_logs(status);
CREATE INDEX IF NOT EXISTS idx_email_logs_template ON email_logs(template);
CREATE INDEX IF NOT EXISTS idx_email_logs_created_at ON email_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_email_logs_to_email ON email_logs(to_email);

-- Audit Logs indexes
CREATE INDEX IF NOT EXISTS idx_audit_logs_project_id ON audit_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_project_created ON audit_logs(project_id, created_at DESC);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Projects Policies
-- ----------------------------------------------------------------------------
-- Service role can do everything
CREATE POLICY "Service role has full access to projects"
ON projects
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- API keys can only access their own project
CREATE POLICY "API keys can view their project"
ON projects
FOR SELECT
TO authenticated
USING (
    id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- API Keys Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to api_keys"
ON api_keys
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their own keys"
ON api_keys
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can update their own last_used_at"
ON api_keys
FOR UPDATE
TO authenticated
USING (
    key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
)
WITH CHECK (
    key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
);

-- ----------------------------------------------------------------------------
-- Products Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to products"
ON products
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's products"
ON products
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Customers Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to customers"
ON customers
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's customers"
ON customers
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert customers for their project"
ON customers
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can update their project's customers"
ON customers
FOR UPDATE
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
)
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Transactions Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to transactions"
ON transactions
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's transactions"
ON transactions
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert transactions for their project"
ON transactions
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Subscriptions Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to subscriptions"
ON subscriptions
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's subscriptions"
ON subscriptions
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert subscriptions for their project"
ON subscriptions
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can update their project's subscriptions"
ON subscriptions
FOR UPDATE
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
)
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Idempotency Keys Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to idempotency_keys"
ON idempotency_keys
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can insert idempotency keys"
ON idempotency_keys
FOR INSERT
TO authenticated
WITH CHECK (true);

CREATE POLICY "API keys can view idempotency keys"
ON idempotency_keys
FOR SELECT
TO authenticated
USING (true);

-- ----------------------------------------------------------------------------
-- Webhook Deliveries Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to webhook_deliveries"
ON webhook_deliveries
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's webhook deliveries"
ON webhook_deliveries
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert webhook deliveries for their project"
ON webhook_deliveries
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can update their project's webhook deliveries"
ON webhook_deliveries
FOR UPDATE
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
)
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Email Logs Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to email_logs"
ON email_logs
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's email logs"
ON email_logs
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert email logs for their project"
ON email_logs
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ----------------------------------------------------------------------------
-- Audit Logs Policies
-- ----------------------------------------------------------------------------
CREATE POLICY "Service role has full access to audit_logs"
ON audit_logs
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

CREATE POLICY "API keys can view their project's audit logs"
ON audit_logs
FOR SELECT
TO authenticated
USING (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

CREATE POLICY "API keys can insert audit logs for their project"
ON audit_logs
FOR INSERT
TO authenticated
WITH CHECK (
    project_id IN (
        SELECT project_id FROM api_keys
        WHERE key_hash = current_setting('request.jwt.claim.api_key_hash', TRUE)
    )
);

-- ============================================================================
-- FUNCTIONS AND TRIGGERS
-- ============================================================================

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at trigger to customers
CREATE TRIGGER update_customers_updated_at
    BEFORE UPDATE ON customers
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Apply updated_at trigger to subscriptions
CREATE TRIGGER update_subscriptions_updated_at
    BEFORE UPDATE ON subscriptions
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Function to clean expired idempotency keys
CREATE OR REPLACE FUNCTION cleanup_expired_idempotency_keys()
RETURNS void AS $$
BEGIN
    DELETE FROM idempotency_keys
    WHERE expires_at < NOW();
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- VIEWS FOR COMMON QUERIES
-- ============================================================================

-- View for active subscriptions with customer and product details
CREATE OR REPLACE VIEW active_subscriptions_vw AS
SELECT
    s.id,
    s.project_id,
    s.ls_subscription_id,
    s.status,
    s.current_period_start,
    s.current_period_end,
    s.cancel_at_period_end,
    c.id as customer_id,
    c.email as customer_email,
    c.name as customer_name,
    c.external_id as customer_external_id,
    p.id as product_id,
    p.name as product_name,
    p.type as product_type,
    p.credits_amount
FROM subscriptions s
JOIN customers c ON s.customer_id = c.id
LEFT JOIN products p ON s.product_id = p.id
WHERE s.status = 'active';

COMMENT ON VIEW active_subscriptions_vw IS 'Active subscriptions with customer and product details';

-- View for recent transactions with customer and product details
CREATE OR REPLACE VIEW recent_transactions_vw AS
SELECT
    t.id,
    t.project_id,
    t.ls_order_id,
    t.status,
    t.amount_cents,
    t.currency,
    t.created_at,
    c.id as customer_id,
    c.email as customer_email,
    c.name as customer_name,
    c.external_id as customer_external_id,
    p.name as product_name,
    p.type as product_type,
    p.credits_amount
FROM transactions t
JOIN customers c ON t.customer_id = c.id
LEFT JOIN products p ON t.product_id = p.id
ORDER BY t.created_at DESC;

COMMENT ON VIEW recent_transactions_vw IS 'Recent transactions with customer and product details';

-- View for webhook delivery stats
CREATE OR REPLACE VIEW webhook_delivery_stats_vw AS
SELECT
    project_id,
    event_type,
    status,
    COUNT(*) as count,
    MAX(created_at) as last_created_at
FROM webhook_deliveries
GROUP BY project_id, event_type, status;

COMMENT ON VIEW webhook_delivery_stats_vw IS 'Webhook delivery statistics by project and event type';

-- ============================================================================
-- GRANTS
-- ============================================================================

-- Grant usage on schemas
GRANT USAGE ON SCHEMA public TO service_role, authenticated;

-- Grant select on all tables
GRANT SELECT ON ALL TABLES IN SCHEMA public TO service_role, authenticated;

-- Grant insert, update, delete on appropriate tables
GRANT INSERT, UPDATE, DELETE ON api_keys TO service_role;
GRANT INSERT, UPDATE, DELETE ON customers TO service_role;
GRANT INSERT, UPDATE, DELETE ON transactions TO service_role;
GRANT INSERT, UPDATE, DELETE ON subscriptions TO service_role;
GRANT INSERT, UPDATE, DELETE ON webhook_deliveries TO service_role;
GRANT INSERT, UPDATE, DELETE ON email_logs TO service_role;
GRANT INSERT, UPDATE, DELETE ON audit_logs TO service_role;
GRANT INSERT, UPDATE, DELETE ON idempotency_keys TO service_role;
GRANT INSERT, UPDATE, DELETE ON products TO service_role;
GRANT INSERT, UPDATE, DELETE ON projects TO service_role;

-- Allow authenticated users to insert webhook deliveries
GRANT INSERT ON webhook_deliveries TO authenticated;
GRANT UPDATE ON webhook_deliveries TO authenticated;

-- ============================================================================
-- END OF MIGRATION
-- ============================================================================
