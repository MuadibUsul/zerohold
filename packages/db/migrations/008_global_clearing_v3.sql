-- 008_global_clearing_v3.sql
-- Zerohold v3 Global Sovereign Clearing & Agentic Commerce Schema:
-- 1. Merchant Enterprise Plan Tiers & Default Presentment Currency
-- 2. Global Multi-Currency Presentment, Locked FX Rates, Tax & Invoice Metadata
-- 3. O(log N) SQL Aggregate Index on checkout_sessions
-- 4. Concurrency-Safe Distributed Webhook Claiming (PROCESSING state + claimed_at)
-- 5. Stripe-Grade API Idempotency Engine (idempotency_records)
-- 6. Reusable Multi-Buyer Global Payment Links (payment_links)
-- 7. Sub-2ms Non-Custodial x402 Pre-Authorized AI Agent Session Passes (x402_agent_sessions)

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'STARTER';
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS default_currency TEXT NOT NULL DEFAULT 'USD';

ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS presentment_currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS presentment_amount_minor BIGINT;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS fx_rate_micro_usd BIGINT NOT NULL DEFAULT 1000000;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS tax_amount_micro_usd BIGINT NOT NULL DEFAULT 0;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS invoice_number TEXT;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS payment_link_id TEXT;

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_merchant_status
ON checkout_sessions (merchant_id, status, created_at DESC);

ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS claimed_by TEXT;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS delivery_latency_ms INTEGER;

ALTER TABLE webhook_events DROP CONSTRAINT IF EXISTS webhook_events_status_check;
ALTER TABLE webhook_events ADD CONSTRAINT webhook_events_status_check
CHECK (status IN ('PENDING', 'PROCESSING', 'DELIVERED', 'RETRYING', 'FAILED'));

CREATE TABLE IF NOT EXISTS idempotency_records (
  merchant_id        TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  idempotency_key    TEXT NOT NULL,
  method             TEXT NOT NULL,
  path               TEXT NOT NULL,
  request_sha256     TEXT NOT NULL,
  response_status    INTEGER NOT NULL,
  response_body_json JSONB NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at         TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (merchant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_records_expiry
ON idempotency_records (expires_at);

CREATE TABLE IF NOT EXISTS payment_links (
  id                       TEXT PRIMARY KEY,
  merchant_id              TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  title                    TEXT NOT NULL,
  description              TEXT,
  presentment_currency     TEXT NOT NULL DEFAULT 'USD',
  presentment_amount_minor BIGINT NOT NULL CHECK (presentment_amount_minor > 0),
  amount_usd_micro         BIGINT NOT NULL CHECK (amount_usd_micro > 0),
  fx_rate_micro_usd        BIGINT NOT NULL,
  success_url              TEXT NOT NULL,
  cancel_url               TEXT NOT NULL,
  active                   BOOLEAN NOT NULL DEFAULT TRUE,
  total_sessions_created   INTEGER NOT NULL DEFAULT 0,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_links_merchant
ON payment_links (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS x402_agent_sessions (
  id                   TEXT PRIMARY KEY,
  merchant_id          TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  token_sha256         TEXT NOT NULL UNIQUE,
  payer_address        TEXT NOT NULL,
  chain                chain_id NOT NULL,
  funding_tx_hash      TEXT NOT NULL UNIQUE,
  initial_micro_usd    BIGINT NOT NULL CHECK (initial_micro_usd > 0),
  remaining_micro_usd  BIGINT NOT NULL CHECK (remaining_micro_usd >= 0),
  calls_count          INTEGER NOT NULL DEFAULT 0,
  status               TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DEPLETED', 'REVOKED', 'EXPIRED')),
  expires_at           TIMESTAMPTZ NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_x402_agent_sessions_merchant
ON x402_agent_sessions (merchant_id, created_at DESC);
