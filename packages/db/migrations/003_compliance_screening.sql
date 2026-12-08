-- 003_compliance_screening.sql
-- Adds COMPLIANCE_HOLD session status for flagged / unverified passive-rail payments
-- and an immutable compliance_screenings audit log table across all screening touchpoints.

ALTER TYPE session_status ADD VALUE IF NOT EXISTS 'COMPLIANCE_HOLD';

ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS compliance_hold_reason TEXT;

CREATE TABLE IF NOT EXISTS compliance_screenings (
  id                TEXT PRIMARY KEY,            -- scr_live_xxx
  merchant_id       TEXT REFERENCES merchants(id) ON DELETE SET NULL,
  session_id        TEXT REFERENCES checkout_sessions(id) ON DELETE SET NULL,
  chain             chain_id,
  context           TEXT NOT NULL CHECK (context IN (
    'MERCHANT_ONBOARDING',
    'MERCHANT_WALLET_BIND',
    'QUOTE_ROUTER',
    'SUBSCRIPTION_MANDATE',
    'X402_RECEIPT',
    'INDEXER_SETTLEMENT',
    'MANUAL_CHECK'
  )),
  subject_address   TEXT NOT NULL,
  decision          TEXT NOT NULL CHECK (decision IN (
    'ALLOW',
    'BLOCK_SANCTIONED',
    'BLOCK_ORACLE_UNAVAILABLE',
    'BLOCK_INVALID_ADDRESS',
    'HOLD_SANCTIONED',
    'HOLD_ORACLE_UNAVAILABLE'
  )),
  sanctioned        BOOLEAN NOT NULL DEFAULT FALSE,
  oracle_available  BOOLEAN NOT NULL DEFAULT TRUE,
  source            TEXT NOT NULL,
  oracle_address    TEXT,
  error_detail      TEXT,
  latency_ms        INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_compliance_screenings_merchant
ON compliance_screenings (merchant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_compliance_screenings_session
ON compliance_screenings (session_id);
