DO $$ BEGIN
  CREATE TYPE chain_id AS ENUM ('base', 'arbitrum', 'solana', 'polygon', 'bsc');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE payment_rail AS ENUM ('ROUTER_CONTRACT', 'DIRECT_TRANSFER', 'SOLANA_ATOMIC');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE session_status AS ENUM (
    'OPEN',
    'DETECTED',
    'CONFIRMING',
    'PAID',
    'UNDERPAID',
    'EXPIRED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 1. Self-serve merchant workspace accounts
CREATE TABLE IF NOT EXISTS merchants (
  id                        TEXT PRIMARY KEY,
  email                     TEXT NOT NULL UNIQUE,
  name                      TEXT NOT NULL,
  api_key_prefix            TEXT NOT NULL,
  api_key_sha256            TEXT NOT NULL UNIQUE,
  webhook_url               TEXT,
  webhook_secret_encrypted  TEXT NOT NULL,
  fee_bps                   INTEGER NOT NULL DEFAULT 0 CHECK (fee_bps BETWEEN 0 AND 200),
  credit_balance_micro_usd  BIGINT NOT NULL DEFAULT 5000000,
  totp_secret_encrypted     TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Merchant bound public receiving wallets (2FA protected on update)
CREATE TABLE IF NOT EXISTS merchant_wallets (
  id           TEXT PRIMARY KEY,
  merchant_id  TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  chain        chain_id NOT NULL,
  address      TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, chain)
);

-- 3. Official whitelisted stablecoin contracts (single source of truth against fake token attacks)
CREATE TABLE IF NOT EXISTS supported_tokens (
  chain                  chain_id NOT NULL,
  symbol                 TEXT NOT NULL,
  token_address          TEXT NOT NULL,
  decimals               SMALLINT NOT NULL,
  supports_eip2612       BOOLEAN NOT NULL DEFAULT FALSE,
  required_confirmations INTEGER NOT NULL,
  enabled                BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (chain, symbol)
);

-- 4. Non-custodial checkout sessions (zh_cs_live_xxx / zh_cs_test_xxx)
CREATE TABLE IF NOT EXISTS checkout_sessions (
  id                         TEXT PRIMARY KEY,
  session_bytes32            TEXT NOT NULL UNIQUE,
  merchant_id                TEXT NOT NULL REFERENCES merchants(id),
  client_reference_id        TEXT,
  amount_usd_micro           BIGINT NOT NULL CHECK (amount_usd_micro > 0),
  locked_chain               chain_id,
  locked_token               TEXT,
  merchant_recipient_address TEXT,
  rail                       payment_rail,
  base_raw_amount            NUMERIC(78, 0),
  expected_raw_amount        NUMERIC(78, 0),
  fee_raw_amount             NUMERIC(78, 0),
  paid_raw_amount            NUMERIC(78, 0) NOT NULL DEFAULT 0,
  solana_reference_pubkey    TEXT UNIQUE,
  status                     session_status NOT NULL DEFAULT 'OPEN',
  confirmations              INTEGER NOT NULL DEFAULT 0,
  required_confirmations     INTEGER NOT NULL DEFAULT 3,
  success_url                TEXT NOT NULL,
  cancel_url                 TEXT NOT NULL,
  metadata_json              JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at                 TIMESTAMPTZ NOT NULL,
  grace_expires_at           TIMESTAMPTZ NOT NULL,
  paid_at                    TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_direct_transfer_fingerprint
ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
WHERE rail = 'DIRECT_TRANSFER'
  AND status IN ('OPEN', 'DETECTED', 'CONFIRMING');

-- 5. Idempotent on-chain settlement ledger with reorg orphan tracking
CREATE TABLE IF NOT EXISTS onchain_payments (
  id                  TEXT PRIMARY KEY,
  session_id          TEXT NOT NULL REFERENCES checkout_sessions(id),
  chain               chain_id NOT NULL,
  tx_hash             TEXT NOT NULL,
  log_index           INTEGER NOT NULL DEFAULT 0,
  block_number        BIGINT NOT NULL,
  block_hash          TEXT NOT NULL,
  payer_address       TEXT NOT NULL,
  token_address       TEXT NOT NULL,
  raw_amount          NUMERIC(78, 0) NOT NULL,
  fee_settled_onchain BOOLEAN NOT NULL DEFAULT FALSE,
  orphaned            BOOLEAN NOT NULL DEFAULT FALSE,
  detected_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at        TIMESTAMPTZ,
  UNIQUE (chain, tx_hash, log_index)
);

-- 6. Block scanner cursor table (parent hash continuity for reorg detection)
CREATE TABLE IF NOT EXISTS chain_cursors (
  chain                chain_id PRIMARY KEY,
  last_block_number    BIGINT NOT NULL,
  last_block_hash      TEXT NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
