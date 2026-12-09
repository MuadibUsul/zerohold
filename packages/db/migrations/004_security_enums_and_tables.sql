-- 004_security_enums_and_tables.sql
-- Adds GRACE status for delayed CEX withdrawals, TOTP pending/anti-replay/lockout columns,
-- HttpOnly dashboard session table, and Credit Tank on-chain tx_hash anti-replay index.

ALTER TYPE session_status ADD VALUE IF NOT EXISTS 'GRACE';

-- CRIT-02 & MED-03: Separate pending TOTP enrollment secret, RFC 6238 anti-replay step counter, and brute-force lockout
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS totp_pending_secret_encrypted TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS totp_last_used_step BIGINT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS totp_failed_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS totp_locked_until TIMESTAMPTZ;

-- MED-04: HttpOnly server-side merchant console sessions (replaces storing sk_live_ in browser localStorage)
CREATE TABLE IF NOT EXISTS merchant_sessions (
  id                TEXT PRIMARY KEY,            -- msess_xxx
  merchant_id       TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  token_sha256      TEXT NOT NULL UNIQUE,
  expires_at        TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_merchant_sessions_expiry
ON merchant_sessions (expires_at);

-- CRIT-04: Prevent double-crediting the same on-chain top-up transaction hash
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_credit_topup_tx_hash
ON credit_ledger_entries (lower(tx_hash))
WHERE tx_hash IS NOT NULL AND entry_type = 'TOPUP_ONCHAIN';
