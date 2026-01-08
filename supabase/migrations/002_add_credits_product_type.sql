-- ============================================================================
-- Migration: Add 'credits' Product Type Support
-- Version: 1.0.1
-- Description: Add support for credit pack products as specified in PRD
-- ============================================================================

-- Add 'credits' as a valid product type
ALTER TABLE products
DROP CONSTRAINT IF EXISTS products_type_check;

ALTER TABLE products
ADD CONSTRAINT products_type_check
CHECK (type = ANY (ARRAY['one_time'::text, 'subscription'::text, 'credits'::text]));

-- Make credits_amount nullable (currently NOT NULL DEFAULT 0)
ALTER TABLE products
ALTER COLUMN credits_amount DROP NOT NULL;

-- Update default value to NULL for credits_amount
ALTER TABLE products
ALTER COLUMN credits_amount SET DEFAULT NULL;

-- Add/update comments for documentation
COMMENT ON COLUMN products.type IS 'Product type: one_time, subscription, or credits';
COMMENT ON COLUMN products.credits_amount IS 'Number of credits for credit pack purchases (NULL for non-credits products)';

-- Ensure index on type exists for filtering (already exists in initial schema)
CREATE INDEX IF NOT EXISTS idx_products_type ON products(type);

-- ============================================================================
-- END OF MIGRATION
-- ============================================================================
