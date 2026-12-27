-- 009_eurc_and_intents_v4.sql
-- Zerohold v4 Euro Sovereign Clearing (Circle EURC 1:1 Zero-FX) & ERC-7683 Non-Custodial Cross-Chain Intents:
-- 1. Official Circle EURC Whitelist on Base (EIP-2612 Permit) & Solana (1-Leg Atomic SPL)
-- 2. ERC-7683 Cross-Chain Intent Settlements Ledger (Across SpokePool v3 / Relay Depository -> ZeroholdRouter.payOrder)

INSERT INTO supported_tokens (
  chain, symbol, token_address, decimals, supports_eip2612, required_confirmations, enabled
)
VALUES
  ('base', 'EURC', '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42', 6, TRUE, 3, TRUE),
  ('solana', 'EURC', 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', 6, FALSE, 1, TRUE)
ON CONFLICT (chain, symbol) DO UPDATE SET
  token_address = EXCLUDED.token_address,
  decimals = EXCLUDED.decimals,
  supports_eip2612 = EXCLUDED.supports_eip2612,
  required_confirmations = EXCLUDED.required_confirmations,
  enabled = TRUE;

CREATE TABLE IF NOT EXISTS intent_settlements (
  id                     TEXT PRIMARY KEY,
  session_id             TEXT NOT NULL REFERENCES checkout_sessions(id) ON DELETE CASCADE,
  merchant_id            TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  origin_chain           TEXT NOT NULL,
  origin_token           TEXT NOT NULL,
  origin_input_raw       NUMERIC(78, 0) NOT NULL,
  destination_chain      chain_id NOT NULL,
  destination_token      TEXT NOT NULL,
  expected_output_raw    NUMERIC(78, 0) NOT NULL,
  spoke_pool_address     TEXT NOT NULL,
  erc7683_order_hash     TEXT NOT NULL UNIQUE,
  target_router_calldata TEXT NOT NULL,
  solver_provider        TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'QUOTED' CHECK (status IN ('QUOTED', 'FILLED', 'EXPIRED', 'QUARANTINED')),
  origin_tx_hash         TEXT,
  fill_tx_hash           TEXT,
  fill_deadline          TIMESTAMPTZ NOT NULL,
  filled_at              TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intent_settlements_merchant
ON intent_settlements (merchant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intent_settlements_session
ON intent_settlements (session_id);
