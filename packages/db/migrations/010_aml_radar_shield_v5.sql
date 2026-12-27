-- 010_aml_radar_shield_v5.sql
-- Zerohold v5 Radar AML & Anti-Black-Fund Architecture:
-- 1. Merchant AML Behavioral Velocity, Anti-Structuring, Self-Dealing & Quarantine Alert Webhook policy columns
-- 2. Zero-Restart Dynamic Address Blacklist (compliance_denylist)
-- 3. Immutable Behavioral & Blacklist Risk Alerts / SAR Audit Ledger (aml_risk_events)

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS aml_max_single_tx_micro_usd BIGINT NOT NULL DEFAULT 50000000000;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS aml_max_payer_24h_micro_usd BIGINT NOT NULL DEFAULT 100000000000;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS aml_max_structuring_tx_1h INTEGER NOT NULL DEFAULT 8;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS aml_block_self_dealing BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS aml_alert_webhooks_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS compliance_denylist (
  id              TEXT PRIMARY KEY,
  merchant_id     TEXT REFERENCES merchants(id) ON DELETE CASCADE,
  chain           TEXT NOT NULL DEFAULT 'ANY',
  address_norm    TEXT NOT NULL,
  address_display TEXT NOT NULL,
  reason          TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'MANUAL_AML_BLOCK',
  source          TEXT NOT NULL DEFAULT 'CONSOLE_ADMIN',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_denylist_scope_addr
ON compliance_denylist (COALESCE(merchant_id, 'GLOBAL'), chain, address_norm)
WHERE active = TRUE;

CREATE INDEX IF NOT EXISTS idx_denylist_lookup ON compliance_denylist (address_norm, active);

CREATE TABLE IF NOT EXISTS aml_risk_events (
  id               TEXT PRIMARY KEY,
  merchant_id      TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  session_id       TEXT REFERENCES checkout_sessions(id) ON DELETE SET NULL,
  chain            TEXT,
  payer_address    TEXT NOT NULL,
  rule_triggered   TEXT NOT NULL,
  severity         TEXT NOT NULL DEFAULT 'HIGH' CHECK (severity IN ('MEDIUM', 'HIGH', 'CRITICAL')),
  action_taken     TEXT NOT NULL CHECK (action_taken IN ('BLOCKED', 'COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED')),
  amount_usd_micro BIGINT NOT NULL DEFAULT 0,
  detail           TEXT NOT NULL,
  resolved         BOOLEAN NOT NULL DEFAULT FALSE,
  resolution_note  TEXT,
  resolved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aml_risk_events_merchant ON aml_risk_events (merchant_id, created_at DESC);
