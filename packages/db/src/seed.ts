import crypto from "node:crypto";
import type { DbPoolLike } from "./index.js";

export interface SupportedTokenSeed {
  chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  symbol: string;
  tokenAddress: string;
  decimals: number;
  supportsEip2612: boolean;
  requiredConfirmations: number;
}

/**
 * Official whitelisted stablecoin addresses (single source of truth against fake token 0-dollar attacks).
 * EVM addresses are normalized to lowercase; Solana Mint addresses preserve exact Base58 casing.
 */
export const OFFICIAL_SUPPORTED_TOKENS: SupportedTokenSeed[] = [
  {
    chain: "base",
    symbol: "USDC",
    tokenAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    decimals: 6,
    supportsEip2612: true,
    requiredConfirmations: 3,
  },
  {
    chain: "base",
    symbol: "EURC",
    tokenAddress: "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42",
    decimals: 6,
    supportsEip2612: true,
    requiredConfirmations: 3,
  },
  {
    chain: "arbitrum",
    symbol: "USDC",
    tokenAddress: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
    decimals: 6,
    supportsEip2612: true,
    requiredConfirmations: 5,
  },
  {
    chain: "arbitrum",
    symbol: "USDT0",
    tokenAddress: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
    decimals: 6,
    supportsEip2612: true,
    requiredConfirmations: 5,
  },
  {
    chain: "solana",
    symbol: "USDC",
    tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    supportsEip2612: false,
    requiredConfirmations: 1,
  },
  {
    chain: "solana",
    symbol: "USDT",
    tokenAddress: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
    supportsEip2612: false,
    requiredConfirmations: 1,
  },
  {
    chain: "solana",
    symbol: "EURC",
    tokenAddress: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
    decimals: 6,
    supportsEip2612: false,
    requiredConfirmations: 1,
  },
  {
    chain: "polygon",
    symbol: "USDC",
    tokenAddress: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
    decimals: 6,
    supportsEip2612: true,
    requiredConfirmations: 32,
  },
  {
    chain: "polygon",
    symbol: "USDT",
    tokenAddress: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f",
    decimals: 6,
    supportsEip2612: false,
    requiredConfirmations: 32,
  },
  {
    chain: "bsc",
    symbol: "USDT",
    tokenAddress: "0x55d398326f99059ff775485246999027b3197955",
    decimals: 18,
    supportsEip2612: false,
    requiredConfirmations: 15,
  },
  {
    chain: "bsc",
    symbol: "USDC",
    tokenAddress: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
    decimals: 18,
    supportsEip2612: false,
    requiredConfirmations: 15,
  },
];

export const DEMO_MERCHANT_SECRET_KEY = "zh_mk_test_zerohold_sandbox_demo_key_2026";
export const DEMO_MERCHANT_PUBLISHABLE_KEY = "zh_pk_test_zerohold_sandbox_demo_2026";
export const DEMO_MERCHANT_ID = "merch_sandbox_01";
export const DEMO_WEBHOOK_SECRET = "zh_whsec_zerohold_demo_hmac_secret_2026";

export async function seedSupportedTokens(db: DbPoolLike): Promise<void> {
  for (const t of OFFICIAL_SUPPORTED_TOKENS) {
    await db.query(
      `INSERT INTO supported_tokens (
         chain, symbol, token_address, decimals, supports_eip2612, required_confirmations, enabled
       )
       VALUES ($1::chain_id, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (chain, symbol) DO UPDATE SET
         token_address = EXCLUDED.token_address,
         decimals = EXCLUDED.decimals,
         supports_eip2612 = EXCLUDED.supports_eip2612,
         required_confirmations = EXCLUDED.required_confirmations,
         enabled = TRUE`,
      [
        t.chain,
        t.symbol,
        t.chain === "solana" ? t.tokenAddress : t.tokenAddress.toLowerCase(),
        t.decimals,
        t.supportsEip2612,
        t.requiredConfirmations,
      ],
    );
  }
}

export async function seedDemoMerchant(db: DbPoolLike): Promise<void> {
  const apiKeySha256 = crypto
    .createHash("sha256")
    .update(DEMO_MERCHANT_SECRET_KEY, "utf8")
    .digest("hex");
  const loopbackIpHash = crypto
    .createHash("sha256")
    .update("127.0.0.1", "utf8")
    .digest("hex");

  await db.query(
    `INSERT INTO merchants (
       id, email, name, publishable_key, api_key_prefix, api_key_sha256,
       webhook_url, webhook_secret_encrypted, fee_bps, fee_routing_mode,
       credit_balance_micro_usd, tos_accepted_at, tos_version, tos_ip_hash
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 'SAAS_DIRECT', 5000000, NOW(), '2026-04-v2', $9)
     ON CONFLICT (id) DO NOTHING`,
    [
      DEMO_MERCHANT_ID,
      "billing@acme.example",
      "Acme Cloud",
      DEMO_MERCHANT_PUBLISHABLE_KEY,
      DEMO_MERCHANT_SECRET_KEY.slice(0, 18),
      apiKeySha256,
      "http://localhost:4000/v1/demo/webhook-sink",
      DEMO_WEBHOOK_SECRET,
      loopbackIpHash,
    ],
  );

  await db.query(
    `INSERT INTO credit_ledger_entries (
       id, merchant_id, delta_micro_usd, balance_after, entry_type, note
     )
     VALUES ('crd_starter_sandbox', $1, 5000000, 5000000, 'STARTER_GRANT', 'Starter $5.00 SaaS Session & Metering Credit')
     ON CONFLICT (id) DO NOTHING`,
    [DEMO_MERCHANT_ID],
  );

  const demoWallets: Array<{ id: string; chain: string; address: string }> = [
    {
      id: "mw_demo_base",
      chain: "base",
      address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    },
    {
      id: "mw_demo_arbitrum",
      chain: "arbitrum",
      address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    },
    {
      id: "mw_demo_solana",
      chain: "solana",
      address: "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
    },
    {
      id: "mw_demo_polygon",
      chain: "polygon",
      address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    },
    {
      id: "mw_demo_bsc",
      chain: "bsc",
      address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    },
  ];

  for (const w of demoWallets) {
    await db.query(
      `INSERT INTO merchant_wallets (id, merchant_id, chain, address)
       VALUES ($1, $2, $3::chain_id, $4)
       ON CONFLICT (merchant_id, chain) DO NOTHING`,
      [w.id, DEMO_MERCHANT_ID, w.chain, w.address],
    );
  }
}
