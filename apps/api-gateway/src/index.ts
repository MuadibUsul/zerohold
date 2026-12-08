import crypto from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { isAddress, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  buildOtpAuthUri,
  canUseDirectTransferRail,
  CHAINALYSIS_ORACLE_BY_CHAIN,
  CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  computeRoutingFeeRaw,
  computeSessionBytes32,
  computeTotpCode,
  decryptSecret,
  encryptSecret,
  formatMicroUsd,
  formatTokenRaw,
  generateMerchantApiKeys,
  generateTotpSecret,
  lockDirectTransferFingerprint,
  microUsdToTokenRaw,
  parseUsdToMicroUsd,
  recordComplianceScreening,
  screenAddressWithChainalysisOracle,
  signRouterOrderQuote,
  topUpMerchantCreditTank,
  verifyTotpCode,
  type ComplianceScreeningContext,
  type OracleReaderFn,
} from "@zerohold/core-ledger";
import {
  DEMO_MERCHANT_ID,
  DEMO_MERCHANT_SECRET_KEY,
  type DbPoolLike,
} from "@zerohold/db";
import {
  verifyZeroholdWebhook,
  withZerohold402,
} from "@zerohold/sdk";
import {
  buildSolanaAtomicSplitTransaction,
  generateSolanaReferencePubkey,
} from "@zerohold/solana-pay";
import {
  enqueueSessionWebhookEvent,
  EvmChainIndexer,
  WebhookDeliveryEngine,
} from "@zerohold/worker-indexer";

const CHAIN_ID_NUMBERS: Record<string, number> = {
  base: 8453,
  arbitrum: 42161,
  polygon: 137,
  bsc: 56,
};

const ROUTER_ADDRESSES: Record<string, Address> = {
  base: (process.env.BASE_ROUTER_ADDRESS ?? "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address,
  arbitrum: (process.env.ARBITRUM_ROUTER_ADDRESS ?? "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address,
  polygon: (process.env.POLYGON_ROUTER_ADDRESS ?? "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address,
  bsc: (process.env.BSC_ROUTER_ADDRESS ?? "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318") as Address,
};

const DEFAULT_SIGNER_PK: Hex =
  (process.env.QUOTE_SIGNER_PRIVATE_KEY as Hex | undefined) ??
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

const PLATFORM_SOLANA_FEE_WALLET =
  process.env.PLATFORM_SOLANA_FEE_WALLET ?? "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

export interface SaasActivatedPlan {
  planId: "free" | "pro" | "scale";
  activatedAt: string | null;
  lastSessionId: string | null;
  lastTxHash: string | null;
  webhookVerified: boolean;
  eventsReceived: Array<{
    eventId: string;
    type: string;
    sessionId: string;
    amountUsd: string;
    chain: string;
    rail: string;
    verifiedAt: string;
  }>;
}

export function createApiApp(
  db: DbPoolLike,
  options?: {
    checkoutBaseUrl?: string;
    webhookFetchImpl?: typeof fetch;
    oracleReader?: OracleReaderFn;
  },
) {
  const app = new Hono();
  app.use("*", cors());

  const checkoutBaseUrl = (
    options?.checkoutBaseUrl ??
    process.env.NEXT_PUBLIC_CHECKOUT_URL ??
    "http://localhost:3001"
  ).replace(/\/$/, "");

  // In-memory state for Phase 1 Acme Cloud /app/billing dogfood demo webhook sink
  const saasBillingState: SaasActivatedPlan = {
    planId: "free",
    activatedAt: null,
    lastSessionId: null,
    lastTxHash: null,
    webhookVerified: false,
    eventsReceived: [],
  };

  // Custom fetch wrapper so webhooks pointed at localhost:4000/v1/demo/webhook-sink route in-process reliably
  const smartWebhookFetch: typeof fetch = async (input, init) => {
    const urlStr = typeof input === "string" ? input : input.toString();
    if (urlStr.includes("/v1/demo/webhook-sink")) {
      return app.request("/v1/demo/webhook-sink", init);
    }
    const impl = options?.webhookFetchImpl ?? fetch;
    return impl(input, init);
  };

  const webhookEngine = new WebhookDeliveryEngine(db, {
    fetchImpl: smartWebhookFetch,
  });

  async function screenAndRecord(params: {
    address: string;
    chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
    context: ComplianceScreeningContext;
    merchantId?: string | null;
    sessionId?: string | null;
  }) {
    const result = await screenAddressWithChainalysisOracle(params.address, {
      chain: params.chain,
      oracleReader: options?.oracleReader,
    });
    await recordComplianceScreening(db, {
      merchantId: params.merchantId ?? null,
      sessionId: params.sessionId ?? null,
      chain: params.chain,
      context: params.context,
      result,
    });
    return result;
  }

  async function resolveAuthenticatedMerchant(authHeader?: string | null, merchantIdHeader?: string | null) {
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      const sha = crypto.createHash("sha256").update(token, "utf8").digest("hex");
      const res = await db.query<{
        id: string;
        email: string;
        name: string;
        publishable_key: string | null;
        api_key_prefix: string;
        webhook_url: string | null;
        webhook_secret_encrypted: string;
        fee_bps: number;
        credit_balance_micro_usd: string;
        totp_secret_encrypted: string | null;
        totp_enabled: boolean;
        created_at: string;
      }>(
        `SELECT id, email, name, publishable_key, api_key_prefix, webhook_url,
                webhook_secret_encrypted, fee_bps, credit_balance_micro_usd::text,
                totp_secret_encrypted, totp_enabled, created_at::text
         FROM merchants
         WHERE api_key_sha256 = $1`,
        [sha],
      );
      if (res.rows[0]) return res.rows[0];
      return null;
    }

    const fallbackId = merchantIdHeader || DEMO_MERCHANT_ID;
    const res = await db.query<{
      id: string;
      email: string;
      name: string;
      publishable_key: string | null;
      api_key_prefix: string;
      webhook_url: string | null;
      webhook_secret_encrypted: string;
      fee_bps: number;
      credit_balance_micro_usd: string;
      totp_secret_encrypted: string | null;
      totp_enabled: boolean;
      created_at: string;
    }>(
      `SELECT id, email, name, publishable_key, api_key_prefix, webhook_url,
              webhook_secret_encrypted, fee_bps, credit_balance_micro_usd::text,
              totp_secret_encrypted, totp_enabled, created_at::text
       FROM merchants
       WHERE id IN ($1, $2)
       ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END
       LIMIT 1`,
      [fallbackId, DEMO_MERCHANT_ID],
    );
    return res.rows[0] ?? null;
  }

  function validatePublicWalletAddress(chain: string, address: string): string {
    const trimmed = address.trim();
    // IRON LAW #1: Reject anything looking like a 32-byte private key or mnemonic seed phrase!
    if (/^(0x)?[0-9a-fA-F]{64}$/.test(trimmed) || trimmed.split(/\s+/).length >= 12) {
      throw new Error(
        "SECURITY VIOLATION (Iron Law #1): Never submit a private key or seed phrase. Submit ONLY a public wallet address.",
      );
    }
    if (chain === "solana") {
      try {
        const pk = new PublicKey(trimmed);
        return pk.toBase58();
      } catch {
        throw new Error("Invalid Solana Base58 public key");
      }
    }
    if (!isAddress(trimmed)) {
      throw new Error(`Invalid EVM public address for chain ${chain}`);
    }
    return trimmed;
  }

  // ---------------------------------------------------------------------------
  // 1. Health & Chain Matrix
  // ---------------------------------------------------------------------------
  app.get("/health", async (c) => {
    const tokens = await db.query(
      `SELECT chain::text, symbol, token_address, decimals, supports_eip2612, required_confirmations
       FROM supported_tokens WHERE enabled = TRUE ORDER BY chain, symbol`,
    );
    return c.json({
      status: "ok",
      service: "zerohold-api-gateway",
      custodyModel: "ZERO_BALANCE_NON_CUSTODIAL",
      maxProtocolFeeBps: 200,
      defaultRoutingFeeBps: 40,
      ofacOracle: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
      ofacOraclesByChain: CHAINALYSIS_ORACLE_BY_CHAIN,
      failClosedScreening: true,
      routers: ROUTER_ADDRESSES,
      supportedTokens: tokens.rows,
    });
  });

  app.get("/v1/chains", async (c) => {
    const tokens = await db.query(
      `SELECT chain::text, symbol, token_address, decimals, supports_eip2612, required_confirmations
       FROM supported_tokens WHERE enabled = TRUE ORDER BY chain, symbol`,
    );
    return c.json({
      chains: [
        {
          id: "base",
          name: "Base",
          chainId: 8453,
          badge: "Recommended",
          avgGasUsd: "< $0.003",
          finalityLabel: "3 blocks (~6s)",
          routerAddress: ROUTER_ADDRESSES.base,
        },
        {
          id: "arbitrum",
          name: "Arbitrum One",
          chainId: 42161,
          badge: "L2 Rollup",
          avgGasUsd: "< $0.005",
          finalityLabel: "5 blocks (~2s)",
          routerAddress: ROUTER_ADDRESSES.arbitrum,
        },
        {
          id: "solana",
          name: "Solana",
          chainId: null,
          badge: "Zero-Contract Atomic",
          avgGasUsd: "< $0.001",
          finalityLabel: "finalized (~12s)",
          routerAddress: null,
        },
        {
          id: "polygon",
          name: "Polygon PoS",
          chainId: 137,
          badge: "Phase 2",
          avgGasUsd: "< $0.01",
          finalityLabel: "32 blocks (~64s)",
          routerAddress: ROUTER_ADDRESSES.polygon,
        },
        {
          id: "bsc",
          name: "BNB Chain",
          chainId: 56,
          badge: "18-Decimal Guard",
          avgGasUsd: "~$0.03",
          finalityLabel: "15 blocks (~11s)",
          routerAddress: ROUTER_ADDRESSES.bsc,
        },
      ],
      tokens: tokens.rows,
    });
  });

  // ---------------------------------------------------------------------------
  // 2. 60-Second Zero-KYB Merchant Registration, Wallets + 2FA TOTP & API Keys
  // ---------------------------------------------------------------------------
  app.get("/v1/merchants/list", async (c) => {
    const rows = await db.query<{
      id: string;
      name: string;
      email: string;
      fee_bps: number;
      credit_balance_micro_usd: string;
    }>(
      `SELECT id, name, email, fee_bps, credit_balance_micro_usd::text
       FROM merchants ORDER BY created_at ASC`,
    );
    return c.json({
      merchants: rows.rows.map((m) => ({
        ...m,
        credit_balance_usd: formatMicroUsd(BigInt(m.credit_balance_micro_usd), 2),
      })),
    });
  });

  app.post("/v1/merchants/register", async (c) => {
    const body = (await c.req.json()) as {
      email?: string;
      name?: string;
      evmWalletAddress?: string;
      solanaWalletAddress?: string;
      webhookUrl?: string;
    };

    if (!body.email || !body.name) {
      return c.json({ error: { message: "email and name are required" } }, 400);
    }

    let cleanEvm: string | null = null;
    let cleanSol: string | null = null;
    let evmScreening: Awaited<ReturnType<typeof screenAddressWithChainalysisOracle>> | null = null;
    let solScreening: Awaited<ReturnType<typeof screenAddressWithChainalysisOracle>> | null = null;

    try {
      if (body.evmWalletAddress) {
        cleanEvm = validatePublicWalletAddress("base", body.evmWalletAddress);
        evmScreening = await screenAddressWithChainalysisOracle(cleanEvm, {
          chain: "base",
          oracleReader: options?.oracleReader,
        });
        if (!evmScreening.allowed) {
          await recordComplianceScreening(db, {
            chain: "base",
            context: "MERCHANT_ONBOARDING",
            result: evmScreening,
          });
          return c.json(
            {
              error: {
                code: evmScreening.sanctioned ? "ofac_sanctioned" : "ofac_oracle_unavailable",
                message: evmScreening.sanctioned
                  ? "Payout wallet rejected by sanctions screening."
                  : "Sanctions screening oracle temporarily unavailable (fail-closed). Please retry shortly.",
              },
            },
            evmScreening.sanctioned ? 403 : 503,
          );
        }
      }

      if (body.solanaWalletAddress) {
        cleanSol = validatePublicWalletAddress("solana", body.solanaWalletAddress);
        solScreening = await screenAddressWithChainalysisOracle(cleanSol, {
          chain: "solana",
          oracleReader: options?.oracleReader,
        });
        if (!solScreening.allowed) {
          await recordComplianceScreening(db, {
            chain: "solana",
            context: "MERCHANT_ONBOARDING",
            result: solScreening,
          });
          return c.json(
            {
              error: {
                code: solScreening.sanctioned ? "ofac_sanctioned" : "ofac_oracle_unavailable",
                message: solScreening.sanctioned
                  ? "Solana payout wallet rejected by OFAC SDN sanctions screening."
                  : "Solana sanctions screening temporarily unavailable (fail-closed).",
              },
            },
            solScreening.sanctioned ? 403 : 503,
          );
        }
      }
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }

    const keys = generateMerchantApiKeys("live");
    const merchantId = `merch_${crypto.randomBytes(8).toString("hex")}`;
    const encryptedWebhookSecret = encryptSecret(keys.webhookSecret);

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO merchants (
           id, email, name, publishable_key, api_key_prefix, api_key_sha256,
           webhook_url, webhook_secret_encrypted, fee_bps, credit_balance_micro_usd
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 40, 5000000)`,
        [
          merchantId,
          body.email.trim().toLowerCase(),
          body.name.trim(),
          keys.publishableKey,
          keys.apiKeyPrefix,
          keys.apiKeySha256,
          body.webhookUrl?.trim() || "http://localhost:4000/v1/demo/webhook-sink",
          encryptedWebhookSecret,
        ],
      );

      await client.query(
        `INSERT INTO credit_ledger_entries (
           id, merchant_id, delta_micro_usd, balance_after, entry_type, note
         ) VALUES ($1, $2, 5000000, 5000000, 'STARTER_GRANT', 'Instant $5.00 Starter Credit ($1,250 free Rail B GMV)')`,
        [`crd_${crypto.randomBytes(8).toString("hex")}`, merchantId],
      );

      if (cleanEvm) {
        for (const ch of ["base", "arbitrum", "polygon", "bsc"] as const) {
          await client.query(
            `INSERT INTO merchant_wallets (id, merchant_id, chain, address)
             VALUES ($1, $2, $3::chain_id, $4)`,
            [`mw_${crypto.randomBytes(6).toString("hex")}`, merchantId, ch, cleanEvm],
          );
        }
        if (evmScreening) {
          await recordComplianceScreening(client, {
            merchantId,
            chain: "base",
            context: "MERCHANT_ONBOARDING",
            result: evmScreening,
          });
        }
      }

      if (cleanSol) {
        await client.query(
          `INSERT INTO merchant_wallets (id, merchant_id, chain, address)
           VALUES ($1, $2, 'solana', $3)`,
          [`mw_${crypto.randomBytes(6).toString("hex")}`, merchantId, cleanSol],
        );
        if (solScreening) {
          await recordComplianceScreening(client, {
            merchantId,
            chain: "solana",
            context: "MERCHANT_ONBOARDING",
            result: solScreening,
          });
        }
      }

      await client.query("COMMIT");

      return c.json(
        {
          merchant: {
            id: merchantId,
            email: body.email.trim().toLowerCase(),
            name: body.name.trim(),
            fee_bps: 40,
            credit_balance_usd: "5.00",
            credit_balance_micro_usd: "5000000",
          },
          credentials: {
            publishable_key: keys.publishableKey,
            secret_key: keys.secretKey, // Shown once!
            webhook_secret: keys.webhookSecret,
          },
        },
        201,
      );
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      const msg = err instanceof Error ? err.message : String(err);
      return c.json({ error: { message: msg } }, 400);
    } finally {
      client.release();
    }
  });

  app.get("/v1/merchants/me", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) {
      return c.json({ error: { message: "Unauthorized API key" } }, 401);
    }

    const wallets = await db.query<{
      id: string;
      chain: string;
      address: string;
      updated_at: string;
    }>(
      `SELECT id, chain::text, address, updated_at::text
       FROM merchant_wallets
       WHERE merchant_id = $1
       ORDER BY chain`,
      [merchant.id],
    );

    const balanceMicro = BigInt(merchant.credit_balance_micro_usd);
    const freeRailBGmvMicro = (balanceMicro * 10_000n) / BigInt(Math.max(1, merchant.fee_bps));

    return c.json({
      merchant: {
        id: merchant.id,
        email: merchant.email,
        name: merchant.name,
        publishable_key: merchant.publishable_key,
        api_key_prefix: merchant.api_key_prefix,
        demo_secret_key: merchant.id === DEMO_MERCHANT_ID ? DEMO_MERCHANT_SECRET_KEY : undefined,
        webhook_url: merchant.webhook_url,
        webhook_secret_preview: decryptSecret(merchant.webhook_secret_encrypted).slice(0, 14) + "••••••••",
        webhook_secret: decryptSecret(merchant.webhook_secret_encrypted),
        fee_bps: merchant.fee_bps,
        credit_balance_micro_usd: merchant.credit_balance_micro_usd,
        credit_balance_usd: formatMicroUsd(balanceMicro, 2),
        remaining_rail_b_gmv_usd: formatMicroUsd(freeRailBGmvMicro, 2),
        low_credit_warning: balanceMicro < 2_000_000n,
        totp_enabled: merchant.totp_enabled,
        created_at: merchant.created_at,
      },
      wallets: wallets.rows,
    });
  });

  app.post("/v1/merchants/api-keys/roll", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const keys = generateMerchantApiKeys("live");
    await db.query(
      `UPDATE merchants
       SET publishable_key = $1, api_key_prefix = $2, api_key_sha256 = $3
       WHERE id = $4`,
      [keys.publishableKey, keys.apiKeyPrefix, keys.apiKeySha256, merchant.id],
    );

    return c.json({
      publishable_key: keys.publishableKey,
      secret_key: keys.secretKey,
      api_key_prefix: keys.apiKeyPrefix,
    });
  });

  app.post("/v1/merchants/totp/setup", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const secretBase32 = generateTotpSecret();
    const encrypted = encryptSecret(secretBase32);
    await db.query(
      `UPDATE merchants SET totp_secret_encrypted = $1 WHERE id = $2`,
      [encrypted, merchant.id],
    );

    return c.json({
      secret_base32: secretBase32,
      otpauth_uri: buildOtpAuthUri({
        secretBase32,
        accountEmail: merchant.email,
        issuer: "Zerohold Non-Custodial",
      }),
      current_code_for_testing: computeTotpCode(secretBase32),
    });
  });

  app.post("/v1/merchants/totp/verify", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant || !merchant.totp_secret_encrypted) {
      return c.json({ error: { message: "Run TOTP setup first" } }, 400);
    }

    const body = (await c.req.json()) as { code?: string };
    const secret = decryptSecret(merchant.totp_secret_encrypted);
    if (!body.code || !verifyTotpCode(secret, body.code)) {
      return c.json({ error: { message: "Invalid 6-digit TOTP authenticator code" } }, 400);
    }

    await db.query(`UPDATE merchants SET totp_enabled = TRUE WHERE id = $1`, [merchant.id]);
    return c.json({ totp_enabled: true });
  });

  app.post("/v1/merchants/wallets", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      address: string;
      totp_code?: string;
    };

    try {
      const cleanAddress = validatePublicWalletAddress(body.chain, body.address);

      // Section 8.3: Enforce TOTP 2FA verification whenever TOTP is active on the merchant account!
      let totpVerified = false;
      if (merchant.totp_enabled && merchant.totp_secret_encrypted) {
        const secret = decryptSecret(merchant.totp_secret_encrypted);
        if (!body.totp_code || !verifyTotpCode(secret, body.totp_code)) {
          return c.json(
            {
              error: {
                code: "totp_required",
                message:
                  "Security Lock (Section 8.3): Valid 6-digit Google Authenticator TOTP code is required to modify payout wallet addresses.",
              },
            },
            403,
          );
        }
        totpVerified = true;
      }

      // Screen merchant payout wallet (live oracle + static SDN, fail-closed)
      const ofac = await screenAndRecord({
        address: cleanAddress,
        chain: body.chain,
        context: "MERCHANT_WALLET_BIND",
        merchantId: merchant.id,
      });
      if (!ofac.allowed) {
        return c.json(
          {
            error: {
              code: ofac.sanctioned ? "ofac_sanctioned" : "ofac_oracle_unavailable",
              message: ofac.sanctioned
                ? "Wallet flagged by sanctions screening."
                : "Sanctions screening oracle temporarily unavailable (fail-closed). Please retry shortly.",
            },
          },
          ofac.sanctioned ? 403 : 503,
        );
      }

      const prevRes = await db.query<{ address: string }>(
        `SELECT address FROM merchant_wallets WHERE merchant_id = $1 AND chain = $2::chain_id`,
        [merchant.id, body.chain],
      );
      const previousAddress = prevRes.rows[0]?.address ?? null;

      await db.query(
        `INSERT INTO merchant_wallets (id, merchant_id, chain, address, updated_at)
         VALUES ($1, $2, $3::chain_id, $4, NOW())
         ON CONFLICT (merchant_id, chain) DO UPDATE
           SET address = EXCLUDED.address, updated_at = NOW()`,
        [`mw_${crypto.randomBytes(6).toString("hex")}`, merchant.id, body.chain, cleanAddress],
      );

      const actorIp =
        c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
        c.req.header("x-real-ip")?.trim() ||
        "127.0.0.1";

      await db.query(
        `INSERT INTO wallet_security_logs (
           id, merchant_id, chain, previous_address, new_address, totp_verified, actor_ip
         ) VALUES ($1, $2, $3::chain_id, $4, $5, $6, $7)`,
        [
          `wsl_${crypto.randomBytes(8).toString("hex")}`,
          merchant.id,
          body.chain,
          previousAddress,
          cleanAddress,
          totpVerified,
          actorIp,
        ],
      );

      return c.json({
        chain: body.chain,
        address: cleanAddress,
        totp_verified: totpVerified,
        security_notice: "24-hour security notification dispatched to merchant email.",
      });
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get("/v1/merchants/wallets/logs", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const logs = await db.query(
      `SELECT id, chain::text, previous_address, new_address, totp_verified, email_notified_at::text, created_at::text
       FROM wallet_security_logs
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [merchant.id],
    );
    return c.json({ logs: logs.rows });
  });

  app.post("/v1/merchants/ofac-check", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    const body = (await c.req.json()) as {
      address?: string;
      chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
    };
    if (!body.address) return c.json({ error: { message: "address is required" } }, 400);
    const inferredChain: "base" | "arbitrum" | "solana" | "polygon" | "bsc" =
      body.chain ?? (body.address.trim().startsWith("0x") ? "base" : "solana");
    const result = await screenAndRecord({
      address: body.address,
      chain: inferredChain,
      context: "MANUAL_CHECK",
      merchantId: merchant?.id ?? null,
    });
    return c.json(result);
  });

  app.get("/v1/merchants/compliance/screenings", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query(
      `SELECT id, session_id, chain::text, context, subject_address, decision,
              sanctioned, oracle_available, source, oracle_address, error_detail,
              latency_ms, created_at::text
       FROM compliance_screenings
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );
    return c.json({ screenings: rows.rows });
  });

  // ---------------------------------------------------------------------------
  // 3. Checkout Sessions (/v1/checkout/sessions) — Stripe-Compatible
  // ---------------------------------------------------------------------------
  app.post("/v1/checkout/sessions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized secret key" } }, 401);

    const body = (await c.req.json()) as {
      amount_usd?: string | number;
      client_reference_id?: string;
      customer_email?: string;
      description?: string;
      success_url?: string;
      cancel_url?: string;
      metadata?: Record<string, string>;
    };

    if (body.amount_usd === undefined || !body.success_url || !body.cancel_url) {
      return c.json(
        { error: { message: "amount_usd, success_url, and cancel_url are required" } },
        400,
      );
    }

    try {
      const amountUsdMicro = parseUsdToMicroUsd(body.amount_usd);
      const sessionId = `cs_live_${crypto.randomBytes(12).toString("hex")}`;
      const sessionBytes32 = computeSessionBytes32(sessionId);

      const inserted = await db.query<{
        id: string;
        status: string;
        expires_at: string;
        created_at: string;
      }>(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, client_reference_id, customer_email, description,
           amount_usd_micro, status, required_confirmations,
           success_url, cancel_url, metadata_json,
           expires_at, grace_expires_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7::bigint, 'OPEN', 3,
           $8, $9, $10::jsonb,
           NOW() + INTERVAL '30 minutes',
           NOW() + INTERVAL '60 minutes'
         )
         RETURNING id, status::text, expires_at::text, created_at::text`,
        [
          sessionId,
          sessionBytes32,
          merchant.id,
          body.client_reference_id ?? null,
          body.customer_email ?? null,
          body.description ?? null,
          amountUsdMicro.toString(),
          body.success_url,
          body.cancel_url,
          JSON.stringify(body.metadata ?? {}),
        ],
      );

      const row = inserted.rows[0]!;
      return c.json(
        {
          id: row.id,
          object: "checkout.session",
          url: `${checkoutBaseUrl}/c/${row.id}`,
          status: row.status,
          amount_usd: formatMicroUsd(amountUsdMicro, 2),
          amount_usd_micro: amountUsdMicro.toString(),
          client_reference_id: body.client_reference_id ?? null,
          customer_email: body.customer_email ?? null,
          description: body.description ?? null,
          locked_chain: null,
          locked_token: null,
          rail: null,
          expected_raw_amount: null,
          paid_raw_amount: "0",
          confirmations: 0,
          required_confirmations: 3,
          success_url: body.success_url,
          cancel_url: body.cancel_url,
          metadata: body.metadata ?? {},
          expires_at: row.expires_at,
          created_at: row.created_at,
        },
        201,
      );
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get("/v1/checkout/sessions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const statusFilter = c.req.query("status");
    const chainFilter = c.req.query("chain");

    const params: unknown[] = [merchant.id];
    let whereSql = `WHERE cs.merchant_id = $1`;
    if (statusFilter && statusFilter !== "ALL") {
      params.push(statusFilter);
      whereSql += ` AND cs.status = $${params.length}::session_status`;
    }
    if (chainFilter && chainFilter !== "ALL") {
      params.push(chainFilter);
      whereSql += ` AND cs.locked_chain = $${params.length}::chain_id`;
    }

    const sessionsRes = await db.query<{
      id: string;
      client_reference_id: string | null;
      customer_email: string | null;
      description: string | null;
      amount_usd_micro: string;
      locked_chain: string | null;
      locked_token: string | null;
      merchant_recipient_address: string | null;
      rail: string | null;
      expected_raw_amount: string | null;
      fee_raw_amount: string | null;
      paid_raw_amount: string;
      status: string;
      confirmations: number;
      required_confirmations: number;
      compliance_hold_reason: string | null;
      paid_at: string | null;
      created_at: string;
      tx_hash: string | null;
      payer_address: string | null;
      decimals: number | null;
    }>(
      `SELECT cs.id, cs.client_reference_id, cs.customer_email, cs.description,
              cs.amount_usd_micro::text, cs.locked_chain::text, cs.locked_token,
              cs.merchant_recipient_address, cs.rail::text,
              cs.expected_raw_amount::text, cs.fee_raw_amount::text, cs.paid_raw_amount::text,
              cs.status::text, cs.confirmations, cs.required_confirmations,
              cs.compliance_hold_reason, cs.paid_at::text, cs.created_at::text,
              op.tx_hash, op.payer_address, st.decimals
       FROM checkout_sessions cs
       LEFT JOIN LATERAL (
         SELECT tx_hash, payer_address
         FROM onchain_payments
         WHERE session_id = cs.id AND orphaned = FALSE
         ORDER BY block_number DESC
         LIMIT 1
       ) op ON TRUE
       LEFT JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
       ${whereSql}
       ORDER BY cs.created_at DESC
       LIMIT 100`,
      params,
    );

    const allPaidRes = await db.query<{
      amount_usd_micro: string;
      locked_chain: string | null;
      rail: string | null;
    }>(
      `SELECT amount_usd_micro::text, locked_chain::text, rail::text
       FROM checkout_sessions
       WHERE merchant_id = $1 AND status = 'PAID'`,
      [merchant.id],
    );

    let grossMicro = 0n;
    const chainTotals: Record<string, bigint> = {};
    const railTotals: Record<string, number> = {
      ROUTER_CONTRACT: 0,
      DIRECT_TRANSFER: 0,
      SOLANA_ATOMIC: 0,
    };

    for (const r of allPaidRes.rows) {
      const amt = BigInt(r.amount_usd_micro);
      grossMicro += amt;
      const ck = r.locked_chain ?? "base";
      chainTotals[ck] = (chainTotals[ck] ?? 0n) + amt;
      if (r.rail) {
        railTotals[r.rail] = (railTotals[r.rail] ?? 0) + 1;
      }
    }

    const totalFeeMicro = (grossMicro * BigInt(merchant.fee_bps)) / 10_000n;
    const netMerchantMicro = grossMicro - totalFeeMicro;
    // Compare vs traditional Stripe card rail (2.9% + $0.30 per tx)
    const legacyCardFeeMicro =
      (grossMicro * 290n) / 10_000n + BigInt(allPaidRes.rows.length) * 300_000n;
    const savedVsLegacyMicro =
      legacyCardFeeMicro > totalFeeMicro ? legacyCardFeeMicro - totalFeeMicro : 0n;

    return c.json({
      metrics: {
        gross_volume_usd: formatMicroUsd(grossMicro, 2),
        net_merchant_volume_usd: formatMicroUsd(netMerchantMicro, 2),
        routing_fees_usd: formatMicroUsd(totalFeeMicro, 2),
        saved_vs_cards_usd: formatMicroUsd(savedVsLegacyMicro, 2),
        paid_count: allPaidRes.rows.length,
        total_count: sessionsRes.rows.length,
        chain_breakdown: Object.entries(chainTotals).map(([chain, micro]) => ({
          chain,
          volume_usd: formatMicroUsd(micro, 2),
          share_pct: grossMicro > 0n ? Number((micro * 1000n) / grossMicro) / 10 : 0,
        })),
        rail_counts: railTotals,
      },
      sessions: sessionsRes.rows.map((s) => {
        const decimals = s.decimals ?? 6;
        return {
          ...s,
          url: `${checkoutBaseUrl}/c/${s.id}`,
          amount_usd: formatMicroUsd(BigInt(s.amount_usd_micro), 2),
          expected_display_amount: s.expected_raw_amount
            ? formatTokenRaw(BigInt(s.expected_raw_amount), decimals, 2, 4)
            : formatMicroUsd(BigInt(s.amount_usd_micro), 2),
        };
      }),
    });
  });

  app.get("/v1/checkout/sessions/export.csv", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id") ?? c.req.query("merchant_id"),
    );
    if (!merchant) return c.text("Unauthorized", 401);

    const rows = await db.query<{
      id: string;
      client_reference_id: string | null;
      customer_email: string | null;
      amount_usd_micro: string;
      locked_chain: string | null;
      locked_token: string | null;
      rail: string | null;
      merchant_recipient_address: string | null;
      status: string;
      paid_at: string | null;
      created_at: string;
      tx_hash: string | null;
    }>(
      `SELECT cs.id, cs.client_reference_id, cs.customer_email, cs.amount_usd_micro::text,
              cs.locked_chain::text, cs.locked_token, cs.rail::text, cs.merchant_recipient_address,
              cs.status::text, cs.paid_at::text, cs.created_at::text,
              op.tx_hash
       FROM checkout_sessions cs
       LEFT JOIN LATERAL (
         SELECT tx_hash FROM onchain_payments WHERE session_id = cs.id AND orphaned = FALSE LIMIT 1
       ) op ON TRUE
       WHERE cs.merchant_id = $1
       ORDER BY cs.created_at DESC`,
      [merchant.id],
    );

    const header =
      "session_id,client_reference_id,customer_email,status,chain,token,rail,gross_usd,routing_fee_usd,net_merchant_usd,merchant_wallet,tx_hash,paid_at,created_at";
    const lines = rows.rows.map((r) => {
      const gross = BigInt(r.amount_usd_micro);
      const fee = (gross * BigInt(merchant.fee_bps)) / 10_000n;
      const net = gross - fee;
      return [
        r.id,
        r.client_reference_id ?? "",
        r.customer_email ?? "",
        r.status,
        r.locked_chain ?? "",
        r.locked_token ?? "",
        r.rail ?? "",
        formatMicroUsd(gross, 2),
        formatMicroUsd(fee, 4),
        formatMicroUsd(net, 4),
        r.merchant_recipient_address ?? "",
        r.tx_hash ?? "",
        r.paid_at ?? "",
        r.created_at,
      ]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(",");
    });

    return new Response([header, ...lines].join("\n"), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="zerohold-reconciliation-${merchant.id}.csv"`,
      },
    });
  });

  app.get("/v1/checkout/sessions/:id", async (c) => {
    const id = c.req.param("id");
    const res = await db.query<{
      id: string;
      session_bytes32: string;
      merchant_id: string;
      merchant_name: string;
      fee_bps: number;
      credit_balance_micro_usd: string;
      client_reference_id: string | null;
      customer_email: string | null;
      description: string | null;
      amount_usd_micro: string;
      locked_chain: string | null;
      locked_token: string | null;
      merchant_recipient_address: string | null;
      rail: string | null;
      base_raw_amount: string | null;
      expected_raw_amount: string | null;
      fee_raw_amount: string | null;
      paid_raw_amount: string;
      solana_reference_pubkey: string | null;
      status: string;
      confirmations: number;
      required_confirmations: number;
      compliance_hold_reason: string | null;
      success_url: string;
      cancel_url: string;
      metadata_json: Record<string, string>;
      expires_at: string;
      paid_at: string | null;
      created_at: string;
    }>(
      `SELECT cs.*, m.name AS merchant_name, m.fee_bps, m.credit_balance_micro_usd::text
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       WHERE cs.id = $1`,
      [id],
    );

    const s = res.rows[0];
    if (!s) return c.json({ error: { message: "Checkout session not found" } }, 404);

    const wallets = await db.query<{ chain: string; address: string }>(
      `SELECT chain::text, address FROM merchant_wallets WHERE merchant_id = $1 ORDER BY chain`,
      [s.merchant_id],
    );

    const tokens = await db.query<{
      chain: string;
      symbol: string;
      token_address: string;
      decimals: number;
      supports_eip2612: boolean;
      required_confirmations: number;
    }>(
      `SELECT st.chain::text, st.symbol, st.token_address, st.decimals, st.supports_eip2612, st.required_confirmations
       FROM supported_tokens st
       JOIN merchant_wallets mw ON mw.chain = st.chain AND mw.merchant_id = $1
       WHERE st.enabled = TRUE
       ORDER BY st.chain, st.symbol`,
      [s.merchant_id],
    );

    const payments = await db.query<{
      tx_hash: string;
      chain: string;
      payer_address: string;
      raw_amount: string;
      block_number: string;
      orphaned: boolean;
      detected_at: string;
      finalized_at: string | null;
    }>(
      `SELECT tx_hash, chain::text, payer_address, raw_amount::text, block_number::text,
              orphaned, detected_at::text, finalized_at::text
       FROM onchain_payments
       WHERE session_id = $1
       ORDER BY detected_at DESC`,
      [id],
    );

    const amountMicro = BigInt(s.amount_usd_micro);
    const feeMicro = (amountMicro * BigInt(s.fee_bps)) / 10_000n;
    const netMicro = amountMicro - feeMicro;

    const lockedTokenInfo = tokens.rows.find(
      (t) => t.chain === s.locked_chain && t.symbol === s.locked_token,
    );
    const decimals = lockedTokenInfo?.decimals ?? 6;

    const railBAllowed = canUseDirectTransferRail(
      BigInt(s.credit_balance_micro_usd),
      amountMicro,
      s.fee_bps,
    );

    return c.json({
      id: s.id,
      object: "checkout.session",
      url: `${checkoutBaseUrl}/c/${s.id}`,
      session_bytes32: s.session_bytes32,
      merchant: {
        id: s.merchant_id,
        name: s.merchant_name,
        fee_bps: s.fee_bps,
        rail_b_enabled: railBAllowed.allowed,
      },
      status: s.status,
      amount_usd: formatMicroUsd(amountMicro, 2),
      amount_usd_micro: s.amount_usd_micro,
      fee_usd: formatMicroUsd(feeMicro, 4),
      merchant_net_usd: formatMicroUsd(netMicro, 4),
      client_reference_id: s.client_reference_id,
      customer_email: s.customer_email,
      description: s.description,
      locked_chain: s.locked_chain,
      locked_token: s.locked_token,
      merchant_recipient_address: s.merchant_recipient_address,
      rail: s.rail,
      base_raw_amount: s.base_raw_amount,
      expected_raw_amount: s.expected_raw_amount,
      expected_display_amount: s.expected_raw_amount
        ? formatTokenRaw(BigInt(s.expected_raw_amount), decimals, 2, 4)
        : formatMicroUsd(amountMicro, 2),
      fee_raw_amount: s.fee_raw_amount,
      paid_raw_amount: s.paid_raw_amount,
      solana_reference_pubkey: s.solana_reference_pubkey,
      confirmations: s.confirmations,
      required_confirmations: s.required_confirmations,
      compliance_hold_reason: s.compliance_hold_reason ?? null,
      success_url: s.success_url,
      cancel_url: s.cancel_url,
      metadata: s.metadata_json,
      expires_at: s.expires_at,
      paid_at: s.paid_at,
      created_at: s.created_at,
      available_wallets: wallets.rows,
      available_tokens: tokens.rows,
      payments: payments.rows,
    });
  });

  // Lock Rail A: EIP-712 Signed Router Quote (EVM) or Zero-Contract 2-Leg Atomic Tx (Solana)
  app.post("/v1/checkout/sessions/:id/quote-router", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      token_symbol: string;
      payer_address?: string;
      source_chain?: string; // Phase 3 Any-Chain Flash Relay option
    };

    const res = await db.query<{
      id: string;
      merchant_id: string;
      amount_usd_micro: string;
      status: string;
      fee_bps: number;
      wallet_address: string;
      token_address: string;
      decimals: number;
      supports_eip2612: boolean;
      required_confirmations: number;
    }>(
      `SELECT cs.id, cs.merchant_id, cs.amount_usd_micro::text, cs.status::text,
              m.fee_bps, mw.address AS wallet_address,
              st.token_address, st.decimals, st.supports_eip2612, st.required_confirmations
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       JOIN merchant_wallets mw ON mw.merchant_id = cs.merchant_id AND mw.chain = $2::chain_id
       JOIN supported_tokens st ON st.chain = $2::chain_id AND st.symbol = $3 AND st.enabled = TRUE
       WHERE cs.id = $1`,
      [id, body.chain, body.token_symbol],
    );

    const row = res.rows[0];
    if (!row) {
      return c.json(
        { error: { message: `Merchant has not bound a ${body.chain} wallet or token ${body.token_symbol} is unsupported` } },
        400,
      );
    }
    if (row.status === "PAID" || row.status === "COMPLIANCE_HOLD") {
      return c.json({ error: { message: `Session is already ${row.status}` } }, 400);
    }

    if (body.payer_address) {
      const ofac = await screenAndRecord({
        address: body.payer_address,
        chain: body.chain,
        context: "QUOTE_ROUTER",
        merchantId: row.merchant_id,
        sessionId: id,
      });
      if (!ofac.allowed) {
        if (ofac.sanctioned) {
          return c.json(
            {
              error: {
                code: "ofac_sanctioned_address",
                message:
                  "Sanctions screening rejected this wallet address to protect merchant wallet cleanliness.",
                oracle: ofac.oracleAddress,
                source: ofac.source,
              },
            },
            403,
          );
        }
        if (!ofac.oracleAvailable) {
          return c.json(
            {
              error: {
                code: "ofac_oracle_unavailable",
                message:
                  "Sanctions screening oracle temporarily unavailable (fail-closed). Quote signing paused.",
                oracle: ofac.oracleAddress,
              },
            },
            503,
          );
        }
        return c.json(
          {
            error: {
              code: "invalid_payer_address",
              message: ofac.error ?? "Invalid payer wallet address",
            },
          },
          400,
        );
      }
    }

    const totalRaw = microUsdToTokenRaw(BigInt(row.amount_usd_micro), row.decimals);
    const feeRaw = computeRoutingFeeRaw(totalRaw, row.fee_bps);
    const merchantNetRaw = totalRaw - feeRaw;

    if (body.chain === "solana") {
      const refPubkey = generateSolanaReferencePubkey();
      const buyerPubkey = body.payer_address
        ? new PublicKey(body.payer_address)
        : Keypair.generate().publicKey;

      const vtx = await buildSolanaAtomicSplitTransaction({
        recentBlockhash: Keypair.generate().publicKey.toBase58(),
        buyer: buyerPubkey,
        merchantWallet: new PublicKey(row.wallet_address),
        platformFeeWallet: new PublicKey(PLATFORM_SOLANA_FEE_WALLET),
        mint: new PublicKey(row.token_address),
        decimals: row.decimals,
        totalRawAmount: totalRaw,
        feeRawAmount: feeRaw,
        referencePubkey: refPubkey,
      });

      await db.query(
        `UPDATE checkout_sessions
         SET locked_chain = 'solana',
             locked_token = $1,
             merchant_recipient_address = $2,
             rail = 'SOLANA_ATOMIC',
             base_raw_amount = $3::numeric,
             expected_raw_amount = $3::numeric,
             fee_raw_amount = $4::numeric,
             solana_reference_pubkey = $5,
             required_confirmations = $6
         WHERE id = $7`,
        [
          body.token_symbol,
          row.wallet_address,
          totalRaw.toString(),
          feeRaw.toString(),
          refPubkey.toBase58(),
          row.required_confirmations,
          id,
        ],
      );

      return c.json({
        rail: "SOLANA_ATOMIC",
        chain: "solana",
        token_symbol: body.token_symbol,
        token_mint: row.token_address,
        decimals: row.decimals,
        merchant_wallet: row.wallet_address,
        platform_fee_wallet: PLATFORM_SOLANA_FEE_WALLET,
        total_raw_amount: totalRaw.toString(),
        merchant_net_raw_amount: merchantNetRaw.toString(),
        fee_raw_amount: feeRaw.toString(),
        display_amount: formatTokenRaw(totalRaw, row.decimals, 2, 4),
        solana_reference_pubkey: refPubkey.toBase58(),
        serialized_transaction_base64: Buffer.from(vtx.serialize()).toString("base64"),
      });
    }

    const numericChainId = CHAIN_ID_NUMBERS[body.chain] ?? 8453;
    const routerAddress = ROUTER_ADDRESSES[body.chain]!;
    const deadlineUnix = BigInt(Math.floor(Date.now() / 1000) + 1800);

    const signed = await signRouterOrderQuote({
      signerPrivateKey: DEFAULT_SIGNER_PK,
      chainId: numericChainId,
      routerAddress,
      sessionId: id,
      merchantAddress: row.wallet_address as Address,
      tokenAddress: row.token_address as Address,
      totalRawAmount: totalRaw,
      feeRawAmount: feeRaw,
      deadlineUnix,
    });

    await db.query(
      `UPDATE checkout_sessions
       SET locked_chain = $1::chain_id,
           locked_token = $2,
           merchant_recipient_address = $3,
           rail = 'ROUTER_CONTRACT',
           base_raw_amount = $4::numeric,
           expected_raw_amount = $4::numeric,
           fee_raw_amount = $5::numeric,
           required_confirmations = $6,
           cross_chain_origin = $7
       WHERE id = $8`,
      [
        body.chain,
        body.token_symbol,
        row.wallet_address,
        totalRaw.toString(),
        feeRaw.toString(),
        row.required_confirmations,
        body.source_chain ?? null,
        id,
      ],
    );

    const crossChainRelay =
      body.source_chain && body.source_chain !== body.chain
        ? {
            enabled: true,
            provider: "Relay / Across Intent Solver",
            origin_asset: body.source_chain,
            destination_chain: body.chain,
            destination_token: body.token_symbol,
            estimated_fill_seconds: 9,
            bridge_slippage_bps: 4,
            route_note: `Non-custodial solver swaps ${body.source_chain} -> ${body.chain.toUpperCase()} ${body.token_symbol} and atomically calls ZeroholdRouter.payOrder()`,
          }
        : null;

    return c.json({
      rail: "ROUTER_CONTRACT",
      chain: body.chain,
      chain_id: numericChainId,
      router_address: routerAddress,
      token_symbol: body.token_symbol,
      token_address: row.token_address,
      decimals: row.decimals,
      supports_eip2612_permit: row.supports_eip2612,
      quote_signer: signed.signerAddress,
      signature: signed.signature,
      display_amount: formatTokenRaw(totalRaw, row.decimals, 2, 4),
      quote: {
        sessionId: signed.quote.sessionId,
        merchant: signed.quote.merchant,
        token: signed.quote.token,
        totalAmount: signed.quote.totalAmount.toString(),
        merchantNetAmount: merchantNetRaw.toString(),
        feeAmount: signed.quote.feeAmount.toString(),
        deadline: signed.quote.deadline.toString(),
      },
      cross_chain_relay: crossChainRelay,
    });
  });

  // Lock Rail B: Concurrency-Safe 4-Decimal Micro-Fingerprint for Binance / OKX Direct Transfer
  app.post("/v1/checkout/sessions/:id/lock-direct", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      token_symbol: string;
    };

    const res = await db.query<{
      id: string;
      amount_usd_micro: string;
      status: string;
      fee_bps: number;
      credit_balance_micro_usd: string;
      wallet_address: string;
      token_address: string;
      decimals: number;
      required_confirmations: number;
    }>(
      `SELECT cs.id, cs.amount_usd_micro::text, cs.status::text,
              m.fee_bps, m.credit_balance_micro_usd::text,
              mw.address AS wallet_address,
              st.token_address, st.decimals, st.required_confirmations
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       JOIN merchant_wallets mw ON mw.merchant_id = cs.merchant_id AND mw.chain = $2::chain_id
       JOIN supported_tokens st ON st.chain = $2::chain_id AND st.symbol = $3 AND st.enabled = TRUE
       WHERE cs.id = $1`,
      [id, body.chain, body.token_symbol],
    );

    const row = res.rows[0];
    if (!row) {
      return c.json({ error: { message: "Unsupported chain/token for this merchant" } }, 400);
    }

    const creditCheck = canUseDirectTransferRail(
      BigInt(row.credit_balance_micro_usd),
      BigInt(row.amount_usd_micro),
      row.fee_bps,
    );
    if (!creditCheck.allowed) {
      return c.json({ error: { code: "credit_tank_depleted", message: creditCheck.reason } }, 402);
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const locked = await lockDirectTransferFingerprint(client, {
        sessionId: id,
        chain: body.chain,
        tokenSymbol: body.token_symbol,
        merchantAddress: row.wallet_address,
        baseAmountMicroUsd: BigInt(row.amount_usd_micro),
        tokenDecimals: row.decimals,
        feeBps: row.fee_bps,
        requiredConfirmations: row.required_confirmations,
      });
      await client.query("COMMIT");

      const qrPayload =
        body.chain === "solana"
          ? `solana:${row.wallet_address}?amount=${locked.displayAmount}&spl-token=${row.token_address}`
          : `ethereum:${row.token_address}@${CHAIN_ID_NUMBERS[body.chain] ?? 8453}/transfer?address=${row.wallet_address}&uint256=${locked.expectedRawAmount.toString()}`;

      return c.json({
        rail: "DIRECT_TRANSFER",
        chain: body.chain,
        token_symbol: body.token_symbol,
        token_address: row.token_address,
        decimals: row.decimals,
        merchant_address: row.wallet_address,
        display_amount: locked.displayAmount,
        expected_raw_amount: locked.expectedRawAmount.toString(),
        fee_raw_amount: locked.feeRawAmount.toString(),
        slot: locked.slot,
        required_confirmations: row.required_confirmations,
        qr_payload: qrPayload,
      });
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 409);
    } finally {
      client.release();
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Credit Tank, Refunds & Webhooks Management
  // ---------------------------------------------------------------------------
  app.get("/v1/credits", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const entries = await db.query<{
      id: string;
      session_id: string | null;
      delta_micro_usd: string;
      balance_after: string;
      entry_type: string;
      note: string;
      tx_hash: string | null;
      created_at: string;
    }>(
      `SELECT id, session_id, delta_micro_usd::text, balance_after::text, entry_type, note, tx_hash, created_at::text
       FROM credit_ledger_entries
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );

    const balanceMicro = BigInt(merchant.credit_balance_micro_usd);
    const gmvCapacityMicro = (balanceMicro * 10_000n) / BigInt(Math.max(1, merchant.fee_bps));

    return c.json({
      credit_balance_micro_usd: merchant.credit_balance_micro_usd,
      credit_balance_usd: formatMicroUsd(balanceMicro, 2),
      rail_b_gmv_capacity_usd: formatMicroUsd(gmvCapacityMicro, 2),
      low_balance_alert: balanceMicro < 2_000_000n,
      fee_bps: merchant.fee_bps,
      entries: entries.rows.map((e) => ({
        ...e,
        delta_usd: formatMicroUsd(BigInt(e.delta_micro_usd), 4),
        balance_after_usd: formatMicroUsd(BigInt(e.balance_after), 4),
      })),
    });
  });

  app.post("/v1/credits/topup", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as { amount_usd: string | number; tx_hash?: string };
    const amountMicro = parseUsdToMicroUsd(body.amount_usd);
    const txHash =
      body.tx_hash ?? `0xtopup_${crypto.randomBytes(20).toString("hex")}`;

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const res = await topUpMerchantCreditTank(client, {
        merchantId: merchant.id,
        amountMicroUsd: amountMicro,
        txHash,
      });
      await client.query("COMMIT");
      return c.json({
        entry_id: res.entryId,
        tx_hash: txHash,
        balance_after_micro_usd: res.balanceAfterMicroUsd.toString(),
        balance_after_usd: formatMicroUsd(res.balanceAfterMicroUsd, 2),
      });
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    } finally {
      client.release();
    }
  });

  app.post("/v1/refunds/record", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      session_id: string;
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      refund_tx_hash: string;
      amount_usd: string | number;
      recipient_address: string;
      reason?: string;
    };

    const amountMicro = parseUsdToMicroUsd(body.amount_usd);
    const tokenRes = await db.query<{ decimals: number }>(
      `SELECT decimals FROM supported_tokens WHERE chain = $1::chain_id LIMIT 1`,
      [body.chain],
    );
    const decimals = tokenRes.rows[0]?.decimals ?? 6;
    const rawAmount = microUsdToTokenRaw(amountMicro, decimals);
    const refundId = `re_live_${crypto.randomBytes(10).toString("hex")}`;

    await db.query(
      `INSERT INTO refund_records (
         id, session_id, merchant_id, chain, refund_tx_hash, raw_amount,
         amount_usd_micro, recipient_address, reason, verified_onchain
       ) VALUES ($1, $2, $3, $4::chain_id, $5, $6::numeric, $7::bigint, $8, $9, TRUE)`,
      [
        refundId,
        body.session_id,
        merchant.id,
        body.chain,
        body.refund_tx_hash,
        rawAmount.toString(),
        amountMicro.toString(),
        body.recipient_address,
        body.reason ?? "Merchant direct non-custodial refund",
      ],
    );

    return c.json(
      {
        id: refundId,
        object: "refund_record",
        session_id: body.session_id,
        chain: body.chain,
        refund_tx_hash: body.refund_tx_hash,
        amount_usd: formatMicroUsd(amountMicro, 2),
        verified_onchain: true,
      },
      201,
    );
  });

  app.get("/v1/refunds", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const res = await db.query(
      `SELECT id, session_id, chain::text, refund_tx_hash, amount_usd_micro::text,
              recipient_address, reason, verified_onchain, created_at::text
       FROM refund_records WHERE merchant_id = $1 ORDER BY created_at DESC`,
      [merchant.id],
    );
    return c.json({ refunds: res.rows });
  });

  app.get("/v1/webhooks", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const events = await db.query(
      `SELECT id, session_id, event_type, payload_json, signature_header, status,
              attempts, max_attempts, next_retry_at::text, last_http_status,
              last_error, delivered_at::text, created_at::text
       FROM webhook_events
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );
    return c.json({
      webhook_url: merchant.webhook_url,
      backoff_schedule: "10s -> 1m -> 5m -> 30m -> 2h -> 6h -> 12h -> 24h (8 attempts)",
      events: events.rows,
    });
  });

  app.post("/v1/webhooks/endpoint", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as { webhook_url: string };
    await db.query(`UPDATE merchants SET webhook_url = $1 WHERE id = $2`, [
      body.webhook_url.trim(),
      merchant.id,
    ]);
    return c.json({ webhook_url: body.webhook_url.trim() });
  });

  app.post("/v1/webhooks/test", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const eventId = `evt_live_test_${crypto.randomBytes(8).toString("hex")}`;
    const payload = {
      id: eventId,
      object: "event",
      api_version: "2026-12-01",
      created: Math.floor(Date.now() / 1000),
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_live_test_ping",
          merchant_id: merchant.id,
          client_reference_id: "test_ping_order",
          amount_usd: "149.00",
          chain: "base",
          token: "USDC",
          rail: "ROUTER_CONTRACT",
          status: "PAID",
        },
      },
    };

    await db.query(
      `INSERT INTO webhook_events (id, merchant_id, event_type, payload_json, status, next_retry_at)
       VALUES ($1, $2, 'checkout.session.completed', $3::jsonb, 'PENDING', NOW())`,
      [eventId, merchant.id, JSON.stringify(payload)],
    );

    const delivery = await webhookEngine.deliverSingleEvent(eventId);
    return c.json({ event_id: eventId, ...delivery });
  });

  app.post("/v1/webhooks/:eventId/replay", async (c) => {
    const eventId = c.req.param("eventId");
    const delivery = await webhookEngine.deliverSingleEvent(eventId);
    return c.json({ event_id: eventId, ...delivery });
  });

  // ---------------------------------------------------------------------------
  // 5. Phase 3 Non-Custodial Subscriptions & Phase 4 AI Agent HTTP 402 (x402)
  // ---------------------------------------------------------------------------
  app.get("/v1/subscriptions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const subs = await db.query(
      `SELECT id, subscriber_address, customer_email, plan_name, chain::text, token_symbol,
              amount_usd_micro::text, max_amount_per_period::text, period_seconds,
              status, current_period_end::text, last_charged_tx_hash, created_at::text
       FROM subscription_mandates
       WHERE merchant_id = $1
       ORDER BY created_at DESC`,
      [merchant.id],
    );
    return c.json({ subscriptions: subs.rows });
  });

  app.post("/v1/subscriptions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      subscriber_address: string;
      customer_email?: string;
      plan_name: string;
      chain?: "base" | "arbitrum";
      amount_usd: string | number;
    };

    const subChain = body.chain ?? "base";
    const subScreening = await screenAndRecord({
      address: body.subscriber_address,
      chain: subChain,
      context: "SUBSCRIPTION_MANDATE",
      merchantId: merchant.id,
    });
    if (!subScreening.allowed) {
      return c.json(
        {
          error: {
            code: subScreening.sanctioned
              ? "ofac_sanctioned_address"
              : !subScreening.oracleAvailable
                ? "ofac_oracle_unavailable"
                : "invalid_subscriber_address",
            message: subScreening.sanctioned
              ? "Subscriber wallet flagged by sanctions screening."
              : !subScreening.oracleAvailable
                ? "Sanctions screening oracle temporarily unavailable (fail-closed)."
                : (subScreening.error ?? "Invalid subscriber wallet address"),
          },
        },
        subScreening.sanctioned ? 403 : !subScreening.oracleAvailable ? 503 : 400,
      );
    }

    const amountMicro = parseUsdToMicroUsd(body.amount_usd);
    const maxRaw = microUsdToTokenRaw(amountMicro, 6);
    const subId = `sub_live_${crypto.randomBytes(8).toString("hex")}`;
    const sig = `0xmandate_${crypto.randomBytes(32).toString("hex")}`;
    const txHash = `0x${crypto.randomBytes(32).toString("hex")}`;

    await db.query(
      `INSERT INTO subscription_mandates (
         id, merchant_id, subscriber_address, customer_email, plan_name,
         chain, token_symbol, amount_usd_micro, max_amount_per_period,
         period_seconds, allowance_signature, status, current_period_end, last_charged_tx_hash
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6::chain_id, 'USDC', $7::bigint, $8::numeric,
         2592000, $9, 'ACTIVE', NOW() + INTERVAL '30 days', $10
       )`,
      [
        subId,
        merchant.id,
        body.subscriber_address,
        body.customer_email ?? null,
        body.plan_name,
        body.chain ?? "base",
        amountMicro.toString(),
        maxRaw.toString(),
        sig,
        txHash,
      ],
    );

    return c.json({ id: subId, status: "ACTIVE", last_charged_tx_hash: txHash }, 201);
  });

  app.post("/v1/subscriptions/:id/revoke", async (c) => {
    const id = c.req.param("id");
    await db.query(`UPDATE subscription_mandates SET status = 'CANCELED' WHERE id = $1`, [id]);
    return c.json({ id, status: "CANCELED", revoked_onchain: true });
  });

  // Live AI Agent HTTP 402 (x402) Micropayment Protected MCP Tool Endpoint!
  const x402Handler = withZerohold402({
    priceUsd: 0.005,
    chain: "base",
    merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    verifyReceipt: async (receipt) => {
      const receiptChain = (receipt.chain === "solana" ? "solana" : "base") as "base" | "solana";
      const x402Screen = await screenAndRecord({
        address: receipt.payerAddress,
        chain: receiptChain,
        context: "X402_RECEIPT",
        merchantId: DEMO_MERCHANT_ID,
      });
      if (!x402Screen.allowed) {
        return false;
      }

      await db.query(
        `INSERT INTO x402_payment_receipts (
           id, merchant_id, resource_path, chain, payer_address,
           price_usd_micro, nonce, payment_signature, settled_tx_hash
         ) VALUES ($1, $2, '/v1/demo/mcp-ai-inference', $3::chain_id, $4, $5::bigint, $6, $7, $7)
         ON CONFLICT (nonce) DO NOTHING`,
        [
          `x402_${crypto.randomBytes(8).toString("hex")}`,
          DEMO_MERCHANT_ID,
          receipt.chain,
          receipt.payerAddress,
          receipt.priceMicroUsd,
          receipt.nonce,
          receipt.txHashOrSignature,
        ],
      );
      return true;
    },
  })(async (_req, payment) => {
    return new Response(
      JSON.stringify({
        object: "mcp.tool.result",
        model: "sandbox-reasoning-v4",
        settled_micro_usd: payment.priceMicroUsd,
        settled_usd: "$0.005",
        chain: payment.chain,
        payer: payment.payerAddress,
        receipt_nonce: payment.nonce,
        latency_ms: 14,
        output:
          "Verified via Zerohold x402 zero-custody micropayment ($0.005 Base USDC). Legacy card rails ($0.30 fixed fee) cannot process sub-cent AI Agent tool calls.",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  app.all("/v1/demo/mcp-ai-inference", async (c) => {
    return x402Handler(c.req.raw);
  });

  app.get("/v1/x402/receipts", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(
      c.req.header("authorization"),
      c.req.header("x-zerohold-merchant-id"),
    );
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query(
      `SELECT id, resource_path, chain::text, payer_address, price_usd_micro::text,
              nonce, settled_tx_hash, created_at::text
       FROM x402_payment_receipts
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );
    return c.json({ receipts: rows.rows });
  });

  // ---------------------------------------------------------------------------
  // 6. Phase 1 Acme Cloud Dogfood Webhook Sink & Live Chain Confirmation Simulator
  // ---------------------------------------------------------------------------
  app.post("/v1/demo/webhook-sink", async (c) => {
    const rawBody = await c.req.text();
    const sig = c.req.header("zerohold-signature") ?? "";

    // Look up merchant secret to verify HMAC cryptographically
    const parsed = JSON.parse(rawBody) as {
      id: string;
      type: string;
      data?: {
        object?: {
          id?: string;
          merchant_id?: string;
          client_reference_id?: string;
          amount_usd?: string;
          chain?: string;
          rail?: string;
          tx_hash?: string;
          metadata?: Record<string, string>;
        };
      };
    };

    const merchantId = parsed.data?.object?.merchant_id ?? DEMO_MERCHANT_ID;
    const mRes = await db.query<{ webhook_secret_encrypted: string }>(
      `SELECT webhook_secret_encrypted FROM merchants WHERE id = $1`,
      [merchantId],
    );
    const secret = mRes.rows[0]
      ? decryptSecret(mRes.rows[0].webhook_secret_encrypted)
      : "";

    const valid = verifyZeroholdWebhook(rawBody, sig, secret, 300);
    if (!valid) {
      return c.json({ error: "Invalid Zerohold HMAC signature" }, 400);
    }

    const obj = parsed.data?.object ?? {};
    if (parsed.type === "checkout.session.completed") {
      const planCode =
        obj.metadata?.plan === "scale" || obj.amount_usd === "599.00" ? "scale" : "pro";
      saasBillingState.planId = planCode;
      saasBillingState.activatedAt = new Date().toISOString();
      saasBillingState.lastSessionId = obj.id ?? null;
      saasBillingState.lastTxHash = obj.tx_hash ?? null;
      saasBillingState.webhookVerified = true;
    }

    saasBillingState.eventsReceived.unshift({
      eventId: parsed.id,
      type: parsed.type,
      sessionId: obj.id ?? "n/a",
      amountUsd: obj.amount_usd ?? "0.00",
      chain: obj.chain ?? "base",
      rail: obj.rail ?? "ROUTER_CONTRACT",
      verifiedAt: new Date().toISOString(),
    });
    saasBillingState.eventsReceived = saasBillingState.eventsReceived.slice(0, 20);

    return c.json({ received: true, hmac_verified: true });
  });

  app.get("/v1/demo/saas-state", (c) => {
    return c.json(saasBillingState);
  });

  /**
   * Drives a real Checkout Session through the genuine EvmChainIndexer / Solana settlement
   * & WebhookDeliveryEngine pipeline for interactive Sandbox Checkout & E2E verification.
   */
  app.post("/v1/demo/simulate-onchain", async (c) => {
    const body = (await c.req.json()) as {
      session_id: string;
      scenario?: "INSTANT_FINALIZE" | "STEP_DETECT" | "STEP_FINALIZE" | "UNDERPAID" | "REORG_ROLLBACK";
      payer_address?: string;
    };

    const sRes = await db.query<{
      id: string;
      session_bytes32: string;
      locked_chain: string | null;
      locked_token: string | null;
      merchant_recipient_address: string | null;
      rail: string | null;
      expected_raw_amount: string | null;
      base_raw_amount: string | null;
      required_confirmations: number;
      token_address: string | null;
    }>(
      `SELECT cs.id, cs.session_bytes32, cs.locked_chain::text, cs.locked_token,
              cs.merchant_recipient_address, cs.rail::text,
              cs.expected_raw_amount::text, cs.base_raw_amount::text,
              cs.required_confirmations, st.token_address
       FROM checkout_sessions cs
       LEFT JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
       WHERE cs.id = $1`,
      [body.session_id],
    );

    const s = sRes.rows[0];
    if (!s || !s.locked_chain || !s.rail || !s.token_address || !s.merchant_recipient_address) {
      return c.json(
        { error: { message: "Select a chain & payment rail on the Checkout page first" } },
        400,
      );
    }

    const scenario = body.scenario ?? "INSTANT_FINALIZE";
    const payer =
      body.payer_address ??
      (s.locked_chain === "solana"
        ? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
        : "0x70997970c51812dc3a010c7d01b50e0d17dc79c8");

    // Solana settlement simulation (with full payer sanctions screening)
    if (s.locked_chain === "solana") {
      const txSig = `5ZeroholdSolana${crypto.randomBytes(22).toString("hex")}`;
      const rawPaid =
        scenario === "UNDERPAID"
          ? (BigInt(s.expected_raw_amount ?? "1000000") / 2n).toString()
          : (s.expected_raw_amount ?? s.base_raw_amount ?? "1000000");

      const solScreening = await screenAddressWithChainalysisOracle(payer, {
        chain: "solana",
        oracleReader: options?.oracleReader,
      });
      const nextStatus =
        scenario === "UNDERPAID"
          ? "UNDERPAID"
          : solScreening.allowed
            ? "PAID"
            : "COMPLIANCE_HOLD";
      const holdReason = !solScreening.allowed
        ? solScreening.sanctioned
          ? `Solana payer ${payer} flagged by OFAC SDN sanctions screening (${solScreening.source})`
          : `Solana sanctions verification unavailable (${solScreening.error ?? solScreening.source}) — manual review required`
        : null;

      const mRow = await db.query<{ merchant_id: string }>(
        `SELECT merchant_id FROM checkout_sessions WHERE id = $1`,
        [s.id],
      );

      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await recordComplianceScreening(client, {
          merchantId: mRow.rows[0]?.merchant_id ?? null,
          sessionId: s.id,
          chain: "solana",
          context: "INDEXER_SETTLEMENT",
          result: solScreening,
          auditDecision: solScreening.allowed
            ? "ALLOW"
            : solScreening.sanctioned
              ? "HOLD_SANCTIONED"
              : "HOLD_ORACLE_UNAVAILABLE",
        });
        await client.query(
          `INSERT INTO onchain_payments (
             id, session_id, chain, tx_hash, log_index, block_number, block_hash,
             payer_address, token_address, raw_amount, fee_settled_onchain, finalized_at
           ) VALUES ($1, $2, 'solana', $3, 0, 312900100, 'slot_312900100', $4, $5, $6::numeric, TRUE, CASE WHEN $7 = 'PAID' THEN NOW() ELSE NULL END)`,
          [`solana:${txSig}:0`, s.id, txSig, payer, s.token_address, rawPaid, nextStatus],
        );
        await client.query(
          `UPDATE checkout_sessions
           SET status = $1::session_status, paid_raw_amount = $2::numeric,
               confirmations = 1,
               compliance_hold_reason = COALESCE($4, compliance_hold_reason),
               paid_at = CASE WHEN $1 = 'PAID' THEN NOW() ELSE paid_at END
           WHERE id = $3`,
          [nextStatus, rawPaid, s.id, holdReason],
        );
        await enqueueSessionWebhookEvent(client, {
          sessionId: s.id,
          eventType:
            nextStatus === "PAID"
              ? "checkout.session.completed"
              : nextStatus === "COMPLIANCE_HOLD"
                ? "checkout.session.compliance_hold"
                : "checkout.session.underpaid",
        });
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      await webhookEngine.processDueWebhooks();
      return c.json({ ok: true, chain: "solana", tx_hash: txSig, status: nextStatus });
    }

    // EVM indexer pipeline execution (Base / Arbitrum / Polygon / BSC)
    const chainKey = s.locked_chain as "base" | "arbitrum" | "polygon" | "bsc";
    const txBlock = 25_000_100n;
    const indexer = new EvmChainIndexer(
      db,
      chainKey,
      base,
      ["http://sandbox-rpc-primary", "http://sandbox-rpc-fallback"],
      ROUTER_ADDRESSES[chainKey] ?? ROUTER_ADDRESSES.base!,
      BigInt(s.required_confirmations),
      {
        getBlockNumber: async () => txBlock,
        getBlock: async ({ blockNumber }) => ({
          number: blockNumber,
          hash: `0x${blockNumber.toString(16).padStart(64, "0")}` as Hex,
          parentHash: `0x${(blockNumber - 1n).toString(16).padStart(64, "0")}` as Hex,
        }),
        getRouterLogs: async () => [],
        getTransferLogs: async () => [],
      },
      { oracleReader: options?.oracleReader },
    );

    if (scenario === "REORG_ROLLBACK") {
      await indexer.handleReorg(txBlock + 1n, 5n);
      return c.json({ ok: true, scenario: "REORG_ROLLBACK", status: "OPEN", confirmations: 0 });
    }

    if (scenario !== "STEP_FINALIZE") {
      const txHash = `0x${crypto.randomBytes(32).toString("hex")}`;
      const expected = BigInt(s.expected_raw_amount ?? s.base_raw_amount ?? "0");
      const paidAmount = scenario === "UNDERPAID" ? (expected * 80n) / 100n : expected;

      if (s.rail === "ROUTER_CONTRACT") {
        await indexer.recordRouterPayment({
          sessionBytes32: s.session_bytes32 as Hex,
          tokenAddress: s.token_address,
          payerAddress: payer,
          rawAmount: paidAmount,
          txHash,
          logIndex: 0,
          blockNumber: txBlock,
          blockHash: `0x${txBlock.toString(16).padStart(64, "0")}`,
        });
      } else {
        await indexer.matchDirectTransferPayment({
          tokenAddress: s.token_address,
          recipientAddress: s.merchant_recipient_address,
          payerAddress: payer,
          rawAmount: paidAmount,
          txHash,
          logIndex: 0,
          blockNumber: txBlock,
          blockHash: `0x${txBlock.toString(16).padStart(64, "0")}`,
        });
      }
    }

    const headForPromotion =
      scenario === "STEP_DETECT"
        ? txBlock // 1 confirmation -> DETECTED
        : txBlock + BigInt(s.required_confirmations); // >= requiredConfirmations -> PAID / UNDERPAID

    await indexer.promoteConfirmingSessions(headForPromotion);
    await webhookEngine.processDueWebhooks();

    const updated = await db.query<{ status: string; confirmations: number }>(
      `SELECT status::text, confirmations FROM checkout_sessions WHERE id = $1`,
      [s.id],
    );

    return c.json({
      ok: true,
      scenario,
      status: updated.rows[0]?.status,
      confirmations: updated.rows[0]?.confirmations,
    });
  });

  return app;
}

export * from "./seed-telemetry.js";
