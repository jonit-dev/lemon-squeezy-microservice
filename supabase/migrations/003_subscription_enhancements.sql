-- ============================================================================
-- Migration: Subscription Feature Enhancements
-- Version: 1.0.2
-- Description: Add missing subscription fields per PRD-001
-- ============================================================================

-- Add new subscription columns for enhanced tracking
ALTER TABLE subscriptions
ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;

ALTER TABLE subscriptions
ADD COLUMN IF NOT EXISTS billing_anchor INTEGER;

ALTER TABLE subscriptions
ADD COLUMN IF NOT EXISTS card_brand VARCHAR(50);

ALTER TABLE subscriptions
ADD COLUMN IF NOT EXISTS card_last_four VARCHAR(4);

ALTER TABLE subscriptions
ADD COLUMN IF NOT EXISTS renews_at TIMESTAMPTZ;

-- Update subscription status check constraint to include 'expired'
-- First drop the existing constraint
ALTER TABLE subscriptions
DROP CONSTRAINT IF EXISTS subscriptions_status_check;

-- Add new constraint with 'expired' status
ALTER TABLE subscriptions
ADD CONSTRAINT subscriptions_status_check
CHECK (status IN ('active', 'past_due', 'cancelled', 'unpaid', 'paused', 'trialing', 'expired'));

-- Add comments for new columns
COMMENT ON COLUMN subscriptions.trial_ends_at IS 'When the trial period ends (if applicable)';
COMMENT ON COLUMN subscriptions.billing_anchor IS 'Day of month for billing (1-28)';
COMMENT ON COLUMN subscriptions.card_brand IS 'Card brand used for payment (e.g., visa, mastercard)';
COMMENT ON COLUMN subscriptions.card_last_four IS 'Last 4 digits of payment card';
COMMENT ON COLUMN subscriptions.renews_at IS 'Next renewal date for the subscription';

-- Add indexes for new columns
CREATE INDEX IF NOT EXISTS idx_subscriptions_trial_ends_at ON subscriptions(trial_ends_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_renews_at ON subscriptions(renews_at);

-- ============================================================================
-- END OF MIGRATION
-- ============================================================================
