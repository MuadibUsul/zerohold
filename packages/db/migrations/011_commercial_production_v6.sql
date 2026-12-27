-- 011_commercial_production_v6.sql
-- Zerohold v6 Commercial Production Suite:
-- 1. Merchant SaaS subscription expiry & White-Label Checkout branding columns
-- 2. Self-Dogfooded SaaS Platform Plan Upgrades ledger (platform_plan_upgrades)
-- 3. Self-Serve Email OTP + TOTP 2FA API Key Recovery challenges (merchant_recovery_challenges)

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS whitelabel_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS brand_accent_color TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS brand_logo_url TEXT;

CREATE TABLE IF NOT EXISTS platform_plan_upgrades (
  id                 TEXT PRIMARY KEY,
  merchant_id        TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  target_plan        TEXT NOT NULL CHECK (target_plan IN ('GROWTH', 'ENTERPRISE')),
  billing_session_id TEXT REFERENCES checkout_sessions(id) ON DELETE SET NULL,
  amount_usd_micro   BIGINT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVATED')),
  tx_hash            TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_platform_plan_upgrades_merchant ON platform_plan_upgrades (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS merchant_recovery_challenges (
  id          TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  code_sha256 TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_merchant_recovery_merchant ON merchant_recovery_challenges (merchant_id, created_at DESC);
