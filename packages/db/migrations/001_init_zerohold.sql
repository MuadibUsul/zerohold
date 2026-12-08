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
    'OPEN',        -- 待支付
    'DETECTED',    -- 已在链上发现交易，确认数不足
    'CONFIRMING',  -- 区块确认递增中
    'PAID',        -- 达到最终性确认，已核销
    'UNDERPAID',   -- 少付（等待补差或人工介入）
    'EXPIRED'      -- 超时关闭
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 1. 商户表（免繁琐 KYB，注册即用）
CREATE TABLE IF NOT EXISTS merchants (
  id                        TEXT PRIMARY KEY,
  email                     TEXT NOT NULL UNIQUE,
  name                      TEXT NOT NULL,
  api_key_prefix            TEXT NOT NULL,
  api_key_sha256            TEXT NOT NULL UNIQUE,
  webhook_url               TEXT,
  webhook_secret_encrypted  TEXT NOT NULL,
  fee_bps                   INTEGER NOT NULL DEFAULT 40 CHECK (fee_bps BETWEEN 0 AND 200), -- 默认 0.40%
  credit_balance_micro_usd  BIGINT NOT NULL DEFAULT 5000000, -- 赠送 $5 初始通道 B 路由额度（单位 1e-6 USD）
  totp_secret_encrypted     TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 商户收款公钥地址表（修改必须二次验证）
CREATE TABLE IF NOT EXISTS merchant_wallets (
  id           TEXT PRIMARY KEY,
  merchant_id  TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  chain        chain_id NOT NULL,
  address      TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, chain)
);

-- 3. 官方白名单稳定币配置表（防假币攻击的唯一真相源）
CREATE TABLE IF NOT EXISTS supported_tokens (
  chain                  chain_id NOT NULL,
  symbol                 TEXT NOT NULL,
  token_address          TEXT NOT NULL, -- 小写规范化 EVM 地址或 Solana Mint
  decimals               SMALLINT NOT NULL,
  supports_eip2612       BOOLEAN NOT NULL DEFAULT FALSE,
  required_confirmations INTEGER NOT NULL,
  enabled                BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (chain, symbol)
);

-- 4. 收银台会话表（对标 Stripe Checkout Session）
CREATE TABLE IF NOT EXISTS checkout_sessions (
  id                         TEXT PRIMARY KEY,            -- 例: cs_live_9f8a7b...
  session_bytes32            TEXT NOT NULL UNIQUE,        -- keccak256(id)，供 EVM 合约事件精确匹配
  merchant_id                TEXT NOT NULL REFERENCES merchants(id),
  client_reference_id        TEXT,                        -- 商户侧业务订单号
  amount_usd_micro           BIGINT NOT NULL CHECK (amount_usd_micro > 0), -- 149.00 USD = 149_000_000
  locked_chain               chain_id,
  locked_token               TEXT,
  merchant_recipient_address TEXT,
  rail                       payment_rail,
  base_raw_amount            NUMERIC(78, 0),              -- 标准金额
  expected_raw_amount        NUMERIC(78, 0),              -- 通道 B 含微尾数指纹后的精确应付金额
  fee_raw_amount             NUMERIC(78, 0),              -- 平台路由费
  paid_raw_amount            NUMERIC(78, 0) NOT NULL DEFAULT 0,
  solana_reference_pubkey    TEXT UNIQUE,
  status                     session_status NOT NULL DEFAULT 'OPEN',
  confirmations              INTEGER NOT NULL DEFAULT 0,
  required_confirmations     INTEGER NOT NULL DEFAULT 3,
  success_url                TEXT NOT NULL,
  cancel_url                 TEXT NOT NULL,
  metadata_json              JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at                 TIMESTAMPTZ NOT NULL,
  grace_expires_at           TIMESTAMPTZ NOT NULL,        -- 过期后保留 30 分钟尾数冷却锁，防交易所提币延迟串单
  paid_at                    TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 核心并发安全锁：同一商户地址、同一条链、同一种币，在活跃及冷却窗口内绝不允许出现相同的直转应付金额！
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_direct_transfer_fingerprint
ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
WHERE rail = 'DIRECT_TRANSFER'
  AND status IN ('OPEN', 'DETECTED', 'CONFIRMING');

-- 5. 链上交易幂等账本（防重复上账 & 支持 Reorg 回滚核查）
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
  orphaned            BOOLEAN NOT NULL DEFAULT FALSE, -- 若发生区块重组被回滚则标记为 TRUE
  detected_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at        TIMESTAMPTZ,
  UNIQUE (chain, tx_hash, log_index)
);

-- 6. 链扫描游标表（记录父块哈希用于 Reorg 侦测）
CREATE TABLE IF NOT EXISTS chain_cursors (
  chain                chain_id PRIMARY KEY,
  last_block_number    BIGINT NOT NULL,
  last_block_hash      TEXT NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
