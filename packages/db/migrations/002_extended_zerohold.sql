-- Extended Zerohold production tables: Publishable Keys, Credit Tank Ledger, Webhook Delivery Engine,
-- Non-Custodial Refund Records, 2FA Wallet Security Audit, Phase 3 Subscriptions & Phase 4 x402 Receipts

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS publishable_key TEXT UNIQUE;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS credit_deducted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS webhook_enqueued BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS cross_chain_origin TEXT;

-- 7. Credit Tank 预充算力池流水表（双轨计费可追溯账本）
CREATE TABLE IF NOT EXISTS credit_ledger_entries (
  id                TEXT PRIMARY KEY,
  merchant_id       TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  session_id        TEXT REFERENCES checkout_sessions(id),
  delta_micro_usd   BIGINT NOT NULL,
  balance_after     BIGINT NOT NULL,
  entry_type        TEXT NOT NULL CHECK (entry_type IN ('STARTER_GRANT', 'RAIL_B_FEE_DEDUCTION', 'TOPUP_ONCHAIN', 'ADJUSTMENT')),
  note              TEXT NOT NULL,
  tx_hash           TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. 对齐 Stripe 规范的 Webhook 事件与指数退避投递队列记录
CREATE TABLE IF NOT EXISTS webhook_events (
  id                TEXT PRIMARY KEY,            -- evt_live_xxx
  merchant_id       TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  session_id        TEXT REFERENCES checkout_sessions(id),
  event_type        TEXT NOT NULL,               -- checkout.session.completed, checkout.session.underpaid, credit.balance.low
  payload_json      JSONB NOT NULL,
  signature_header  TEXT,
  status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'RETRYING', 'FAILED')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  max_attempts      INTEGER NOT NULL DEFAULT 8,
  next_retry_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_http_status  INTEGER,
  last_error        TEXT,
  delivered_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_due
ON webhook_events (status, next_retry_at)
WHERE status IN ('PENDING', 'RETRYING');

-- 9. 非托管退款链上登记表 (/v1/refunds/record)
CREATE TABLE IF NOT EXISTS refund_records (
  id                TEXT PRIMARY KEY,            -- re_live_xxx
  session_id        TEXT NOT NULL REFERENCES checkout_sessions(id),
  merchant_id       TEXT NOT NULL REFERENCES merchants(id),
  chain             chain_id NOT NULL,
  refund_tx_hash    TEXT NOT NULL,
  raw_amount        NUMERIC(78, 0) NOT NULL,
  amount_usd_micro  BIGINT NOT NULL,
  recipient_address TEXT NOT NULL,
  reason            TEXT,
  verified_onchain  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (chain, refund_tx_hash)
);

-- 10. 商户收款地址变更二次验证与 24h 安全通知审计表
CREATE TABLE IF NOT EXISTS wallet_security_logs (
  id                TEXT PRIMARY KEY,
  merchant_id       TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  chain             chain_id NOT NULL,
  previous_address  TEXT,
  new_address       TEXT NOT NULL,
  totp_verified     BOOLEAN NOT NULL DEFAULT FALSE,
  email_notified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_ip          TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Phase 3: 非托管限额周期订阅授权表 (Permit2 / EIP-7702 Bounded Allowance)
CREATE TABLE IF NOT EXISTS subscription_mandates (
  id                       TEXT PRIMARY KEY,     -- sub_live_xxx
  merchant_id              TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  subscriber_address       TEXT NOT NULL,
  customer_email           TEXT,
  plan_name                TEXT NOT NULL,
  chain                    chain_id NOT NULL,
  token_symbol             TEXT NOT NULL,
  amount_usd_micro         BIGINT NOT NULL,
  max_amount_per_period    NUMERIC(78, 0) NOT NULL,
  period_seconds           INTEGER NOT NULL DEFAULT 2592000, -- 30 days
  allowance_signature      TEXT NOT NULL,
  status                   TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAST_DUE', 'CANCELED')),
  current_period_end       TIMESTAMPTZ NOT NULL,
  last_charged_tx_hash     TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Phase 4: AI Agent HTTP 402 (x402) 微支付防重放凭证表
CREATE TABLE IF NOT EXISTS x402_payment_receipts (
  id                TEXT PRIMARY KEY,            -- x402_xxx
  merchant_id       TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  resource_path     TEXT NOT NULL,
  chain             chain_id NOT NULL,
  payer_address     TEXT NOT NULL,
  price_usd_micro   BIGINT NOT NULL,
  nonce             TEXT NOT NULL UNIQUE,
  payment_signature TEXT NOT NULL,
  settled_tx_hash   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
