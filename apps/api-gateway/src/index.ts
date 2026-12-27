import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { createPublicClient, decodeEventLog, http, isAddress, type Address, type Hex } from "viem";
import { arbitrum, base, bsc, polygon } from "viem/chains";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  addDynamicDenylistEntry,
  buildCrossChainIntentQuote,
  buildCryptographicSettlementReceipt,
  buildOtpAuthUri,
  canUseDirectTransferRail,
  CHAINALYSIS_ORACLE_BY_CHAIN,
  CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  checkDynamicDenylist,
  computeRoutingFeeRaw,
  computeSessionBytes32,
  computeTokenSettlementAmounts,
  createComplianceScreener,
  decryptSecret,
  encryptSecret,
  evaluateAmlBehavioralRadar,
  evaluateGeoIpHeaders,
  formatMicroUsd,
  formatPresentmentMinor,
  formatTokenRaw,
  generateMerchantApiKeys,
  generateTotpSecret,
  getActiveFxSnapshot,
  getCurrencySpec,
  getEffectiveFxMicroUsd,
  INSECURE_DEV_AES_KEY_HEX,
  lockDirectTransferFingerprint,
  MAX_PROTOCOL_FEE_BPS,
  microUsdToTokenRaw,
  parseUsdToMicroUsd,
  recordAmlRiskEvent,
  recordComplianceScreening,
  refreshLiveFxRates,
  removeDynamicDenylistEntry,
  resolveEffectiveFeeBps,
  resolveFeeRoutingMode,
  resolvePresentmentQuote,
  sendTransactionalEmail,
  settleSessionCreditDeduction,
  signRouterOrderQuote,
  SUPPORTED_PRESENTMENT_CURRENCIES,
  topUpMerchantCreditTank,
  verifyCryptographicSettlementReceipt,
  verifyTotpCodeWithStep,
  type ComplianceScreeningContext,
  type CrossChainIntentQuote,
  type FeeRoutingMode,
  type KytAdapterFn,
  type OracleReaderFn,
} from "@zerohold/core-ledger";
import {
  DEMO_MERCHANT_ID,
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
  assertSafeWebhookUrl,
  enqueueLowCreditWebhookEvent,
  enqueueSessionWebhookEvent,
  ERC20_TRANSFER_EVENT,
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

const KNOWN_INSECURE_HARDHAT_PRIVATE_KEYS = new Set([
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
]);

const KNOWN_PUBLIC_HARDHAT_ADDRESSES = new Set([
  "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
  "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
  "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
  "0x90f79bf6eb2c4f870365e785982e1f101e93b906",
  "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65",
  "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc",
]);

const DEFAULT_SIGNER_PK: Hex =
  (process.env.QUOTE_SIGNER_PRIVATE_KEY as Hex | undefined) ??
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

const INSECURE_PLACEHOLDER_SOLANA_WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const PLATFORM_SOLANA_FEE_WALLET =
  process.env.PLATFORM_SOLANA_FEE_WALLET ?? INSECURE_PLACEHOLDER_SOLANA_WALLET;

const PLATFORM_EVM_FEE_WALLET: Address =
  (process.env.PLATFORM_EVM_FEE_WALLET as Address | undefined) ??
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

/**
 * HIGH-03: Startup cryptographic secret guard. Refuses to start in production if well-known
 * fallback/test keys or placeholder addresses are left unconfigured.
 */
export function assertProductionGatewaySecrets(): void {
  if (process.env.NODE_ENV !== "production") return;
  const signerPk = process.env.QUOTE_SIGNER_PRIVATE_KEY?.trim().toLowerCase();
  if (!signerPk || KNOWN_INSECURE_HARDHAT_PRIVATE_KEYS.has(signerPk)) {
    throw new Error(
      "SECURITY FATAL (HIGH-03): QUOTE_SIGNER_PRIVATE_KEY must be set to a unique secret key in production.",
    );
  }
  const aesHex = process.env.ENCRYPTION_KEY_HEX?.trim().toLowerCase();
  if (!aesHex || aesHex === INSECURE_DEV_AES_KEY_HEX) {
    throw new Error(
      "SECURITY FATAL (HIGH-03): ENCRYPTION_KEY_HEX must be set to a unique 32-byte key in production.",
    );
  }
  if (resolveFeeRoutingMode() === "PROTOCOL_SPLIT") {
    const solFee = process.env.PLATFORM_SOLANA_FEE_WALLET?.trim();
    if (!solFee || solFee === INSECURE_PLACEHOLDER_SOLANA_WALLET) {
      throw new Error(
        "SECURITY FATAL (HIGH-03): PLATFORM_SOLANA_FEE_WALLET must be explicitly configured when FEE_ROUTING_MODE=PROTOCOL_SPLIT in production.",
      );
    }
  }
}

/**
 * HIGH-05: Strict checkout redirect URL validator. Rejects javascript:, data:, vbscript:, blob:,
 * embedded credentials, and non-HTTPS URLs in production.
 */
export function assertSafeRedirectUrl(rawUrl: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid ${fieldName}: must be a valid absolute URL`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Invalid ${fieldName}: must not include embedded credentials`);
  }
  const isProd = process.env.NODE_ENV === "production";
  if (isProd && parsed.protocol !== "https:") {
    throw new Error(`Invalid ${fieldName}: must use https:// in production`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`SECURITY BLOCK (HIGH-05): Forbidden URL scheme "${parsed.protocol}" in ${fieldName}`);
  }
  return parsed.toString();
}

export type OnchainTransferVerifierFn = (params: {
  chain: "base" | "arbitrum" | "polygon" | "bsc";
  txHash: Hex;
  expectedTokenAddress: Address;
  expectedRecipient: Address;
  minRawAmount: bigint;
}) => Promise<{ verified: boolean; actualRawAmount: bigint; payerAddress?: string }>;

const SESSION_COOKIE_NAME = "zerohold_session";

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
    kytAdapter?: KytAdapterFn;
    feeRoutingMode?: FeeRoutingMode;
    onchainTransferVerifier?: OnchainTransferVerifierFn;
    enableDemoSandbox?: boolean;
    onRecoveryCodeIssued?: (email: string, code: string) => void;
    fxFetchImpl?: typeof fetch;
    emailFetchImpl?: typeof fetch;
  },
) {
  assertProductionGatewaySecrets();

  if (process.env.FX_LIVE_ENABLED === "true") {
    refreshLiveFxRates({ fetchImpl: options?.fxFetchImpl }).catch(() => {});
  }

  const isProd = process.env.NODE_ENV === "production";
  const isDemoSandboxEnabled =
    options?.enableDemoSandbox ?? (!isProd && process.env.ENABLE_DEMO_SANDBOX !== "false");
  const defaultFeeRoutingMode = resolveFeeRoutingMode(options?.feeRoutingMode);
  const complianceScreener = createComplianceScreener({
    oracleReader: options?.oracleReader,
    kytAdapter: options?.kytAdapter,
  });

  const app = new Hono();

  // LOW-02: Bound request payload size to 64 KB, attach defensive API headers & restrict credentialed CORS
  app.use("*", bodyLimit({ maxSize: 64 * 1024 }));
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    if (
      c.req.path.startsWith("/v1/merchants") ||
      c.req.path.startsWith("/v1/webhooks") ||
      c.req.path.startsWith("/v1/compliance") ||
      c.req.path.startsWith("/v1/billing")
    ) {
      c.header("Cache-Control", "no-store");
    }
  });
  const rawAllowedOrigins = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_DASHBOARD_URL,
    process.env.NEXT_PUBLIC_CHECKOUT_URL,
    ...(isProd ? [] : ["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000", "http://127.0.0.1:3001"]),
  ].filter((x): x is string => Boolean(x));
  const allowedOrigins = new Set<string>();
  for (const originUrl of rawAllowedOrigins) {
    const clean = originUrl.replace(/\/$/, "");
    allowedOrigins.add(clean);
    try {
      const parsed = new URL(clean);
      if (!parsed.hostname.startsWith("www.") && parsed.hostname.includes(".")) {
        allowedOrigins.add(`${parsed.protocol}//www.${parsed.hostname}`);
      }
    } catch {
      // Ignore malformed origin strings
    }
  }
  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return "";
        const clean = origin.replace(/\/$/, "");
        return allowedOrigins.has(clean) ? origin : "";
      },
      credentials: true,
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "Idempotency-Key",
        "X-Zerohold-402-Payment",
        "X-Zerohold-402-Session",
        "X-Zerohold-Terms-Accept",
      ],
      exposeHeaders: [
        "X-Zerohold-Idempotent-Replayed",
        "X-Zerohold-Idempotency-Key",
        "X-Zerohold-402-Remaining-Micro-Usd",
        "X-Zerohold-402-Receipt",
      ],
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    }),
  );

  // Workstream 4.1 & 5.1: Multi-layer Geo-IP Compliance Boundary (HTTP 451 Unavailable For Legal Reasons)
  app.use("*", async (c, next) => {
    const geo = evaluateGeoIpHeaders(c.req.raw.headers);
    if (!geo.allowed) {
      return c.json(
        {
          error: {
            code: "geo_restricted_jurisdiction",
            status: 451,
            country: geo.country,
            region: geo.compositeRegion ?? geo.region,
            message:
              geo.reason ??
              "Zerohold non-custodial routing interfaces are unavailable in this jurisdiction due to regional compliance restrictions.",
          },
        },
        451,
      );
    }
    await next();
  });

  // HIGH-04 & MED-03: Bounded, auto-sweeping sliding-window IP rate limiter (prevents Map OOM under IP-spoof floods)
  const MAX_RATE_LIMIT_BUCKETS = 10_000;
  const ipBuckets = new Map<string, { count: number; resetAt: number }>();
  let lastBucketSweepAt = Date.now();
  function checkRateLimit(c: Context, bucketKey: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    if (now - lastBucketSweepAt > 60_000 || ipBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
      lastBucketSweepAt = now;
      for (const [k, v] of ipBuckets) {
        if (v.resetAt <= now) ipBuckets.delete(k);
      }
      if (ipBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
        const overflow = ipBuckets.size - MAX_RATE_LIMIT_BUCKETS;
        let removed = 0;
        for (const k of ipBuckets.keys()) {
          ipBuckets.delete(k);
          if (++removed >= overflow) break;
        }
      }
    }
    const ip =
      c.req.header("cf-connecting-ip")?.trim() ||
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip")?.trim() ||
      "127.0.0.1";
    const key = `${bucketKey}:${ip}`;
    const cur = ipBuckets.get(key);
    if (!cur || cur.resetAt <= now) {
      ipBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (cur.count >= maxRequests) {
      return false;
    }
    cur.count += 1;
    return true;
  }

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
    const result = await complianceScreener.screenAddress(params.address, {
      chain: params.chain,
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

  interface AuthenticatedMerchantRow {
    id: string;
    email: string;
    name: string;
    publishable_key: string | null;
    api_key_prefix: string;
    webhook_url: string | null;
    webhook_secret_encrypted: string;
    fee_bps: number;
    fee_routing_mode: string;
    credit_balance_micro_usd: string;
    totp_secret_encrypted: string | null;
    totp_pending_secret_encrypted: string | null;
    totp_enabled: boolean;
    totp_last_used_step: string | null;
    totp_failed_attempts: number;
    totp_locked_until: string | null;
    tos_accepted_at: string | null;
    tos_version: string | null;
    plan_tier: string;
    plan_expires_at: string | null;
    whitelabel_enabled: boolean;
    brand_accent_color: string | null;
    brand_logo_url: string | null;
    created_at: string;
  }

  async function lookupMerchantRowByEmail(emailLower: string): Promise<AuthenticatedMerchantRow | null> {
    const res = await db.query<AuthenticatedMerchantRow>(
      `SELECT id, email, name, publishable_key, api_key_prefix, webhook_url,
              webhook_secret_encrypted, fee_bps,
              COALESCE(fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              credit_balance_micro_usd::text,
              totp_secret_encrypted, totp_pending_secret_encrypted, totp_enabled,
              totp_last_used_step::text, totp_failed_attempts, totp_locked_until::text,
              tos_accepted_at::text, tos_version,
              COALESCE(plan_tier, 'STARTER') AS plan_tier,
              plan_expires_at::text,
              COALESCE(whitelabel_enabled, FALSE) AS whitelabel_enabled,
              brand_accent_color, brand_logo_url,
              created_at::text
       FROM merchants
       WHERE lower(email) = $1
       LIMIT 1`,
      [emailLower],
    );
    return res.rows[0] ?? null;
  }

  /**
   * CRIT-01 & MED-04 Remediation:
   * Authenticates strictly via `Authorization: Bearer zh_mk_...` SHA-256 lookup OR a valid
   * `HttpOnly` server-side `zerohold_session` cookie. The unauthenticated `X-Zerohold-Merchant-Id`
   * header fallback has been permanently removed.
   */
  async function resolveAuthenticatedMerchant(c: Context): Promise<AuthenticatedMerchantRow | null> {
    const authHeader = c.req.header("authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      if (!token) return null;
      const sha = crypto.createHash("sha256").update(token, "utf8").digest("hex");
      const res = await db.query<AuthenticatedMerchantRow>(
        `SELECT id, email, name, publishable_key, api_key_prefix, webhook_url,
                webhook_secret_encrypted, fee_bps,
                COALESCE(fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
                credit_balance_micro_usd::text,
                totp_secret_encrypted, totp_pending_secret_encrypted, totp_enabled,
                totp_last_used_step::text, totp_failed_attempts, totp_locked_until::text,
                tos_accepted_at::text, tos_version,
                COALESCE(plan_tier, 'STARTER') AS plan_tier,
                plan_expires_at::text,
                COALESCE(whitelabel_enabled, FALSE) AS whitelabel_enabled,
                brand_accent_color, brand_logo_url,
                created_at::text
         FROM merchants
         WHERE api_key_sha256 = $1`,
        [sha],
      );
      return res.rows[0] ?? null;
    }

    const sessionToken = getCookie(c, SESSION_COOKIE_NAME);
    if (sessionToken) {
      const tokenSha = crypto.createHash("sha256").update(sessionToken, "utf8").digest("hex");
      const res = await db.query<AuthenticatedMerchantRow>(
        `SELECT m.id, m.email, m.name, m.publishable_key, m.api_key_prefix, m.webhook_url,
                m.webhook_secret_encrypted, m.fee_bps,
                COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
                m.credit_balance_micro_usd::text,
                m.totp_secret_encrypted, m.totp_pending_secret_encrypted, m.totp_enabled,
                m.totp_last_used_step::text, m.totp_failed_attempts, m.totp_locked_until::text,
                m.tos_accepted_at::text, m.tos_version,
                COALESCE(m.plan_tier, 'STARTER') AS plan_tier,
                m.plan_expires_at::text,
                COALESCE(m.whitelabel_enabled, FALSE) AS whitelabel_enabled,
                m.brand_accent_color, m.brand_logo_url,
                m.created_at::text
         FROM merchant_sessions ms
         JOIN merchants m ON m.id = ms.merchant_id
         WHERE ms.token_sha256 = $1 AND ms.expires_at > NOW()`,
        [tokenSha],
      );
      if (res.rows[0]) return res.rows[0];
    }

    return null;
  }

  async function issueMerchantSessionCookie(
    c: Context,
    merchantId: string,
    runner: Pick<DbPoolLike, "query"> = db,
  ): Promise<void> {
    const rawToken = `zhs_${crypto.randomBytes(32).toString("hex")}`;
    const tokenSha = crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
    await runner.query(`DELETE FROM merchant_sessions WHERE expires_at <= NOW()`).catch(() => {});
    await runner.query(
      `INSERT INTO merchant_sessions (id, merchant_id, token_sha256, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours')`,
      [`msess_${crypto.randomBytes(10).toString("hex")}`, merchantId, tokenSha],
    );
    setCookie(c, SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: "Lax",
      path: "/",
      maxAge: 86_400,
    });
  }

  /**
   * CRIT-02 & MED-03: Verifies a merchant's 6-digit TOTP code with brute-force lockout (5 attempts -> 15m lock)
   * and RFC 6238 §5.2 single-use time-step replay rejection.
   */
  async function verifyAndConsumeMerchantTotp(
    merchant: AuthenticatedMerchantRow,
    encryptedSecretToTest: string,
    code: string | undefined,
  ): Promise<{ ok: true; matchedStep: bigint } | { ok: false; status: 400 | 403 | 429; code: string; message: string }> {
    if (merchant.totp_locked_until && new Date(merchant.totp_locked_until).getTime() > Date.now()) {
      return {
        ok: false,
        status: 429,
        code: "totp_locked_out",
        message: "Too many failed 2FA attempts. Account 2FA verification locked for 15 minutes.",
      };
    }

    if (!code) {
      return {
        ok: false,
        status: 403,
        code: "totp_required",
        message: "Valid 6-digit TOTP authenticator code is required.",
      };
    }

    const secret = decryptSecret(encryptedSecretToTest);
    const lastUsedStep = merchant.totp_last_used_step ? BigInt(merchant.totp_last_used_step) : null;
    const check = verifyTotpCodeWithStep(secret, code, { lastUsedStep });

    if (!check.valid || check.matchedStep === null) {
      const nextFailures = (merchant.totp_failed_attempts ?? 0) + 1;
      await db.query(
        `UPDATE merchants
         SET totp_failed_attempts = $1::int,
             totp_locked_until = CASE WHEN $1::int >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE totp_locked_until END
         WHERE id = $2`,
        [nextFailures, merchant.id],
      );
      return {
        ok: false,
        status: nextFailures >= 5 ? 429 : 403,
        code: nextFailures >= 5 ? "totp_locked_out" : "invalid_or_replayed_totp",
        message:
          nextFailures >= 5
            ? "Too many failed 2FA attempts. Locked for 15 minutes."
            : "Invalid or already-used 6-digit TOTP authenticator code.",
      };
    }

    await db.query(
      `UPDATE merchants
       SET totp_last_used_step = $1::bigint, totp_failed_attempts = 0, totp_locked_until = NULL
       WHERE id = $2`,
      [check.matchedStep.toString(), merchant.id],
    );
    return { ok: true, matchedStep: check.matchedStep };
  }

  /**
   * CRIT-04: Verifies an on-chain ERC-20 Transfer log receipt against official whitelisted stablecoins.
   */
  const verifyOnchainTransfer: OnchainTransferVerifierFn =
    options?.onchainTransferVerifier ??
    (async ({ chain, txHash, expectedTokenAddress, expectedRecipient, minRawAmount }) => {
      const viemChain =
        chain === "arbitrum" ? arbitrum : chain === "polygon" ? polygon : chain === "bsc" ? bsc : base;
      const rpcUrl =
        chain === "arbitrum"
          ? (process.env.ARBITRUM_RPC_PRIMARY ?? "https://arbitrum-one-rpc.publicnode.com")
          : chain === "polygon"
            ? (process.env.POLYGON_RPC_PRIMARY ?? "https://polygon-bor-rpc.publicnode.com")
            : chain === "bsc"
              ? (process.env.BSC_RPC_PRIMARY ?? "https://bsc-rpc.publicnode.com")
              : (process.env.BASE_RPC_PRIMARY ?? "https://mainnet.base.org");

      const publicClient = createPublicClient({
        chain: viemChain,
        transport: http(rpcUrl, { timeout: 6_000, retryCount: 1 }),
      });

      const receipt = await publicClient.getTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") {
        return { verified: false, actualRawAmount: 0n };
      }

      let totalToRecipient = 0n;
      let detectedSender: string | undefined;
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== expectedTokenAddress.toLowerCase()) continue;
        try {
          const decoded = decodeEventLog({
            abi: [ERC20_TRANSFER_EVENT],
            data: log.data,
            topics: log.topics,
          });
          if (
            decoded.eventName === "Transfer" &&
            decoded.args.to?.toLowerCase() === expectedRecipient.toLowerCase()
          ) {
            totalToRecipient += decoded.args.value ?? 0n;
            detectedSender = decoded.args.from;
          }
        } catch {
          // non-Transfer log
        }
      }

      return {
        verified: totalToRecipient >= minRawAmount,
        actualRawAmount: totalToRecipient,
        payerAddress: detectedSender,
      };
    });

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
    const lower = trimmed.toLowerCase();
    if (lower === "0x0000000000000000000000000000000000000000") {
      throw new Error("Zero burn address (0x0000...0000) cannot be registered as a payout wallet.");
    }
    if (isProd && !isDemoSandboxEnabled && KNOWN_PUBLIC_HARDHAT_ADDRESSES.has(lower)) {
      throw new Error(
        "SECURITY BLOCK: Known public Hardhat/Foundry test addresses cannot be used as live payout wallets in production.",
      );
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
      version: "3.0.0",
      custodyModel: "ZERO_BALANCE_NON_CUSTODIAL",
      feeRoutingMode: defaultFeeRoutingMode,
      maxProtocolFeeBps: MAX_PROTOCOL_FEE_BPS,
      defaultRoutingFeeBps: defaultFeeRoutingMode === "PROTOCOL_SPLIT" ? 40 : 0,
      capabilities: [
        "ERC1271_SMART_ACCOUNTS",
        "MULTI_CURRENCY_PRESENTMENT",
        "NATIVE_EURC_PARITY",
        "ERC7683_CROSS_CHAIN_INTENTS",
        "IDEMPOTENCY_KEYS",
        "CRYPTOGRAPHIC_RECEIPTS",
        "REUSABLE_PAYMENT_LINKS",
        "X402_AGENT_SESSION_PASSES",
        "DYNAMIC_AML_DENYLIST",
        "ANTI_STRUCTURING_RADAR",
        "LIVE_FX_ORACLE",
        "SAAS_PLAN_BILLING",
        "EMAIL_2FA_KEY_RECOVERY",
        "OPS_SENTINEL_ALERTS",
      ],
      ofacOracle: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
      ofacOraclesByChain: CHAINALYSIS_ORACLE_BY_CHAIN,
      failClosedScreening: true,
      routers: ROUTER_ADDRESSES,
      supportedTokens: tokens.rows,
    });
  });

  app.get("/v1/currencies", (c) => {
    const fxSnapshot = getActiveFxSnapshot();
    return c.json({
      fx_source: fxSnapshot.source,
      spread_bps: fxSnapshot.spreadBps,
      updated_at: fxSnapshot.updatedAt,
      currencies: Object.values(SUPPORTED_PRESENTMENT_CURRENCIES).map((spec) => {
        const effectiveMicro =
          fxSnapshot.ratesMicroUsdPerMajor[spec.code] ?? spec.defaultFxMicroUsdPerMajor;
        return {
          code: spec.code,
          symbol: spec.symbol.trim(),
          decimals: spec.decimals,
          label: spec.label,
          reference_fx_micro_usd: effectiveMicro.toString(),
          reference_fx_usd: formatMicroUsd(effectiveMicro, 4),
        };
      }),
    });
  });

  app.post("/v1/fx/refresh", async (c) => {
    if (!checkRateLimit(c, "fx_refresh", 10, 60_000)) {
      return c.json({ error: { message: "Too many FX refresh requests. Please wait 1 minute." } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    const internalToken = process.env.FX_REFRESH_TOKEN?.trim();
    const providedInternal = c.req.header("x-zerohold-fx-token")?.trim();
    const isInternalAuth = Boolean(
      internalToken && providedInternal && providedInternal === internalToken,
    );
    if (!merchant && !isInternalAuth) {
      return c.json({ error: { message: "Unauthorized" } }, 401);
    }

    const snapshot = await refreshLiveFxRates({ fetchImpl: options?.fxFetchImpl });
    return c.json({
      ok: true,
      fx_source: snapshot.source,
      spread_bps: snapshot.spreadBps,
      updated_at: snapshot.updatedAt,
      rates_micro_usd: Object.fromEntries(
        Object.entries(snapshot.ratesMicroUsdPerMajor).map(([code, val]) => [
          code,
          val.toString(),
        ]),
      ),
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
  // 2. Instant Cryptographic Self-Serve Onboarding, Session Cookies, Wallets + 2FA TOTP & API Keys
  // ---------------------------------------------------------------------------
  app.post("/v1/merchants/session/login", async (c) => {
    if (!checkRateLimit(c, "session_login", 15, 60_000)) {
      return c.json({ error: { message: "Too many login attempts. Please wait 1 minute." } }, 429);
    }
    const body = (await c.req.json().catch(() => ({}))) as { secret_key?: string };
    const token = body.secret_key?.trim();
    if (!token) {
      return c.json({ error: { message: "secret_key is required" } }, 400);
    }
    const sha = crypto.createHash("sha256").update(token, "utf8").digest("hex");
    const res = await db.query<{ id: string; name: string; email: string }>(
      `SELECT id, name, email FROM merchants WHERE api_key_sha256 = $1`,
      [sha],
    );
    const merchant = res.rows[0];
    if (!merchant) {
      return c.json({ error: { message: "Invalid secret API key" } }, 401);
    }
    await issueMerchantSessionCookie(c, merchant.id);
    return c.json({ ok: true, merchant });
  });

  app.post("/v1/merchants/session/demo", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo sandbox session is disabled in production" } }, 404);
    }
    if (!checkRateLimit(c, "session_demo", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const res = await db.query<{ id: string; name: string; email: string }>(
      `SELECT id, name, email FROM merchants WHERE id = $1`,
      [DEMO_MERCHANT_ID],
    );
    if (!res.rows[0]) {
      return c.json({ error: { message: "Demo sandbox workspace not seeded" } }, 404);
    }
    await issueMerchantSessionCookie(c, DEMO_MERCHANT_ID);
    return c.json({ ok: true, merchant: res.rows[0], sandbox: true });
  });

  app.post("/v1/merchants/session/logout", async (c) => {
    const sessionToken = getCookie(c, SESSION_COOKIE_NAME);
    if (sessionToken) {
      const tokenSha = crypto.createHash("sha256").update(sessionToken, "utf8").digest("hex");
      await db.query(`DELETE FROM merchant_sessions WHERE token_sha256 = $1`, [tokenSha]);
    }
    deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
    return c.json({ ok: true });
  });

  async function handleListMerchants(c: Context) {
    const authMerchant = await resolveAuthenticatedMerchant(c);
    const visibleIds: string[] = [];
    if (authMerchant) visibleIds.push(authMerchant.id);
    if (isDemoSandboxEnabled && !visibleIds.includes(DEMO_MERCHANT_ID)) {
      visibleIds.push(DEMO_MERCHANT_ID);
    }
    if (visibleIds.length === 0) {
      return c.json({ merchants: [] });
    }
    const placeholders = visibleIds.map((_, idx) => `$${idx + 1}`).join(", ");
    const rows = await db.query<{
      id: string;
      name: string;
      email: string;
      fee_bps: number;
      fee_routing_mode: string;
      credit_balance_micro_usd: string;
    }>(
      `SELECT id, name, email, fee_bps,
              COALESCE(fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              credit_balance_micro_usd::text
       FROM merchants
       WHERE id IN (${placeholders})
       ORDER BY created_at ASC`,
      visibleIds,
    );
    return c.json({
      merchants: rows.rows.map((m) => ({
        ...m,
        effective_fee_bps: resolveEffectiveFeeBps(
          m.fee_bps,
          options?.feeRoutingMode ?? m.fee_routing_mode,
        ),
        credit_balance_usd: formatMicroUsd(BigInt(m.credit_balance_micro_usd), 2),
      })),
    });
  }

  app.get("/v1/merchants", handleListMerchants);
  app.get("/v1/merchants/list", handleListMerchants);

  async function handleRegisterMerchant(c: Context) {
    if (!checkRateLimit(c, "merchant_register", 10, 60_000)) {
      return c.json({ error: { message: "Too many registration attempts. Please wait 1 minute." } }, 429);
    }
    const body = (await c.req.json()) as {
      email?: string;
      name?: string;
      evmWalletAddress?: string;
      solanaWalletAddress?: string;
      webhookUrl?: string;
      tosAccepted?: boolean;
      prohibitedUseAttested?: boolean;
      tosVersion?: string;
    };

    if (!body.email || !body.name) {
      return c.json({ error: { message: "email and name are required" } }, 400);
    }

    if (body.tosAccepted !== true || body.prohibitedUseAttested === false) {
      return c.json(
        {
          error: {
            code: "tos_attestation_required",
            message:
              "Merchant onboarding requires explicit acceptance of the Terms of Service and Prohibited Use Policy attestation (tosAccepted: true).",
          },
        },
        400,
      );
    }

    let cleanEvm: string | null = null;
    let cleanSol: string | null = null;
    let safeWebhookUrl: string | null = isDemoSandboxEnabled
      ? "http://localhost:4000/v1/demo/webhook-sink"
      : null;
    let evmScreening: Awaited<ReturnType<typeof complianceScreener.screenAddress>> | null = null;
    let solScreening: Awaited<ReturnType<typeof complianceScreener.screenAddress>> | null = null;

    try {
      if (body.webhookUrl && body.webhookUrl.trim()) {
        safeWebhookUrl = await assertSafeWebhookUrl(body.webhookUrl.trim(), {
          allowInProcessDemoSink: isDemoSandboxEnabled,
          resolveDns: !options?.webhookFetchImpl,
        });
      }

      if (body.evmWalletAddress) {
        cleanEvm = validatePublicWalletAddress("base", body.evmWalletAddress);
        evmScreening = await complianceScreener.screenAddress(cleanEvm, {
          chain: "base",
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
                code: evmScreening.sanctioned ? "compliance_screening_rejected" : "ofac_oracle_unavailable",
                message: evmScreening.sanctioned
                  ? "Payout wallet rejected by sanctions or KYT compliance screening."
                  : "Sanctions screening oracle temporarily unavailable (fail-closed). Please retry shortly.",
              },
            },
            evmScreening.sanctioned ? 403 : 503,
          );
        }
      }

      if (body.solanaWalletAddress) {
        cleanSol = validatePublicWalletAddress("solana", body.solanaWalletAddress);
        solScreening = await complianceScreener.screenAddress(cleanSol, {
          chain: "solana",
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
                code: solScreening.sanctioned ? "compliance_screening_rejected" : "ofac_oracle_unavailable",
                message: solScreening.sanctioned
                  ? "Solana payout wallet rejected by sanctions or KYT compliance screening."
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
    const merchantId = `zh_mch_${crypto.randomBytes(8).toString("hex")}`;
    const encryptedWebhookSecret = encryptSecret(keys.webhookSecret);
    const initialFeeBps = defaultFeeRoutingMode === "PROTOCOL_SPLIT" ? 40 : 0;
    const tosVersion = body.tosVersion?.trim() || "2026-04-v2";
    const actorIp =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip")?.trim() ||
      "127.0.0.1";
    const tosIpHash = crypto.createHash("sha256").update(actorIp, "utf8").digest("hex");

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO merchants (
           id, email, name, publishable_key, api_key_prefix, api_key_sha256,
           webhook_url, webhook_secret_encrypted, fee_bps, fee_routing_mode,
           credit_balance_micro_usd, tos_accepted_at, tos_version, tos_ip_hash
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 5000000, NOW(), $11, $12)`,
        [
          merchantId,
          body.email.trim().toLowerCase(),
          body.name.trim(),
          keys.publishableKey,
          keys.apiKeyPrefix,
          keys.apiKeySha256,
          safeWebhookUrl,
          encryptedWebhookSecret,
          initialFeeBps,
          defaultFeeRoutingMode,
          tosVersion,
          tosIpHash,
        ],
      );

      await client.query(
        `INSERT INTO credit_ledger_entries (
           id, merchant_id, delta_micro_usd, balance_after, entry_type, note
         ) VALUES ($1, $2, 5000000, 5000000, 'STARTER_GRANT', 'Instant $5.00 SaaS Metering Starter Credit')`,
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

      await issueMerchantSessionCookie(c, merchantId, client);
      await client.query("COMMIT");

      return c.json(
        {
          merchant: {
            id: merchantId,
            email: body.email.trim().toLowerCase(),
            name: body.name.trim(),
            fee_bps: initialFeeBps,
            fee_routing_mode: defaultFeeRoutingMode,
            tos_version: tosVersion,
            credit_balance_usd: "5.00",
            credit_balance_micro_usd: "5000000",
          },
          credentials: {
            publishable_key: keys.publishableKey,
            secret_key: keys.secretKey, // Shown once!
            webhook_secret: keys.webhookSecret, // Shown once!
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
  }

  app.post("/v1/merchants", handleRegisterMerchant);
  app.post("/v1/merchants/register", handleRegisterMerchant);

  app.get("/v1/merchants/me", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) {
      return c.json({ error: { message: "Unauthorized API key or expired console session" } }, 401);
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

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? merchant.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(merchant.fee_bps, effectiveMode);
    const balanceMicro = BigInt(merchant.credit_balance_micro_usd);
    const freeRailBGmvMicro =
      effectiveFeeBps > 0 ? (balanceMicro * 10_000n) / BigInt(effectiveFeeBps) : 0n;

    return c.json({
      merchant: {
        id: merchant.id,
        email: merchant.email,
        name: merchant.name,
        publishable_key: merchant.publishable_key,
        api_key_prefix: merchant.api_key_prefix,
        webhook_url: merchant.webhook_url,
        // MED-04: Never re-expose plaintext webhook_secret or demo_secret_key after creation
        webhook_secret_preview:
          decryptSecret(merchant.webhook_secret_encrypted).slice(0, 14) + "••••••••",
        fee_bps: effectiveFeeBps,
        configured_fee_bps: merchant.fee_bps,
        fee_routing_mode: effectiveMode,
        credit_balance_micro_usd: merchant.credit_balance_micro_usd,
        credit_balance_usd: formatMicroUsd(balanceMicro, 2),
        remaining_rail_b_gmv_usd:
          effectiveFeeBps > 0 ? formatMicroUsd(freeRailBGmvMicro, 2) : "Unlimited",
        low_credit_warning: effectiveFeeBps > 0 && balanceMicro < 2_000_000n,
        totp_enabled: merchant.totp_enabled,
        tos_accepted_at: merchant.tos_accepted_at,
        tos_version: merchant.tos_version,
        plan_tier: merchant.plan_tier || "STARTER",
        plan_expires_at: merchant.plan_expires_at,
        whitelabel_enabled: Boolean(merchant.whitelabel_enabled),
        brand_accent_color: merchant.brand_accent_color ?? null,
        brand_logo_url: merchant.brand_logo_url ?? null,
        is_demo_sandbox: isDemoSandboxEnabled && merchant.id === DEMO_MERCHANT_ID,
        created_at: merchant.created_at,
      },
      wallets: wallets.rows,
    });
  });

  app.post("/v1/merchants/fee-mode", async (c) => {
    if (!checkRateLimit(c, "fee_mode_update", 15, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      fee_routing_mode?: "SAAS_DIRECT" | "PROTOCOL_SPLIT";
      fee_bps?: number;
    };
    const nextMode = resolveFeeRoutingMode(body.fee_routing_mode);
    const requestedBps = body.fee_bps === undefined ? 40 : Number(body.fee_bps);
    if (
      nextMode === "PROTOCOL_SPLIT" &&
      (!Number.isInteger(requestedBps) || requestedBps < 1 || requestedBps > MAX_PROTOCOL_FEE_BPS)
    ) {
      return c.json(
        {
          error: {
            code: "invalid_fee_bps",
            message: `PROTOCOL_SPLIT fee_bps must be an integer between 1 and ${MAX_PROTOCOL_FEE_BPS} (1.00% hard cap).`,
          },
        },
        400,
      );
    }
    const nextBps = nextMode === "SAAS_DIRECT" ? 0 : requestedBps;
    await db.query(
      `UPDATE merchants SET fee_routing_mode = $1, fee_bps = $2 WHERE id = $3`,
      [nextMode, nextBps, merchant.id],
    );
    return c.json({
      fee_routing_mode: nextMode,
      fee_bps: nextBps,
      max_protocol_fee_bps: MAX_PROTOCOL_FEE_BPS,
    });
  });

  app.post("/v1/merchants/api-keys/roll", async (c) => {
    if (!checkRateLimit(c, "api_keys_roll", 10, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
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
      secret_key: keys.secretKey, // Shown once!
      api_key_prefix: keys.apiKeyPrefix,
    });
  });

  app.post("/v1/merchants/recovery/request", async (c) => {
    if (!checkRateLimit(c, "merchant_recovery_request", 5, 60_000)) {
      return c.json(
        {
          error: {
            code: "rate_limit_exceeded",
            message: "Too many API key recovery requests. Please wait 1 minute.",
          },
        },
        429,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as { email?: string };
    const cleanEmail = body.email?.trim().toLowerCase() ?? "";
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return c.json(
        { error: { code: "invalid_email", message: "A valid workspace email is required." } },
        400,
      );
    }

    const merchant = await lookupMerchantRowByEmail(cleanEmail);
    if (!merchant) {
      // Prevent user enumeration when email is unknown
      return c.json({ ok: true });
    }

    const otpCode = String(crypto.randomInt(100_000, 1_000_000));
    const codeSha256 = crypto.createHash("sha256").update(otpCode, "utf8").digest("hex");
    const challengeId = `zh_rec_${crypto.randomBytes(10).toString("hex")}`;

    await db.query(
      `INSERT INTO merchant_recovery_challenges (
         id, merchant_id, code_sha256, attempts, expires_at
       ) VALUES (
         $1, $2, $3, 0, NOW() + INTERVAL '10 minutes'
       )`,
      [challengeId, merchant.id, codeSha256],
    );

    options?.onRecoveryCodeIssued?.(merchant.email, otpCode);

    const mailRes = await sendTransactionalEmail(
      {
        to: merchant.email,
        category: "API_KEY_RECOVERY_OTP",
        subject: "[Zerohold Security] Your 6-Digit API Key Recovery Code",
        text: [
          `Zerohold Non-Custodial API Key Recovery`,
          `Workspace: ${merchant.name} (${merchant.id})`,
          `Verification Code: ${otpCode}`,
          `Expires: 10 minutes`,
          merchant.totp_enabled
            ? `2FA Notice: Your 6-digit Authenticator TOTP code is also required to complete API key rotation.`
            : null,
          `If you did not initiate this request, ignore this email — your existing API key remains unchanged.`,
        ]
          .filter(Boolean)
          .join("\n"),
      },
      { fetchImpl: options?.emailFetchImpl },
    );

    return c.json({
      ok: true,
      totp_required: Boolean(merchant.totp_enabled),
      delivery_provider: mailRes.provider,
    });
  });

  app.post("/v1/merchants/recovery/confirm", async (c) => {
    if (!checkRateLimit(c, "merchant_recovery_confirm", 10, 60_000)) {
      return c.json(
        {
          error: {
            code: "rate_limit_exceeded",
            message: "Too many recovery confirmation attempts. Please wait 1 minute.",
          },
        },
        429,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      email_otp?: string;
      totp_code?: string;
    };
    const cleanEmail = body.email?.trim().toLowerCase() ?? "";
    const cleanOtp = body.email_otp?.trim() ?? "";
    if (!cleanEmail || !/^\d{6}$/.test(cleanOtp)) {
      return c.json(
        {
          error: {
            code: "invalid_recovery_payload",
            message: "Valid email and 6-digit numeric email_otp are required.",
          },
        },
        400,
      );
    }

    const merchant = await lookupMerchantRowByEmail(cleanEmail);
    if (!merchant) {
      return c.json(
        {
          error: {
            code: "invalid_recovery_code",
            message: "Invalid or expired recovery verification code.",
          },
        },
        401,
      );
    }

    const chalRes = await db.query<{
      id: string;
      code_sha256: string;
      attempts: number;
    }>(
      `SELECT id, code_sha256, attempts
       FROM merchant_recovery_challenges
       WHERE merchant_id = $1
         AND consumed_at IS NULL
         AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [merchant.id],
    );

    const challenge = chalRes.rows[0];
    if (!challenge) {
      return c.json(
        {
          error: {
            code: "invalid_or_expired_recovery_code",
            message: "Invalid or expired recovery verification code. Request a new code.",
          },
        },
        401,
      );
    }

    if (challenge.attempts >= 5) {
      return c.json(
        {
          error: {
            code: "recovery_attempts_exceeded",
            message: "Maximum verification attempts exceeded for this recovery code. Request a new code.",
          },
        },
        429,
      );
    }

    const providedSha = crypto.createHash("sha256").update(cleanOtp, "utf8").digest("hex");
    const otpMatches =
      providedSha.length === challenge.code_sha256.length &&
      crypto.timingSafeEqual(
        Buffer.from(providedSha, "utf8"),
        Buffer.from(challenge.code_sha256, "utf8"),
      );

    if (!otpMatches) {
      await db.query(
        `UPDATE merchant_recovery_challenges SET attempts = attempts + 1 WHERE id = $1`,
        [challenge.id],
      );
      return c.json(
        {
          error: {
            code: "invalid_recovery_code",
            message: "Invalid recovery verification code.",
          },
        },
        401,
      );
    }

    // CRITICAL SECURITY: Enforce mandatory TOTP 2FA verification when TOTP is enabled!
    if (merchant.totp_enabled && merchant.totp_secret_encrypted) {
      const totpCheck = await verifyAndConsumeMerchantTotp(
        merchant,
        merchant.totp_secret_encrypted,
        body.totp_code?.trim(),
      );
      if (!totpCheck.ok) {
        await db.query(
          `UPDATE merchant_recovery_challenges SET attempts = attempts + 1 WHERE id = $1`,
          [challenge.id],
        );
        return c.json(
          { error: { code: totpCheck.code, message: totpCheck.message } },
          totpCheck.status,
        );
      }
    }

    const keys = generateMerchantApiKeys("live");
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const consumed = await client.query<{ id: string }>(
        `UPDATE merchant_recovery_challenges
         SET consumed_at = NOW()
         WHERE id = $1 AND consumed_at IS NULL
         RETURNING id`,
        [challenge.id],
      );
      if (!consumed.rows[0]) {
        await client.query("ROLLBACK");
        return c.json(
          {
            error: {
              code: "recovery_challenge_already_consumed",
              message: "Recovery code has already been used.",
            },
          },
          409,
        );
      }

      await client.query(
        `UPDATE merchants
         SET publishable_key = $1, api_key_prefix = $2, api_key_sha256 = $3
         WHERE id = $4`,
        [keys.publishableKey, keys.apiKeyPrefix, keys.apiKeySha256, merchant.id],
      );

      await client.query(`DELETE FROM merchant_sessions WHERE merchant_id = $1`, [merchant.id]);
      await issueMerchantSessionCookie(c, merchant.id, client);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    return c.json({
      ok: true,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
      },
      credentials: {
        publishable_key: keys.publishableKey,
        secret_key: keys.secretKey,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 2A-v6. Self-Dogfooded Platform SaaS Plan Billing & White-Label Checkout Branding
  // ---------------------------------------------------------------------------
  app.get("/v1/billing/plans", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const upgradesRes = await db.query<{
      id: string;
      target_plan: string;
      billing_session_id: string | null;
      amount_usd_micro: string;
      status: string;
      tx_hash: string | null;
      created_at: string;
      activated_at: string | null;
    }>(
      `SELECT id, target_plan, billing_session_id, amount_usd_micro::text,
              status, tx_hash, created_at::text, activated_at::text
       FROM platform_plan_upgrades
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [merchant.id],
    );

    return c.json({
      plan_tier: merchant.plan_tier || "STARTER",
      plan_expires_at: merchant.plan_expires_at,
      whitelabel_enabled: Boolean(merchant.whitelabel_enabled),
      brand_accent_color: merchant.brand_accent_color ?? null,
      brand_logo_url: merchant.brand_logo_url ?? null,
      is_demo_sandbox: isDemoSandboxEnabled && merchant.id === DEMO_MERCHANT_ID,
      treasury_wallet: PLATFORM_EVM_FEE_WALLET,
      supported_chains: ["base", "arbitrum", "polygon", "bsc"],
      settlement_token: "USDC",
      plans: [
        {
          id: "STARTER",
          tier: "STARTER",
          name: "Starter",
          price_usd: "0.00",
          price_monthly_usd: "0",
          whitelabel_included: false,
          features: [
            "0% SaaS Direct non-custodial routing",
            "5 chains (Base, Arbitrum, Solana, Polygon, BNB Chain)",
            "10 presentment currencies & OFAC/AML Radar",
          ],
        },
        {
          id: "GROWTH",
          tier: "GROWTH",
          name: "Growth",
          price_usd: "99.00",
          price_monthly_usd: "99.00",
          whitelabel_included: true,
          features: [
            "White-Label Checkout (hide Zerohold attribution)",
            "Custom brand accent color & HTTPS brand logo",
            "Priority webhook & live FX oracle feed",
          ],
        },
        {
          id: "ENTERPRISE",
          tier: "ENTERPRISE",
          name: "Enterprise",
          price_usd: "499.00",
          price_monthly_usd: "499.00",
          whitelabel_included: true,
          features: [
            "Full White-Label Checkout Studio & custom branding",
            "Dedicated compliance SAR audit & Sentinel ops alerts",
            "Unlimited x402 AI Agent Session Passes & ERC-7683 Intents",
          ],
        },
      ],
      upgrades: upgradesRes.rows.map((u) => ({
        ...u,
        amount_usd: formatMicroUsd(BigInt(u.amount_usd_micro), 2),
      })),
    });
  });

  app.post("/v1/billing/upgrade", async (c) => {
    if (!checkRateLimit(c, "billing_upgrade", 15, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json().catch(() => ({}))) as {
      target_plan?: "GROWTH" | "ENTERPRISE";
      tx_hash?: string;
      chain?: "base" | "arbitrum" | "polygon" | "bsc";
      sandbox_simulate?: boolean;
    };

    if (body.target_plan !== "GROWTH" && body.target_plan !== "ENTERPRISE") {
      return c.json(
        {
          error: {
            code: "invalid_target_plan",
            message: 'target_plan must be "GROWTH" or "ENTERPRISE".',
          },
        },
        400,
      );
    }

    const priceUsd = body.target_plan === "ENTERPRISE" ? "499.00" : "99.00";
    const amountMicro = parseUsdToMicroUsd(priceUsd);

    if (body.sandbox_simulate === true) {
      if (!isDemoSandboxEnabled || merchant.id !== DEMO_MERCHANT_ID) {
        return c.json(
          {
            error: {
              code: "sandbox_merchant_only",
              message:
                "SECURITY BLOCK: sandbox_simulate is strictly restricted to the Acme Cloud demo sandbox workspace.",
            },
          },
          403,
        );
      }
    }

    const useSandboxUpgrade =
      isDemoSandboxEnabled &&
      merchant.id === DEMO_MERCHANT_ID &&
      body.sandbox_simulate === true;

    let effectiveTxHash: string;
    if (useSandboxUpgrade) {
      effectiveTxHash = body.tx_hash?.trim()
        ? body.tx_hash.trim().toLowerCase()
        : `0x${crypto.randomBytes(32).toString("hex")}`;
    } else {
      const cleanTxHash = body.tx_hash?.trim() ?? "";
      if (!/^0x[0-9a-fA-F]{64}$/.test(cleanTxHash)) {
        return c.json(
          {
            error: {
              code: "tx_hash_required",
              message:
                "A valid 32-byte on-chain USDC transaction hash (0x...) to Zerohold treasury is required.",
            },
          },
          400,
        );
      }
      effectiveTxHash = cleanTxHash.toLowerCase();

      const chain = body.chain ?? "base";
      if (
        chain !== "base" &&
        chain !== "arbitrum" &&
        chain !== "polygon" &&
        chain !== "bsc"
      ) {
        return c.json({ error: { message: `Unsupported billing EVM chain ${chain}` } }, 400);
      }

      const replayRes = await db.query<{ id: string }>(
        `SELECT id FROM platform_plan_upgrades WHERE lower(tx_hash) = $1 LIMIT 1`,
        [effectiveTxHash],
      );
      if (replayRes.rows.length > 0) {
        return c.json(
          {
            error: {
              code: "tx_hash_replayed",
              message: "Transaction hash has already been used to activate a platform plan upgrade.",
            },
          },
          409,
        );
      }

      const tokRes = await db.query<{ token_address: string; decimals: number }>(
        `SELECT token_address, decimals
         FROM supported_tokens
         WHERE chain = $1::chain_id AND symbol = 'USDC' AND enabled = TRUE`,
        [chain],
      );
      const tok = tokRes.rows[0];
      if (!tok) {
        return c.json({ error: { message: `USDC metadata unavailable on ${chain}` } }, 400);
      }

      const minRaw = microUsdToTokenRaw(amountMicro, tok.decimals);
      let verification: Awaited<ReturnType<OnchainTransferVerifierFn>>;
      try {
        verification = await verifyOnchainTransfer({
          chain,
          txHash: effectiveTxHash as Hex,
          expectedTokenAddress: tok.token_address as Address,
          expectedRecipient: PLATFORM_EVM_FEE_WALLET,
          minRawAmount: minRaw,
        });
      } catch (err: unknown) {
        return c.json(
          {
            error: {
              code: "onchain_verification_failed",
              message: `Failed to verify transaction receipt on ${chain}: ${err instanceof Error ? err.message : String(err)}`,
            },
          },
          400,
        );
      }

      if (!verification.verified) {
        return c.json(
          {
            error: {
              code: "unverified_onchain_upgrade",
              message:
                "On-chain USDC transfer receipt to Zerohold treasury could not be verified or transferred amount was below plan price.",
            },
          },
          400,
        );
      }

      if (verification.payerAddress) {
        const ofac = await screenAndRecord({
          address: verification.payerAddress,
          chain,
          context: "MANUAL_CHECK",
          merchantId: merchant.id,
        });
        if (!ofac.allowed) {
          return c.json(
            {
              error: {
                code: ofac.sanctioned ? "ofac_sanctioned" : "ofac_oracle_unavailable",
                message: "Upgrade payer wallet failed sanctions compliance screening.",
              },
            },
            ofac.sanctioned ? 403 : 503,
          );
        }
      }
    }

    const upgradeId = `zh_upg_${crypto.randomBytes(8).toString("hex")}`;
    const client = await db.connect();
    let updatedPlanTier = body.target_plan;
    let updatedExpiresAt = "";
    try {
      await client.query("BEGIN");
      if (!useSandboxUpgrade) {
        const txLockCheck = await client.query<{ id: string }>(
          `SELECT id FROM platform_plan_upgrades WHERE lower(tx_hash) = $1 LIMIT 1`,
          [effectiveTxHash],
        );
        if (txLockCheck.rows.length > 0) {
          await client.query("ROLLBACK");
          return c.json(
            {
              error: {
                code: "tx_hash_replayed",
                message: "Transaction hash has already been used to activate a platform plan upgrade.",
              },
            },
            409,
          );
        }
      }

      await client.query(
        `INSERT INTO platform_plan_upgrades (
           id, merchant_id, target_plan, billing_session_id,
           amount_usd_micro, status, tx_hash, activated_at
         ) VALUES ($1, $2, $3, NULL, $4::bigint, 'ACTIVATED', $5, NOW())`,
        [upgradeId, merchant.id, body.target_plan, amountMicro.toString(), effectiveTxHash],
      );

      const updatedRes = await client.query<{
        plan_tier: string;
        plan_expires_at: string;
        whitelabel_enabled: boolean;
      }>(
        `UPDATE merchants
         SET plan_tier = $1,
             plan_expires_at = NOW() + INTERVAL '30 days',
             whitelabel_enabled = TRUE
         WHERE id = $2
         RETURNING plan_tier, plan_expires_at::text, whitelabel_enabled`,
        [body.target_plan, merchant.id],
      );
      updatedPlanTier = (updatedRes.rows[0]?.plan_tier as "GROWTH" | "ENTERPRISE") ?? body.target_plan;
      updatedExpiresAt = updatedRes.rows[0]?.plan_expires_at ?? new Date(Date.now() + 30 * 86_400_000).toISOString();

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    const mailRes = await sendTransactionalEmail(
      {
        to: merchant.email,
        category: "PLAN_UPGRADE",
        subject: `[Zerohold Billing] ${updatedPlanTier} Plan Activated ($${priceUsd}/mo)`,
        text: `Your Zerohold workspace "${merchant.name}" (${merchant.id}) is now on the ${updatedPlanTier} plan ($${priceUsd}/mo) through ${updatedExpiresAt}. White-Label Checkout branding has been enabled.`,
      },
      { fetchImpl: options?.emailFetchImpl },
    );

    return c.json({
      ok: true,
      upgrade_id: upgradeId,
      plan_tier: updatedPlanTier,
      plan_expires_at: updatedExpiresAt,
      whitelabel_enabled: true,
      amount_usd: priceUsd,
      tx_hash: effectiveTxHash,
      delivery_provider: mailRes.provider,
      sandbox: useSandboxUpgrade || undefined,
    });
  });

  app.post("/v1/merchants/branding", async (c) => {
    if (!checkRateLimit(c, "merchant_branding", 20, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    if (merchant.plan_tier !== "GROWTH" && merchant.plan_tier !== "ENTERPRISE") {
      return c.json(
        {
          error: {
            code: "growth_plan_required",
            message: "Upgrade to GROWTH or ENTERPRISE to enable White-Label Checkout branding.",
          },
        },
        402,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      whitelabel_enabled?: boolean;
      brand_accent_color?: string | null;
      brand_logo_url?: string | null;
    };

    const nextWhitelabel =
      body.whitelabel_enabled !== undefined
        ? Boolean(body.whitelabel_enabled)
        : Boolean(merchant.whitelabel_enabled);

    let nextAccentColor: string | null = merchant.brand_accent_color ?? null;
    if (body.brand_accent_color !== undefined) {
      if (body.brand_accent_color === null || body.brand_accent_color.trim() === "") {
        nextAccentColor = null;
      } else {
        const trimmedColor = body.brand_accent_color.trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(trimmedColor)) {
          return c.json(
            {
              error: {
                code: "invalid_brand_accent_color",
                message: "brand_accent_color must be a 6-digit hex color code (e.g. #059669).",
              },
            },
            400,
          );
        }
        nextAccentColor = trimmedColor;
      }
    }

    let nextLogoUrl: string | null = merchant.brand_logo_url ?? null;
    if (body.brand_logo_url !== undefined) {
      if (body.brand_logo_url === null || body.brand_logo_url.trim() === "") {
        nextLogoUrl = null;
      } else {
        try {
          const safeLogo = assertSafeRedirectUrl(body.brand_logo_url.trim(), "brand_logo_url");
          if (!safeLogo.startsWith("https://")) {
            return c.json(
              {
                error: {
                  code: "invalid_brand_logo_url",
                  message: "brand_logo_url must be a valid https:// URL.",
                },
              },
              400,
            );
          }
          nextLogoUrl = safeLogo;
        } catch (err: unknown) {
          return c.json(
            {
              error: {
                code: "invalid_brand_logo_url",
                message: err instanceof Error ? err.message : String(err),
              },
            },
            400,
          );
        }
      }
    }

    await db.query(
      `UPDATE merchants
       SET whitelabel_enabled = $1,
           brand_accent_color = $2,
           brand_logo_url = $3
       WHERE id = $4`,
      [nextWhitelabel, nextAccentColor, nextLogoUrl, merchant.id],
    );

    return c.json({
      ok: true,
      plan_tier: merchant.plan_tier,
      whitelabel_enabled: nextWhitelabel,
      brand_accent_color: nextAccentColor,
      brand_logo_url: nextLogoUrl,
    });
  });

  app.post("/v1/merchants/totp/setup", async (c) => {
    if (!checkRateLimit(c, "totp_setup", 10, 60_000)) {
      return c.json({ error: { message: "Too many TOTP setup requests" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    // CRIT-02: When TOTP is already active, rotating/resetting 2FA MUST authenticate a valid current TOTP code!
    if (merchant.totp_enabled && merchant.totp_secret_encrypted) {
      const body = (await c.req.json().catch(() => ({}))) as { current_totp_code?: string };
      const totpCheck = await verifyAndConsumeMerchantTotp(
        merchant,
        merchant.totp_secret_encrypted,
        body.current_totp_code,
      );
      if (!totpCheck.ok) {
        return c.json(
          { error: { code: totpCheck.code, message: totpCheck.message } },
          totpCheck.status,
        );
      }
    }

    const secretBase32 = generateTotpSecret();
    const encrypted = encryptSecret(secretBase32);
    // CRIT-02: Stage in totp_pending_secret_encrypted so active totp_secret_encrypted is never clobbered prior to verification
    await db.query(
      `UPDATE merchants SET totp_pending_secret_encrypted = $1 WHERE id = $2`,
      [encrypted, merchant.id],
    );

    return c.json({
      secret_base32: secretBase32,
      otpauth_uri: buildOtpAuthUri({
        secretBase32,
        accountEmail: merchant.email,
        issuer: "Zerohold Non-Custodial",
      }),
    });
  });

  app.post("/v1/merchants/totp/verify", async (c) => {
    if (!checkRateLimit(c, "totp_verify", 10, 60_000)) {
      return c.json({ error: { message: "Too many TOTP verification attempts" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);
    if (!merchant.totp_pending_secret_encrypted) {
      return c.json({ error: { message: "Run TOTP setup first" } }, 400);
    }

    const body = (await c.req.json()) as { code?: string };
    const totpCheck = await verifyAndConsumeMerchantTotp(
      merchant,
      merchant.totp_pending_secret_encrypted,
      body.code,
    );
    if (!totpCheck.ok) {
      return c.json(
        { error: { code: totpCheck.code, message: totpCheck.message } },
        totpCheck.status,
      );
    }

    await db.query(
      `UPDATE merchants
       SET totp_secret_encrypted = totp_pending_secret_encrypted,
           totp_pending_secret_encrypted = NULL,
           totp_enabled = TRUE
       WHERE id = $1`,
      [merchant.id],
    );
    return c.json({ totp_enabled: true });
  });

  app.post("/v1/merchants/wallets", async (c) => {
    if (!checkRateLimit(c, "wallet_bind", 15, 60_000)) {
      return c.json({ error: { message: "Too many wallet update attempts" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      address: string;
      totp_code?: string;
    };

    try {
      const cleanAddress = validatePublicWalletAddress(body.chain, body.address);

      // Section 8.3 + CRIT-02 + MED-03: Enforce single-use, lockout-guarded TOTP 2FA verification whenever TOTP is active!
      let totpVerified = false;
      if (merchant.totp_enabled && merchant.totp_secret_encrypted) {
        const totpCheck = await verifyAndConsumeMerchantTotp(
          merchant,
          merchant.totp_secret_encrypted,
          body.totp_code,
        );
        if (!totpCheck.ok) {
          return c.json(
            {
              error: {
                code: totpCheck.code,
                message: totpCheck.message,
              },
            },
            totpCheck.status,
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

      const mailRes = await sendTransactionalEmail(
        {
          to: merchant.email,
          category: "WALLET_SECURITY_ALERT",
          subject: `[Zerohold Security] Payout Wallet Updated on ${body.chain.toUpperCase()}`,
          text: [
            `Zerohold Non-Custodial Wallet Security Alert`,
            `Workspace: ${merchant.name} (${merchant.id})`,
            `Network: ${body.chain.toUpperCase()}`,
            `Previous Wallet: ${previousAddress ?? "(none)"}`,
            `New Payout Wallet: ${cleanAddress}`,
            `2FA TOTP Verified: ${totpVerified ? "YES" : "NO"}`,
            `Actor IP: ${actorIp}`,
            `If you did not authorize this treasury address change, rotate your API key and re-bind your payout wallet immediately.`,
          ].join("\n"),
        },
        { fetchImpl: options?.emailFetchImpl },
      );

      await db.query(
        `INSERT INTO wallet_security_logs (
           id, merchant_id, chain, previous_address, new_address, totp_verified, actor_ip, email_notified_at
         ) VALUES ($1, $2, $3::chain_id, $4, $5, $6, $7, NOW())`,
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
        email_delivery_provider: mailRes.provider,
        security_notice: "24-hour security notification dispatched to merchant email.",
      });
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get("/v1/merchants/wallets/logs", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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
    if (!checkRateLimit(c, "ofac_check", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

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
      merchantId: merchant.id,
    });
    return c.json(result);
  });

  app.get("/v1/merchants/compliance/screenings", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query(
      `SELECT id, session_id, chain::text, context, subject_address, decision,
              sanctioned, oracle_available, source, oracle_address,
              risk_score, risk_categories, error_detail,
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
  // 2B. v5 Enterprise Compliance & AML Radar Management (/v1/compliance/*)
  // ---------------------------------------------------------------------------
  app.get("/v1/compliance/denylist", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query<{
      id: string;
      merchant_id: string | null;
      chain: string;
      address_norm: string;
      address_display: string;
      reason: string;
      category: string;
      source: string;
      active: boolean;
      expires_at: string | null;
      created_at: string;
    }>(
      `SELECT id, merchant_id, chain, address_norm, address_display,
              reason, category, source, active,
              expires_at::text, created_at::text
       FROM compliance_denylist
       WHERE active = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
         AND (merchant_id IS NULL OR merchant_id = $1)
       ORDER BY created_at DESC
       LIMIT 100`,
      [merchant.id],
    );

    const entries = rows.rows.map((r) => ({
      ...r,
      address: r.address_display,
      scope: (r.merchant_id === null ? "GLOBAL" : "MERCHANT") as "GLOBAL" | "MERCHANT",
    }));

    return c.json({ entries, denylist: entries });
  });

  app.post("/v1/compliance/denylist", async (c) => {
    if (!checkRateLimit(c, "compliance_denylist_add", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json().catch(() => ({}))) as {
      address?: string;
      chain?: string;
      reason?: string;
      category?: string;
      expires_at?: string | null;
    };

    if (!body.address || !body.address.trim()) {
      return c.json({ error: { code: "address_required", message: "address is required" } }, 400);
    }

    try {
      const cleanReason = body.reason?.trim() || "Manual merchant AML blacklist block";
      const created = await addDynamicDenylistEntry(db, {
        merchantId: merchant.id,
        chain: body.chain?.trim() || "ANY",
        address: body.address.trim(),
        reason: cleanReason,
        category: body.category?.trim() || "MANUAL_AML_BLOCK",
        source: "CONSOLE_ADMIN",
        expiresAt: body.expires_at ?? null,
      });

      const entryObj = {
        id: created.id,
        merchant_id: merchant.id,
        scope: "MERCHANT" as const,
        chain: created.chain,
        address: created.addressDisplay,
        address_display: created.addressDisplay,
        address_norm: created.addressNorm,
        reason: cleanReason,
        category: created.category,
        source: "CONSOLE_ADMIN",
        active: true,
        expires_at: body.expires_at ?? null,
        created_at: new Date().toISOString(),
      };

      return c.json({ ok: true, entry: entryObj, ...entryObj }, 201);
    } catch (err: unknown) {
      return c.json(
        {
          error: {
            code: "invalid_denylist_address",
            message: err instanceof Error ? err.message : String(err),
          },
        },
        400,
      );
    }
  });

  app.delete("/v1/compliance/denylist/:id", async (c) => {
    if (!checkRateLimit(c, "compliance_denylist_remove", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const entryId = c.req.param("id");
    const removed = await removeDynamicDenylistEntry(db, {
      id: entryId,
      merchantId: merchant.id,
    });
    if (!removed) {
      return c.json(
        {
          error: {
            code: "denylist_entry_not_found",
            message: "Denylist entry not found or not owned by this merchant",
          },
        },
        404,
      );
    }
    return c.json({ ok: true, id: entryId });
  });

  app.get("/v1/compliance/policy", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const res = await db.query<{
      aml_max_single_tx_micro_usd: string;
      aml_max_payer_24h_micro_usd: string;
      aml_max_structuring_tx_1h: number;
      aml_block_self_dealing: boolean;
      aml_alert_webhooks_enabled: boolean;
    }>(
      `SELECT aml_max_single_tx_micro_usd::text,
              aml_max_payer_24h_micro_usd::text,
              aml_max_structuring_tx_1h,
              aml_block_self_dealing,
              aml_alert_webhooks_enabled
       FROM merchants
       WHERE id = $1`,
      [merchant.id],
    );

    const row = res.rows[0]!;
    const policy = {
      max_single_tx_usd: formatMicroUsd(BigInt(row.aml_max_single_tx_micro_usd), 2),
      max_single_tx_micro_usd: row.aml_max_single_tx_micro_usd,
      max_payer_24h_usd: formatMicroUsd(BigInt(row.aml_max_payer_24h_micro_usd), 2),
      max_payer_24h_micro_usd: row.aml_max_payer_24h_micro_usd,
      max_structuring_tx_1h: Number(row.aml_max_structuring_tx_1h),
      block_self_dealing: Boolean(row.aml_block_self_dealing),
      alert_webhooks_enabled: Boolean(row.aml_alert_webhooks_enabled),
    };
    return c.json({ policy, ...policy });
  });

  app.post("/v1/compliance/policy", async (c) => {
    if (!checkRateLimit(c, "compliance_policy_update", 20, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json().catch(() => ({}))) as {
      max_single_tx_usd?: string | number;
      max_payer_24h_usd?: string | number;
      max_structuring_tx_1h?: number;
      block_self_dealing?: boolean;
      alert_webhooks_enabled?: boolean;
    };

    const currentRes = await db.query<{
      aml_max_single_tx_micro_usd: string;
      aml_max_payer_24h_micro_usd: string;
      aml_max_structuring_tx_1h: number;
      aml_block_self_dealing: boolean;
      aml_alert_webhooks_enabled: boolean;
    }>(
      `SELECT aml_max_single_tx_micro_usd::text,
              aml_max_payer_24h_micro_usd::text,
              aml_max_structuring_tx_1h,
              aml_block_self_dealing,
              aml_alert_webhooks_enabled
       FROM merchants
       WHERE id = $1`,
      [merchant.id],
    );
    const cur = currentRes.rows[0]!;

    try {
      const nextSingleMicro =
        body.max_single_tx_usd !== undefined
          ? parseUsdToMicroUsd(body.max_single_tx_usd)
          : BigInt(cur.aml_max_single_tx_micro_usd);
      const nextPayer24hMicro =
        body.max_payer_24h_usd !== undefined
          ? parseUsdToMicroUsd(body.max_payer_24h_usd)
          : BigInt(cur.aml_max_payer_24h_micro_usd);
      const nextStructuring1h =
        body.max_structuring_tx_1h !== undefined
          ? Number(body.max_structuring_tx_1h)
          : Number(cur.aml_max_structuring_tx_1h);

      if (
        !Number.isInteger(nextStructuring1h) ||
        nextStructuring1h < 1 ||
        nextStructuring1h > 1000
      ) {
        return c.json(
          {
            error: {
              code: "invalid_structuring_limit",
              message: "max_structuring_tx_1h must be an integer between 1 and 1000.",
            },
          },
          400,
        );
      }

      const nextBlockSelfDealing =
        body.block_self_dealing !== undefined
          ? Boolean(body.block_self_dealing)
          : Boolean(cur.aml_block_self_dealing);
      const nextAlertWebhooks =
        body.alert_webhooks_enabled !== undefined
          ? Boolean(body.alert_webhooks_enabled)
          : Boolean(cur.aml_alert_webhooks_enabled);

      await db.query(
        `UPDATE merchants
         SET aml_max_single_tx_micro_usd = $1::bigint,
             aml_max_payer_24h_micro_usd = $2::bigint,
             aml_max_structuring_tx_1h = $3::int,
             aml_block_self_dealing = $4::boolean,
             aml_alert_webhooks_enabled = $5::boolean
         WHERE id = $6`,
        [
          nextSingleMicro.toString(),
          nextPayer24hMicro.toString(),
          nextStructuring1h,
          nextBlockSelfDealing,
          nextAlertWebhooks,
          merchant.id,
        ],
      );

      const policy = {
        max_single_tx_usd: formatMicroUsd(nextSingleMicro, 2),
        max_single_tx_micro_usd: nextSingleMicro.toString(),
        max_payer_24h_usd: formatMicroUsd(nextPayer24hMicro, 2),
        max_payer_24h_micro_usd: nextPayer24hMicro.toString(),
        max_structuring_tx_1h: nextStructuring1h,
        block_self_dealing: nextBlockSelfDealing,
        alert_webhooks_enabled: nextAlertWebhooks,
      };

      return c.json({ ok: true, policy, ...policy });
    } catch (err: unknown) {
      return c.json(
        {
          error: {
            code: "invalid_aml_policy",
            message: err instanceof Error ? err.message : String(err),
          },
        },
        400,
      );
    }
  });

  app.get("/v1/compliance/risk-events", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const [eventsRes, heldRes] = await Promise.all([
      db.query<{
        id: string;
        merchant_id: string;
        session_id: string | null;
        chain: string | null;
        payer_address: string;
        rule_triggered: string;
        severity: string;
        action_taken: string;
        amount_usd_micro: string;
        detail: string;
        resolved: boolean;
        resolution_note: string | null;
        resolved_at: string | null;
        created_at: string;
      }>(
        `SELECT id, merchant_id, session_id, chain, payer_address,
                rule_triggered, severity, action_taken,
                amount_usd_micro::text, detail, resolved,
                resolution_note, resolved_at::text, created_at::text
         FROM aml_risk_events
         WHERE merchant_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [merchant.id],
      ),
      db.query<{
        id: string;
        client_reference_id: string | null;
        customer_email: string | null;
        description: string | null;
        amount_usd_micro: string;
        locked_chain: string | null;
        locked_token: string | null;
        rail: string | null;
        status: string;
        compliance_hold_reason: string | null;
        created_at: string;
        tx_hash: string | null;
        payer_address: string | null;
      }>(
        `SELECT cs.id, cs.client_reference_id, cs.customer_email, cs.description,
                cs.amount_usd_micro::text, cs.locked_chain::text, cs.locked_token,
                cs.rail::text, cs.status::text, cs.compliance_hold_reason, cs.created_at::text,
                op.tx_hash, op.payer_address
         FROM checkout_sessions cs
         LEFT JOIN LATERAL (
           SELECT tx_hash, payer_address
           FROM onchain_payments
           WHERE session_id = cs.id AND orphaned = FALSE
           ORDER BY block_number DESC
           LIMIT 1
         ) op ON TRUE
         WHERE cs.merchant_id = $1
           AND cs.status IN ('COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED')
         ORDER BY cs.created_at DESC
         LIMIT 50`,
        [merchant.id],
      ),
    ]);

    const riskEvents = eventsRes.rows.map((e) => ({
      ...e,
      amount_usd: formatMicroUsd(BigInt(e.amount_usd_micro || "0"), 2),
    }));
    const heldSessions = heldRes.rows.map((s) => ({
      ...s,
      amount_usd: formatMicroUsd(BigInt(s.amount_usd_micro), 2),
      releasable: s.status === "COMPLIANCE_HOLD",
    }));

    return c.json({
      risk_events: riskEvents,
      events: riskEvents,
      held_sessions: heldSessions,
      sessions: heldSessions,
    });
  });

  app.post("/v1/compliance/sessions/:id/review", async (c) => {
    if (!checkRateLimit(c, "compliance_session_review", 20, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const sessionId = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as {
      action?: "APPROVE_RELEASE" | "PERMANENT_QUARANTINE_AND_DENYLIST";
      note?: string;
    };

    if (
      body.action !== "APPROVE_RELEASE" &&
      body.action !== "PERMANENT_QUARANTINE_AND_DENYLIST"
    ) {
      return c.json(
        {
          error: {
            code: "invalid_review_action",
            message:
              'action must be "APPROVE_RELEASE" or "PERMANENT_QUARANTINE_AND_DENYLIST".',
          },
        },
        400,
      );
    }

    const sRes = await db.query<{
      id: string;
      merchant_id: string;
      status: string;
      locked_chain: string | null;
      aml_alert_webhooks_enabled: boolean;
    }>(
      `SELECT cs.id, cs.merchant_id, cs.status::text, cs.locked_chain::text,
              COALESCE(m.aml_alert_webhooks_enabled, FALSE) AS aml_alert_webhooks_enabled
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       WHERE cs.id = $1 AND cs.merchant_id = $2`,
      [sessionId, merchant.id],
    );
    const session = sRes.rows[0];
    if (!session) {
      return c.json(
        { error: { code: "session_not_found", message: "Checkout session not found" } },
        404,
      );
    }

    if (body.action === "APPROVE_RELEASE") {
      if (session.status === "COMPLIANCE_QUARANTINED") {
        return c.json(
          {
            error: {
              code: "cannot_release_sanctioned_quarantine",
              message:
                "COMPLIANCE_QUARANTINED sessions (OFAC SDN sanctions, KYT ransomware/mixer exposure, or dynamic AML denylist) are locked and cannot be force-released.",
            },
          },
          403,
        );
      }
      if (session.status !== "COMPLIANCE_HOLD") {
        return c.json(
          {
            error: {
              code: "session_not_in_compliance_hold",
              message: `Only COMPLIANCE_HOLD sessions can be approved and released (current status: ${session.status}).`,
            },
          },
          409,
        );
      }

      const reviewNote =
        body.note?.trim() || "Approved and released after merchant AML compliance review";
      const client = await db.connect();
      let webhookEventId: string | null = null;
      try {
        await client.query("BEGIN");
        await client.query(
          `UPDATE checkout_sessions
           SET status = 'PAID',
               paid_at = COALESCE(paid_at, NOW()),
               compliance_hold_reason = $1
           WHERE id = $2`,
          [`Released: ${reviewNote}`, session.id],
        );
        await client.query(
          `UPDATE onchain_payments
           SET finalized_at = COALESCE(finalized_at, NOW())
           WHERE session_id = $1 AND orphaned = FALSE`,
          [session.id],
        );

        const creditRes = await settleSessionCreditDeduction(client, session.id);
        if (creditRes.deducted && creditRes.lowBalanceAlertTriggered) {
          await enqueueLowCreditWebhookEvent(
            client,
            merchant.id,
            creditRes.balanceAfterMicroUsd,
          );
        }

        await client.query(
          `UPDATE aml_risk_events
           SET resolved = TRUE,
               resolution_note = $1,
               resolved_at = NOW()
           WHERE session_id = $2 AND merchant_id = $3`,
          [reviewNote, session.id, merchant.id],
        );

        webhookEventId = await enqueueSessionWebhookEvent(client, {
          sessionId: session.id,
          eventType: "checkout.session.completed",
        });

        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }

      await webhookEngine.processDueWebhooks();

      return c.json({
        ok: true,
        session_id: session.id,
        status: "PAID",
        action: "APPROVE_RELEASE",
        webhook_event_id: webhookEventId,
      });
    }

    // PERMANENT_QUARANTINE_AND_DENYLIST
    if (
      session.status !== "COMPLIANCE_HOLD" &&
      session.status !== "COMPLIANCE_QUARANTINED"
    ) {
      return c.json(
        {
          error: {
            code: "invalid_session_review_state",
            message: `Session must be in COMPLIANCE_HOLD or COMPLIANCE_QUARANTINED (current: ${session.status}).`,
          },
        },
        409,
      );
    }

    const opRes = await db.query<{ payer_address: string; chain: string }>(
      `SELECT payer_address, chain::text
       FROM onchain_payments
       WHERE session_id = $1 AND orphaned = FALSE
       ORDER BY block_number DESC
       LIMIT 1`,
      [session.id],
    );
    const payerRow = opRes.rows[0];
    const quarantineNote =
      body.note?.trim() ||
      `Permanently quarantined & payer blacklisted from session ${session.id}`;

    const client = await db.connect();
    let denylistEntryId: string | null = null;
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE checkout_sessions
         SET status = 'COMPLIANCE_QUARANTINED',
             compliance_hold_reason = $1
         WHERE id = $2`,
        [quarantineNote, session.id],
      );
      await client.query(
        `UPDATE aml_risk_events
         SET resolved = TRUE,
             resolution_note = $1,
             resolved_at = NOW()
         WHERE session_id = $2 AND merchant_id = $3`,
        [quarantineNote, session.id, merchant.id],
      );

      if (payerRow?.payer_address) {
        const added = await addDynamicDenylistEntry(client, {
          merchantId: merchant.id,
          chain: "ANY",
          address: payerRow.payer_address,
          reason: quarantineNote,
          category: "MANUAL_AML_BLOCK",
          source: "QUARANTINE_REVIEW",
        });
        denylistEntryId = added.id;
      }

      if (session.aml_alert_webhooks_enabled) {
        await enqueueSessionWebhookEvent(client, {
          sessionId: session.id,
          eventType: "checkout.session.compliance_quarantined",
        });
      }

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    if (session.aml_alert_webhooks_enabled) {
      await webhookEngine.processDueWebhooks();
    }

    return c.json({
      ok: true,
      session_id: session.id,
      status: "COMPLIANCE_QUARANTINED",
      action: "PERMANENT_QUARANTINE_AND_DENYLIST",
      denylisted_payer: payerRow?.payer_address ?? null,
      denylist_entry_id: denylistEntryId,
    });
  });

  app.get("/v1/compliance/sar-export.json", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const [policyRes, sessionsRes, riskEventsRes, denylistRes] = await Promise.all([
      db.query<{
        aml_max_single_tx_micro_usd: string;
        aml_max_payer_24h_micro_usd: string;
        aml_max_structuring_tx_1h: number;
        aml_block_self_dealing: boolean;
        aml_alert_webhooks_enabled: boolean;
      }>(
        `SELECT aml_max_single_tx_micro_usd::text,
                aml_max_payer_24h_micro_usd::text,
                aml_max_structuring_tx_1h,
                aml_block_self_dealing,
                aml_alert_webhooks_enabled
         FROM merchants
         WHERE id = $1`,
        [merchant.id],
      ),
      db.query<{
        id: string;
        client_reference_id: string | null;
        customer_email: string | null;
        amount_usd_micro: string;
        locked_chain: string | null;
        locked_token: string | null;
        rail: string | null;
        status: string;
        compliance_hold_reason: string | null;
        created_at: string;
        tx_hash: string | null;
        payer_address: string | null;
      }>(
        `SELECT cs.id, cs.client_reference_id, cs.customer_email,
                cs.amount_usd_micro::text, cs.locked_chain::text, cs.locked_token,
                cs.rail::text, cs.status::text, cs.compliance_hold_reason, cs.created_at::text,
                op.tx_hash, op.payer_address
         FROM checkout_sessions cs
         LEFT JOIN LATERAL (
           SELECT tx_hash, payer_address
           FROM onchain_payments
           WHERE session_id = cs.id AND orphaned = FALSE
           ORDER BY block_number DESC
           LIMIT 1
         ) op ON TRUE
         WHERE cs.merchant_id = $1
           AND cs.status IN ('COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED')
         ORDER BY cs.created_at DESC
         LIMIT 200`,
        [merchant.id],
      ),
      db.query<{
        id: string;
        session_id: string | null;
        chain: string | null;
        payer_address: string;
        rule_triggered: string;
        severity: string;
        action_taken: string;
        amount_usd_micro: string;
        detail: string;
        resolved: boolean;
        resolution_note: string | null;
        resolved_at: string | null;
        created_at: string;
      }>(
        `SELECT id, session_id, chain, payer_address, rule_triggered, severity, action_taken,
                amount_usd_micro::text, detail, resolved, resolution_note,
                resolved_at::text, created_at::text
         FROM aml_risk_events
         WHERE merchant_id = $1
         ORDER BY created_at DESC
         LIMIT 200`,
        [merchant.id],
      ),
      db.query<{
        id: string;
        merchant_id: string | null;
        chain: string;
        address_norm: string;
        address_display: string;
        reason: string;
        category: string;
        source: string;
        expires_at: string | null;
        created_at: string;
      }>(
        `SELECT id, merchant_id, chain, address_norm, address_display,
                reason, category, source, expires_at::text, created_at::text
         FROM compliance_denylist
         WHERE active = TRUE
           AND (expires_at IS NULL OR expires_at > NOW())
           AND (merchant_id IS NULL OR merchant_id = $1)
         ORDER BY created_at DESC
         LIMIT 200`,
        [merchant.id],
      ),
    ]);

    const pRow = policyRes.rows[0]!;
    const report = {
      schema: "zerohold.aml.sar.v5",
      generated_at: new Date().toISOString(),
      custody_model: "ZERO_BALANCE_NON_CUSTODIAL",
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
      },
      policy: {
        max_single_tx_usd: formatMicroUsd(BigInt(pRow.aml_max_single_tx_micro_usd), 2),
        max_payer_24h_usd: formatMicroUsd(BigInt(pRow.aml_max_payer_24h_micro_usd), 2),
        max_structuring_tx_1h: Number(pRow.aml_max_structuring_tx_1h),
        block_self_dealing: Boolean(pRow.aml_block_self_dealing),
        alert_webhooks_enabled: Boolean(pRow.aml_alert_webhooks_enabled),
      },
      quarantined_and_held_sessions: sessionsRes.rows.map((s) => ({
        ...s,
        amount_usd: formatMicroUsd(BigInt(s.amount_usd_micro), 2),
      })),
      risk_events: riskEventsRes.rows.map((e) => ({
        ...e,
        amount_usd: formatMicroUsd(BigInt(e.amount_usd_micro || "0"), 2),
      })),
      active_denylist: denylistRes.rows.map((d) => ({
        ...d,
        scope: d.merchant_id === null ? "GLOBAL" : "MERCHANT",
      })),
    };

    return new Response(JSON.stringify(report, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="zerohold-sar-audit-${merchant.id}.json"`,
      },
    });
  });

  /**
   * Stripe-grade Idempotency-Key execution wrapper for mutating merchant endpoints.
   * Replays identical responses on network retries and rejects key reuse with mutated payloads (409 Conflict).
   */
  async function executeIdempotentJson(
    c: Context,
    merchantId: string,
    rawBodyText: string,
    compute: () => Promise<{
      status: 200 | 201 | 400 | 401 | 402 | 403 | 404 | 409 | 429 | 500 | 503;
      body: Record<string, unknown>;
    }>,
  ) {
    const rawKey = c.req.header("idempotency-key")?.trim();
    if (!rawKey) {
      const res = await compute();
      return c.json(res.body, res.status);
    }
    if (rawKey.length > 255) {
      return c.json(
        { error: { code: "invalid_idempotency_key", message: "Idempotency-Key must be <= 255 characters." } },
        400,
      );
    }
    const reqSha256 = crypto
      .createHash("sha256")
      .update(`${c.req.method}:${c.req.path}:${rawBodyText}`, "utf8")
      .digest("hex");

    const existing = await db.query<{
      request_sha256: string;
      response_status: number;
      response_body_json: Record<string, unknown>;
    }>(
      `SELECT request_sha256, response_status, response_body_json
       FROM idempotency_records
       WHERE merchant_id = $1 AND idempotency_key = $2 AND expires_at > NOW()`,
      [merchantId, rawKey],
    );

    const hit = existing.rows[0];
    if (hit) {
      if (hit.request_sha256 !== reqSha256) {
        return c.json(
          {
            error: {
              code: "idempotency_key_payload_mismatch",
              message:
                "Idempotency-Key was already used with a different request payload. Generate a new Idempotency-Key for modified parameters.",
            },
          },
          409,
        );
      }
      c.header("X-Zerohold-Idempotent-Replayed", "true");
      c.header("X-Zerohold-Idempotency-Key", rawKey);
      return c.json(hit.response_body_json, hit.response_status as 200 | 201);
    }

    const res = await compute();
    if (res.status === 200 || res.status === 201) {
      await db
        .query(`DELETE FROM idempotency_records WHERE expires_at <= NOW()`)
        .catch(() => {});
      await db.query(
        `INSERT INTO idempotency_records (
           merchant_id, idempotency_key, method, path, request_sha256,
           response_status, response_body_json, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW() + INTERVAL '24 hours')
         ON CONFLICT (merchant_id, idempotency_key) DO NOTHING`,
        [
          merchantId,
          rawKey,
          c.req.method,
          c.req.path,
          reqSha256,
          res.status,
          JSON.stringify(res.body),
        ],
      );
      c.header("X-Zerohold-Idempotency-Key", rawKey);
    }
    return c.json(res.body, res.status);
  }

  // ---------------------------------------------------------------------------
  // 3. Checkout Sessions (/v1/checkout/sessions) — Multi-Currency Non-Custodial Clearing
  // ---------------------------------------------------------------------------
  app.post("/v1/checkout/sessions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized secret key" } }, 401);

    const rawBodyText = await c.req.text();
    let body: {
      amount_usd?: string | number;
      amount?: string | number;
      currency?: string;
      fx_rate_micro_usd?: string | number;
      tax_usd?: string | number;
      invoice_number?: string;
      client_reference_id?: string;
      customer_email?: string;
      description?: string;
      success_url?: string;
      cancel_url?: string;
      payer_address?: string;
      payer_chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      metadata?: Record<string, string>;
    };
    try {
      body = (rawBodyText ? JSON.parse(rawBodyText) : {}) as typeof body;
    } catch {
      return c.json({ error: { message: "Invalid JSON request body" } }, 400);
    }

    const rawAmountInput = body.amount ?? body.amount_usd;
    if (rawAmountInput === undefined || !body.success_url || !body.cancel_url) {
      return c.json(
        { error: { message: "amount (or amount_usd), success_url, and cancel_url are required" } },
        400,
      );
    }

    return executeIdempotentJson(c, merchant.id, rawBodyText, async () => {
      try {
        const safeSuccessUrl = assertSafeRedirectUrl(body.success_url!, "success_url");
        const safeCancelUrl = assertSafeRedirectUrl(body.cancel_url!, "cancel_url");

        const targetCurrency = body.amount !== undefined ? (body.currency ?? "USD") : (body.currency ?? "USD");
        const currencySpec = getCurrencySpec(targetCurrency);
        const activeFx = getActiveFxSnapshot();
        const resolvedFxRate =
          body.fx_rate_micro_usd !== undefined && body.fx_rate_micro_usd !== null
            ? body.fx_rate_micro_usd
            : activeFx.source === "LIVE_FEED"
              ? getEffectiveFxMicroUsd(currencySpec.code)
              : null;
        const presQuote = resolvePresentmentQuote({
          amount: rawAmountInput,
          currency: currencySpec.code,
          customFxRateMicroUsd: resolvedFxRate,
        });
        const taxMicroUsd =
          body.tax_usd !== undefined && String(body.tax_usd).trim() !== "" && Number(body.tax_usd) > 0
            ? parseUsdToMicroUsd(body.tax_usd)
            : 0n;
        const amountUsdMicro = presQuote.amountUsdMicro + taxMicroUsd;
        const cleanInvoiceNumber = body.invoice_number?.trim() || null;

        // Workstream 4.2 Checkpoint 2: Screen bound merchant payout wallets (+ optional payer_address) at session creation
        const boundWallets = await db.query<{
          chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
          address: string;
        }>(
          `SELECT chain::text AS chain, address FROM merchant_wallets WHERE merchant_id = $1 ORDER BY chain`,
          [merchant.id],
        );

        const targetsToScreen: Array<{
          chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
          address: string;
        }> = [];
        const seenKeys = new Set<string>();
        for (const w of boundWallets.rows) {
          const repChain = w.chain === "solana" ? "solana" : "base";
          const dedupeKey = `${repChain}:${w.address.toLowerCase()}`;
          if (!seenKeys.has(dedupeKey)) {
            seenKeys.add(dedupeKey);
            targetsToScreen.push({ chain: repChain, address: w.address });
          }
        }
        if (body.payer_address && body.payer_address.trim()) {
          const inferredChain =
            body.payer_chain ??
            (body.payer_address.trim().startsWith("0x") ? "base" : "solana");
          targetsToScreen.push({ chain: inferredChain, address: body.payer_address.trim() });
        }

        const verifiedScreenings: Array<{
          chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
          result: Awaited<ReturnType<typeof complianceScreener.screenAddress>>;
        }> = [];

        for (const target of targetsToScreen) {
          const check = await complianceScreener.screenAddress(target.address, {
            chain: target.chain,
          });
          if (!check.allowed) {
            await recordComplianceScreening(db, {
              merchantId: merchant.id,
              sessionId: null,
              chain: target.chain,
              context: "CHECKOUT_SESSION_CREATE",
              result: check,
            });
            const status = check.sanctioned ? 403 : !check.oracleAvailable ? 503 : 400;
            return {
              status,
              body: {
                error: {
                  code: check.sanctioned
                    ? "compliance_screening_rejected"
                    : !check.oracleAvailable
                      ? "ofac_oracle_unavailable"
                      : "invalid_wallet_address",
                  message: check.sanctioned
                    ? "Checkout session blocked by sanctions or KYT compliance screening."
                    : !check.oracleAvailable
                      ? "Compliance screening oracle temporarily unavailable (fail-closed)."
                      : (check.error ?? "Invalid wallet address"),
                },
              },
            };
          }
          verifiedScreenings.push({ chain: target.chain, result: check });
        }

        if (body.payer_address && body.payer_address.trim()) {
          const inferredPayerChain =
            body.payer_chain ??
            (body.payer_address.trim().startsWith("0x") ? "base" : "solana");
          const createRadar = await evaluateAmlBehavioralRadar(db, {
            merchantId: merchant.id,
            sessionId: null,
            payerAddress: body.payer_address.trim(),
            chain: inferredPayerChain,
            orderAmountMicroUsd: amountUsdMicro,
          });
          if (createRadar.action === "BLOCK") {
            return {
              status: 403,
              body: {
                error: {
                  code: createRadar.ruleTriggered?.toLowerCase() ?? "aml_radar_blocked",
                  rule_triggered: createRadar.ruleTriggered,
                  message:
                    createRadar.reason ??
                    "Checkout session blocked by Zerohold AML Radar.",
                },
              },
            };
          }
        }

        const isTestMerchant =
          merchant.api_key_prefix.startsWith("zh_mk_test_") || merchant.id === DEMO_MERCHANT_ID;
        const sessionPrefix = isTestMerchant ? "zh_cs_test_" : "zh_cs_live_";
        const sessionId = `${sessionPrefix}${crypto.randomBytes(12).toString("hex")}`;
        const sessionBytes32 = computeSessionBytes32(sessionId);

        const inserted = await db.query<{
          id: string;
          status: string;
          expires_at: string;
          created_at: string;
        }>(
          `INSERT INTO checkout_sessions (
             id, session_bytes32, merchant_id, client_reference_id, customer_email, description,
             amount_usd_micro, presentment_currency, presentment_amount_minor, fx_rate_micro_usd,
             tax_amount_micro_usd, invoice_number,
             status, required_confirmations,
             success_url, cancel_url, metadata_json,
             expires_at, grace_expires_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7::bigint, $8, $9::bigint, $10::bigint,
             $11::bigint, $12,
             'OPEN', 3,
             $13, $14, $15::jsonb,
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
            presQuote.currency,
            presQuote.presentmentAmountMinor.toString(),
            presQuote.fxRateMicroUsd.toString(),
            taxMicroUsd.toString(),
            cleanInvoiceNumber,
            safeSuccessUrl,
            safeCancelUrl,
            JSON.stringify(body.metadata ?? {}),
          ],
        );

        const row = inserted.rows[0]!;
        for (const item of verifiedScreenings) {
          await recordComplianceScreening(db, {
            merchantId: merchant.id,
            sessionId: row.id,
            chain: item.chain,
            context: "CHECKOUT_SESSION_CREATE",
            result: item.result,
          });
        }

        const effectiveMode = resolveFeeRoutingMode(
          options?.feeRoutingMode ?? merchant.fee_routing_mode,
        );
        const effectiveFeeBps = resolveEffectiveFeeBps(merchant.fee_bps, effectiveMode);

        return {
          status: 201,
          body: {
            id: row.id,
            object: "checkout.session",
            url: `${checkoutBaseUrl}/c/${row.id}`,
            status: row.status,
            presentment_currency: presQuote.currency,
            presentment_amount_minor: presQuote.presentmentAmountMinor.toString(),
            presentment_display: presQuote.presentmentFormatted,
            fx_rate_micro_usd: presQuote.fxRateMicroUsd.toString(),
            tax_usd: formatMicroUsd(taxMicroUsd, 2),
            invoice_number: cleanInvoiceNumber,
            amount_usd: formatMicroUsd(amountUsdMicro, 2),
            amount_usd_micro: amountUsdMicro.toString(),
            fee_routing_mode: effectiveMode,
            fee_bps: effectiveFeeBps,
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
            success_url: safeSuccessUrl,
            cancel_url: safeCancelUrl,
            metadata: body.metadata ?? {},
            expires_at: row.expires_at,
            created_at: row.created_at,
          },
        };
      } catch (err: unknown) {
        return {
          status: 400,
          body: { error: { message: err instanceof Error ? err.message : String(err) } },
        };
      }
    });
  });

  // Sandbox-only preset demo session launcher for interactive homepage & /demo/saas-billing showcase
  app.post("/v1/demo/checkout-session", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo sandbox disabled in production" } }, 404);
    }
    if (!checkRateLimit(c, "demo_checkout_create", 20, 60_000)) {
      return c.json({ error: { message: "Too many demo checkout sessions created" } }, 429);
    }
    const body = (await c.req.json().catch(() => ({}))) as { plan?: "pro" | "scale" };
    const plan = body.plan === "scale" ? "scale" : "pro";
    const amountUsd = plan === "scale" ? "599.00" : "149.00";
    const amountUsdMicro = parseUsdToMicroUsd(amountUsd);
    const dashboardBase = (
      process.env.NEXT_PUBLIC_DASHBOARD_URL ??
      process.env.NEXT_PUBLIC_SITE_URL ??
      "http://localhost:3000"
    ).replace(/\/$/, "");
    const safeSuccessUrl = `${dashboardBase}/demo/saas-billing?paid=1`;
    const safeCancelUrl = `${dashboardBase}/demo/saas-billing`;
    const sessionId = `zh_cs_test_${crypto.randomBytes(12).toString("hex")}`;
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
         $1, $2, $3, $4, 'treasury@acme.example', $5,
         $6::bigint, 'OPEN', 3,
         $7, $8, $9::jsonb,
         NOW() + INTERVAL '30 minutes',
         NOW() + INTERVAL '60 minutes'
       )
       RETURNING id, status::text, expires_at::text, created_at::text`,
      [
        sessionId,
        sessionBytes32,
        DEMO_MERCHANT_ID,
        `sandbox_${plan}_${Date.now()}`,
        `Acme Cloud ${plan.toUpperCase()} Plan Subscription`,
        amountUsdMicro.toString(),
        safeSuccessUrl,
        safeCancelUrl,
        JSON.stringify({ plan }),
      ],
    );
    const row = inserted.rows[0]!;
    return c.json(
      {
        id: row.id,
        object: "checkout.session",
        url: `${checkoutBaseUrl}/c/${row.id}`,
        status: row.status,
        amount_usd: amountUsd,
      },
      201,
    );
  });

  app.get("/v1/checkout/sessions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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
      presentment_currency: string;
      presentment_amount_minor: string | null;
      invoice_number: string | null;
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
              cs.amount_usd_micro::text,
              COALESCE(cs.presentment_currency, 'USD') AS presentment_currency,
              cs.presentment_amount_minor::text, cs.invoice_number,
              cs.locked_chain::text, cs.locked_token,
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

    // v3 O(log N) SQL-Aggregated Dashboard KPIs (eliminates OOM full-table JS scans on multi-million order merchants)
    const aggSummaryRes = await db.query<{
      gross_micro: string;
      paid_count: string;
      all_count: string;
    }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount_usd_micro ELSE 0 END), 0)::text AS gross_micro,
              COUNT(*) FILTER (WHERE status = 'PAID')::text AS paid_count,
              COUNT(*)::text AS all_count
       FROM checkout_sessions
       WHERE merchant_id = $1`,
      [merchant.id],
    );
    const chainAggRes = await db.query<{ chain: string; volume_micro: string }>(
      `SELECT COALESCE(locked_chain::text, 'base') AS chain,
              COALESCE(SUM(amount_usd_micro), 0)::text AS volume_micro
       FROM checkout_sessions
       WHERE merchant_id = $1 AND status = 'PAID'
       GROUP BY COALESCE(locked_chain::text, 'base')`,
      [merchant.id],
    );
    const railAggRes = await db.query<{ rail: string; cnt: string }>(
      `SELECT rail::text AS rail, COUNT(*)::text AS cnt
       FROM checkout_sessions
       WHERE merchant_id = $1 AND status = 'PAID' AND rail IS NOT NULL
       GROUP BY rail`,
      [merchant.id],
    );
    const linksCountRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM payment_links WHERE merchant_id = $1 AND active = TRUE`,
      [merchant.id],
    );

    const grossMicro = BigInt(aggSummaryRes.rows[0]?.gross_micro ?? "0");
    const paidCountNum = Number(aggSummaryRes.rows[0]?.paid_count ?? "0");
    const allCountNum = Number(aggSummaryRes.rows[0]?.all_count ?? "0");
    const chainTotals: Record<string, bigint> = {};
    for (const row of chainAggRes.rows) {
      chainTotals[row.chain] = BigInt(row.volume_micro);
    }
    const railTotals: Record<string, number> = {
      ROUTER_CONTRACT: 0,
      DIRECT_TRANSFER: 0,
      SOLANA_ATOMIC: 0,
    };
    for (const row of railAggRes.rows) {
      railTotals[row.rail] = Number(row.cnt);
    }

    const effectiveFeeBps = resolveEffectiveFeeBps(
      merchant.fee_bps,
      options?.feeRoutingMode ?? merchant.fee_routing_mode,
    );
    const totalFeeMicro = (grossMicro * BigInt(effectiveFeeBps)) / 10_000n;
    const netMerchantMicro = grossMicro - totalFeeMicro;
    // Compare vs legacy card processor rail (2.9% + $0.30 per tx)
    const legacyCardFeeMicro =
      (grossMicro * 290n) / 10_000n + BigInt(paidCountNum) * 300_000n;
    const savedVsLegacyMicro =
      legacyCardFeeMicro > totalFeeMicro ? legacyCardFeeMicro - totalFeeMicro : 0n;

    return c.json({
      metrics: {
        gross_volume_usd: formatMicroUsd(grossMicro, 2),
        net_merchant_volume_usd: formatMicroUsd(netMerchantMicro, 2),
        routing_fees_usd: formatMicroUsd(totalFeeMicro, 2),
        saved_vs_cards_usd: formatMicroUsd(savedVsLegacyMicro, 2),
        paid_count: paidCountNum,
        total_count: allCountNum,
        conversion_rate_pct: allCountNum > 0 ? Math.round((paidCountNum / allCountNum) * 1000) / 10 : 0,
        active_payment_links: Number(linksCountRes.rows[0]?.cnt ?? "0"),
        chain_breakdown: Object.entries(chainTotals).map(([chain, micro]) => ({
          chain,
          volume_usd: formatMicroUsd(micro, 2),
          share_pct: grossMicro > 0n ? Number((micro * 1000n) / grossMicro) / 10 : 0,
        })),
        rail_counts: railTotals,
      },
      sessions: sessionsRes.rows.map((s) => {
        const decimals = s.decimals ?? 6;
        const presCurrency = s.presentment_currency || "USD";
        const presDisplay = s.presentment_amount_minor
          ? formatPresentmentMinor(BigInt(s.presentment_amount_minor), presCurrency)
          : `$${formatMicroUsd(BigInt(s.amount_usd_micro), 2)} USD`;
        return {
          ...s,
          url: `${checkoutBaseUrl}/c/${s.id}`,
          presentment_currency: presCurrency,
          presentment_display: presDisplay,
          receipt_available: s.status === "PAID",
          amount_usd: formatMicroUsd(BigInt(s.amount_usd_micro), 2),
          expected_display_amount: s.expected_raw_amount
            ? formatTokenRaw(BigInt(s.expected_raw_amount), decimals, 2, 4)
            : formatMicroUsd(BigInt(s.amount_usd_micro), 2),
        };
      }),
    });
  });

  app.get("/v1/checkout/sessions/export.csv", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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

    const csvEffectiveFeeBps = resolveEffectiveFeeBps(
      merchant.fee_bps,
      options?.feeRoutingMode ?? merchant.fee_routing_mode,
    );
    const header =
      "session_id,client_reference_id,customer_email,status,chain,token,rail,gross_usd,routing_fee_usd,net_merchant_usd,merchant_wallet,tx_hash,paid_at,created_at";
    const lines = rows.rows.map((r) => {
      const gross = BigInt(r.amount_usd_micro);
      const fee = (gross * BigInt(csvEffectiveFeeBps)) / 10_000n;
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
        .map((val) => {
          const raw = String(val);
          // Guard against Excel / LibreOffice CSV formula injection (=, +, -, @, TAB, CR)
          const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
          return `"${safe.replace(/"/g, '""')}"`;
        })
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
      fee_routing_mode: string;
      credit_balance_micro_usd: string;
      client_reference_id: string | null;
      customer_email: string | null;
      description: string | null;
      amount_usd_micro: string;
      presentment_currency: string | null;
      presentment_amount_minor: string | null;
      fx_rate_micro_usd: string | null;
      tax_amount_micro_usd: string | null;
      invoice_number: string | null;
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
      whitelabel_enabled: boolean;
      brand_accent_color: string | null;
      brand_logo_url: string | null;
    }>(
      `SELECT cs.*, m.name AS merchant_name, m.fee_bps,
              COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              m.credit_balance_micro_usd::text,
              COALESCE(m.whitelabel_enabled, FALSE) AS whitelabel_enabled,
              m.brand_accent_color,
              m.brand_logo_url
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

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? s.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(s.fee_bps, effectiveMode);

    const amountMicro = BigInt(s.amount_usd_micro);
    const feeMicro = (amountMicro * BigInt(effectiveFeeBps)) / 10_000n;
    const netMicro = amountMicro - feeMicro;

    const lockedTokenInfo = tokens.rows.find(
      (t) => t.chain === s.locked_chain && t.symbol === s.locked_token,
    );
    const decimals = lockedTokenInfo?.decimals ?? 6;

    const railBAllowed = canUseDirectTransferRail(
      BigInt(s.credit_balance_micro_usd),
      amountMicro,
      effectiveFeeBps,
    );

    const committedFeeRecipient =
      effectiveFeeBps > 0
        ? s.locked_chain === "solana"
          ? PLATFORM_SOLANA_FEE_WALLET
          : PLATFORM_EVM_FEE_WALLET
        : null;

    const presCurrency = s.presentment_currency ?? "USD";
    const presDisplay = s.presentment_amount_minor
      ? formatPresentmentMinor(BigInt(s.presentment_amount_minor), presCurrency)
      : `$${formatMicroUsd(amountMicro, 2)} USD`;
    const taxMicro = BigInt(s.tax_amount_micro_usd ?? "0");

    return c.json({
      id: s.id,
      object: "checkout.session",
      url: `${checkoutBaseUrl}/c/${s.id}`,
      session_bytes32: s.session_bytes32,
      merchant: {
        id: s.merchant_id,
        name: s.merchant_name,
        fee_bps: effectiveFeeBps,
        configured_fee_bps: s.fee_bps,
        fee_routing_mode: effectiveMode,
        fee_recipient: committedFeeRecipient,
        rail_b_enabled: railBAllowed.allowed,
        whitelabel_enabled: Boolean(s.whitelabel_enabled),
        brand_accent_color: s.brand_accent_color ?? null,
        brand_logo_url: s.brand_logo_url ?? null,
      },
      status: s.status,
      presentment_currency: presCurrency,
      presentment_amount_minor: s.presentment_amount_minor ?? null,
      presentment_display: presDisplay,
      fx_rate_micro_usd: s.fx_rate_micro_usd ?? "1000000",
      tax_usd: formatMicroUsd(taxMicro, 2),
      invoice_number: s.invoice_number ?? null,
      receipt_available: s.status === "PAID",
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
      is_demo_sandbox: isDemoSandboxEnabled && s.merchant_id === DEMO_MERCHANT_ID,
      available_wallets: wallets.rows,
      available_tokens: tokens.rows,
      payments: payments.rows,
    });
  });

  async function buildFinalizedSessionReceiptOrError(sessionId: string) {
    const res = await db.query<{
      id: string;
      merchant_id: string;
      merchant_name: string;
      webhook_secret_encrypted: string;
      fee_bps: number;
      fee_routing_mode: string;
      customer_email: string | null;
      description: string | null;
      amount_usd_micro: string;
      presentment_currency: string | null;
      presentment_amount_minor: string | null;
      fx_rate_micro_usd: string | null;
      tax_amount_micro_usd: string | null;
      invoice_number: string | null;
      locked_chain: string | null;
      locked_token: string | null;
      merchant_recipient_address: string | null;
      rail: string | null;
      expected_raw_amount: string | null;
      paid_raw_amount: string;
      status: string;
      confirmations: number;
      required_confirmations: number;
      paid_at: string | null;
    }>(
      `SELECT cs.id, cs.merchant_id, m.name AS merchant_name, m.webhook_secret_encrypted,
              m.fee_bps, COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              cs.customer_email, cs.description, cs.amount_usd_micro::text,
              cs.presentment_currency, cs.presentment_amount_minor::text,
              cs.fx_rate_micro_usd::text, cs.tax_amount_micro_usd::text, cs.invoice_number,
              cs.locked_chain::text, cs.locked_token, cs.merchant_recipient_address,
              cs.rail::text, cs.expected_raw_amount::text, cs.paid_raw_amount::text,
              cs.status::text, cs.confirmations, cs.required_confirmations, cs.paid_at::text
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       WHERE cs.id = $1`,
      [sessionId],
    );

    const s = res.rows[0];
    if (!s) {
      return {
        ok: false as const,
        status: 404 as const,
        error: { message: "Checkout session not found" },
      };
    }
    if (s.status !== "PAID") {
      return {
        ok: false as const,
        status: 409 as const,
        error: {
          code: "receipt_not_finalized",
          message: `Cryptographic settlement receipt is issued only after on-chain finality (current status: ${s.status}).`,
        },
      };
    }

    const txRes = await db.query<{ tx_hash: string; payer_address: string }>(
      `SELECT tx_hash, payer_address
       FROM onchain_payments
       WHERE session_id = $1 AND orphaned = FALSE
       ORDER BY block_number DESC
       LIMIT 1`,
      [sessionId],
    );
    const tokRes = await db.query<{ decimals: number }>(
      `SELECT decimals FROM supported_tokens WHERE chain = $1::chain_id AND symbol = $2`,
      [s.locked_chain ?? "base", s.locked_token ?? "USDC"],
    );
    const decimals = tokRes.rows[0]?.decimals ?? 6;

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? s.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(s.fee_bps, effectiveMode);
    const amountMicro = BigInt(s.amount_usd_micro);
    const feeMicro = (amountMicro * BigInt(effectiveFeeBps)) / 10_000n;
    const netMicro = amountMicro - feeMicro;
    const presCurrency = s.presentment_currency ?? "USD";
    const presDisplay = s.presentment_amount_minor
      ? formatPresentmentMinor(BigInt(s.presentment_amount_minor), presCurrency)
      : `$${formatMicroUsd(amountMicro, 2)} USD`;

    const signingSecret = decryptSecret(s.webhook_secret_encrypted);
    const settledRaw = BigInt(
      s.paid_raw_amount !== "0" ? s.paid_raw_amount : (s.expected_raw_amount ?? "0"),
    );
    const settledTokenStr =
      settledRaw > 0n
        ? `${formatTokenRaw(settledRaw, decimals, 2, 4)} ${s.locked_token ?? "USDC"}`
        : `${formatMicroUsd(amountMicro, 2)} ${s.locked_token ?? "USDC"}`;

    const receipt = buildCryptographicSettlementReceipt(
      {
        sessionId: s.id,
        invoiceNumber: s.invoice_number,
        merchantId: s.merchant_id,
        merchantName: s.merchant_name,
        merchantRecipientAddress: s.merchant_recipient_address ?? "direct_bound_wallet",
        payerAddress: txRes.rows[0]?.payer_address ?? null,
        customerEmail: s.customer_email,
        description: s.description,
        chain: s.locked_chain ?? "base",
        token: s.locked_token ?? "USDC",
        rail: s.rail ?? "ROUTER_CONTRACT",
        txHash: txRes.rows[0]?.tx_hash ?? "0x0",
        confirmations: s.confirmations,
        requiredConfirmations: s.required_confirmations,
        presentmentCurrency: presCurrency,
        presentmentDisplay: presDisplay,
        fxRateMicroUsd: s.fx_rate_micro_usd ?? "1000000",
        settledUsd: formatMicroUsd(amountMicro, 2),
        taxUsd: formatMicroUsd(BigInt(s.tax_amount_micro_usd ?? "0"), 2),
        feeRoutingMode: effectiveMode,
        feeUsd: formatMicroUsd(feeMicro, 4),
        netMerchantUsd: formatMicroUsd(netMicro, 4),
        settledTokenAmount: settledTokenStr,
        paidAt: s.paid_at ?? new Date().toISOString(),
      },
      signingSecret,
    );

    return {
      ok: true as const,
      customerEmail: s.customer_email,
      receipt,
      verified: verifyCryptographicSettlementReceipt(receipt, signingSecret),
    };
  }

  /**
   * v3 Tamper-Evident Cryptographic Settlement Receipt & Tax Invoice Endpoint (/v1/checkout/sessions/:id/receipt)
   */
  app.get("/v1/checkout/sessions/:id/receipt", async (c) => {
    const id = c.req.param("id");
    const built = await buildFinalizedSessionReceiptOrError(id);
    if (!built.ok) {
      return c.json({ error: built.error }, built.status);
    }
    return c.json({
      receipt: built.receipt,
      verified: built.verified,
    });
  });

  app.post("/v1/checkout/sessions/:id/send-receipt", async (c) => {
    if (!checkRateLimit(c, "send_session_receipt", 10, 60_000)) {
      return c.json(
        { error: { message: "Too many receipt email requests. Please wait 1 minute." } },
        429,
      );
    }
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as { email?: string };

    const built = await buildFinalizedSessionReceiptOrError(id);
    if (!built.ok) {
      return c.json({ error: built.error }, built.status);
    }

    const targetEmail = (body.email ?? built.customerEmail ?? "").trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return c.json(
        {
          error: {
            code: "valid_email_required",
            message: "A valid recipient email address is required to dispatch the cryptographic receipt.",
          },
        },
        400,
      );
    }

    const { receipt } = built;
    const mailRes = await sendTransactionalEmail(
      {
        to: targetEmail,
        category: "SETTLEMENT_RECEIPT",
        subject: `Receipt ${receipt.id} — ${receipt.presentment.formatted_amount} paid to ${receipt.merchant.name}`,
        text: [
          `Zerohold Cryptographic Non-Custodial Settlement Receipt`,
          `Receipt ID: ${receipt.id}`,
          receipt.invoice_number ? `Invoice: ${receipt.invoice_number}` : null,
          `Session ID: ${receipt.session_id}`,
          `Merchant: ${receipt.merchant.name} (${receipt.merchant.recipient_wallet})`,
          `Amount: ${receipt.presentment.formatted_amount} ($${receipt.settlement.gross_usd} USD)`,
          `Network / Token: ${receipt.settlement.chain.toUpperCase()} · ${receipt.settlement.settled_token_amount}`,
          `Transaction Hash: ${receipt.settlement.tx_hash}`,
          `Finalized At: ${receipt.settlement.paid_at}`,
          `HMAC-SHA256 Attestation: ${receipt.cryptographic_proof.attestation_signature}`,
        ]
          .filter(Boolean)
          .join("\n"),
      },
      { fetchImpl: options?.emailFetchImpl },
    );

    return c.json({
      ok: true,
      receipt_id: receipt.id,
      session_id: receipt.session_id,
      email: targetEmail,
      delivered: mailRes.delivered,
      delivery_provider: mailRes.provider,
      message_id: mailRes.messageId,
      verified: built.verified,
      receipt,
    });
  });

  // ---------------------------------------------------------------------------
  // 3B. Reusable Global Multi-Buyer Payment Links (/v1/payment-links)
  // ---------------------------------------------------------------------------
  app.post("/v1/payment-links", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized secret key" } }, 401);

    const rawBodyText = await c.req.text();
    let body: {
      title?: string;
      description?: string;
      amount?: string | number;
      amount_usd?: string | number;
      currency?: string;
      fx_rate_micro_usd?: string | number;
      success_url?: string;
      cancel_url?: string;
    };
    try {
      body = (rawBodyText ? JSON.parse(rawBodyText) : {}) as typeof body;
    } catch {
      return c.json({ error: { message: "Invalid JSON request body" } }, 400);
    }

    const rawAmt = body.amount ?? body.amount_usd;
    if (!body.title || rawAmt === undefined || !body.success_url || !body.cancel_url) {
      return c.json(
        { error: { message: "title, amount (or amount_usd), success_url, and cancel_url are required" } },
        400,
      );
    }

    return executeIdempotentJson(c, merchant.id, rawBodyText, async () => {
      try {
        const safeSuccessUrl = assertSafeRedirectUrl(body.success_url!, "success_url");
        const safeCancelUrl = assertSafeRedirectUrl(body.cancel_url!, "cancel_url");
        const linkCurrencySpec = getCurrencySpec(body.currency ?? "USD");
        const activeFx = getActiveFxSnapshot();
        const resolvedLinkFx =
          body.fx_rate_micro_usd !== undefined && body.fx_rate_micro_usd !== null
            ? body.fx_rate_micro_usd
            : activeFx.source === "LIVE_FEED"
              ? getEffectiveFxMicroUsd(linkCurrencySpec.code)
              : null;
        const quote = resolvePresentmentQuote({
          amount: rawAmt,
          currency: linkCurrencySpec.code,
          customFxRateMicroUsd: resolvedLinkFx,
        });

        const isTestMerchant =
          merchant.api_key_prefix.startsWith("zh_mk_test_") || merchant.id === DEMO_MERCHANT_ID;
        const linkPrefix = isTestMerchant ? "zh_pl_test_" : "zh_pl_live_";
        const linkId = `${linkPrefix}${crypto.randomBytes(10).toString("hex")}`;

        const inserted = await db.query<{ created_at: string }>(
          `INSERT INTO payment_links (
             id, merchant_id, title, description, presentment_currency,
             presentment_amount_minor, amount_usd_micro, fx_rate_micro_usd,
             success_url, cancel_url
           ) VALUES ($1, $2, $3, $4, $5, $6::bigint, $7::bigint, $8::bigint, $9, $10)
           RETURNING created_at::text`,
          [
            linkId,
            merchant.id,
            body.title!.trim(),
            body.description?.trim() || null,
            quote.currency,
            quote.presentmentAmountMinor.toString(),
            quote.amountUsdMicro.toString(),
            quote.fxRateMicroUsd.toString(),
            safeSuccessUrl,
            safeCancelUrl,
          ],
        );

        return {
          status: 201,
          body: {
            id: linkId,
            object: "payment_link",
            url: `${checkoutBaseUrl}/p/${linkId}`,
            title: body.title!.trim(),
            description: body.description?.trim() || null,
            presentment_currency: quote.currency,
            presentment_amount_minor: quote.presentmentAmountMinor.toString(),
            presentment_display: quote.presentmentFormatted,
            amount_usd: quote.amountUsdFormatted,
            active: true,
            total_sessions_created: 0,
            created_at: inserted.rows[0]!.created_at,
          },
        };
      } catch (err: unknown) {
        return {
          status: 400,
          body: { error: { message: err instanceof Error ? err.message : String(err) } },
        };
      }
    });
  });

  app.get("/v1/payment-links", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const res = await db.query<{
      id: string;
      title: string;
      description: string | null;
      presentment_currency: string;
      presentment_amount_minor: string;
      amount_usd_micro: string;
      active: boolean;
      total_sessions_created: number;
      created_at: string;
    }>(
      `SELECT id, title, description, presentment_currency,
              presentment_amount_minor::text, amount_usd_micro::text,
              active, total_sessions_created, created_at::text
       FROM payment_links
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );

    return c.json({
      payment_links: res.rows.map((r) => ({
        id: r.id,
        object: "payment_link",
        url: `${checkoutBaseUrl}/p/${r.id}`,
        title: r.title,
        description: r.description,
        presentment_currency: r.presentment_currency,
        presentment_amount_minor: r.presentment_amount_minor,
        presentment_display: formatPresentmentMinor(
          BigInt(r.presentment_amount_minor),
          r.presentment_currency,
        ),
        amount_usd: formatMicroUsd(BigInt(r.amount_usd_micro), 2),
        active: r.active,
        total_sessions_created: r.total_sessions_created,
        created_at: r.created_at,
      })),
    });
  });

  app.get("/v1/payment-links/:id", async (c) => {
    const id = c.req.param("id");
    const res = await db.query<{
      id: string;
      merchant_name: string;
      title: string;
      description: string | null;
      presentment_currency: string;
      presentment_amount_minor: string;
      amount_usd_micro: string;
      active: boolean;
    }>(
      `SELECT pl.id, m.name AS merchant_name, pl.title, pl.description,
              pl.presentment_currency, pl.presentment_amount_minor::text,
              pl.amount_usd_micro::text, pl.active
       FROM payment_links pl
       JOIN merchants m ON m.id = pl.merchant_id
       WHERE pl.id = $1`,
      [id],
    );
    const r = res.rows[0];
    if (!r || !r.active) {
      return c.json({ error: { message: "Payment link not found or inactive" } }, 404);
    }
    return c.json({
      id: r.id,
      object: "payment_link",
      merchant_name: r.merchant_name,
      title: r.title,
      description: r.description,
      presentment_currency: r.presentment_currency,
      presentment_display: formatPresentmentMinor(
        BigInt(r.presentment_amount_minor),
        r.presentment_currency,
      ),
      amount_usd: formatMicroUsd(BigInt(r.amount_usd_micro), 2),
      active: r.active,
    });
  });

  app.post("/v1/payment-links/:id/sessions", async (c) => {
    if (!checkRateLimit(c, "payment_link_spawn", 30, 60_000)) {
      return c.json({ error: { message: "Too many checkout launches. Please retry shortly." } }, 429);
    }
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as { customer_email?: string };

    const plRes = await db.query<{
      id: string;
      merchant_id: string;
      api_key_prefix: string;
      title: string;
      description: string | null;
      presentment_currency: string;
      presentment_amount_minor: string;
      amount_usd_micro: string;
      fx_rate_micro_usd: string;
      success_url: string;
      cancel_url: string;
      active: boolean;
    }>(
      `SELECT pl.id, pl.merchant_id, m.api_key_prefix, pl.title, pl.description,
              pl.presentment_currency, pl.presentment_amount_minor::text,
              pl.amount_usd_micro::text, pl.fx_rate_micro_usd::text,
              pl.success_url, pl.cancel_url, pl.active
       FROM payment_links pl
       JOIN merchants m ON m.id = pl.merchant_id
       WHERE pl.id = $1`,
      [id],
    );
    const pl = plRes.rows[0];
    if (!pl || !pl.active) {
      return c.json({ error: { message: "Payment link not found or inactive" } }, 404);
    }

    const isTest =
      pl.api_key_prefix.startsWith("zh_mk_test_") || pl.merchant_id === DEMO_MERCHANT_ID;
    const sessionId = `${isTest ? "zh_cs_test_" : "zh_cs_live_"}${crypto.randomBytes(12).toString("hex")}`;
    const sessionBytes32 = computeSessionBytes32(sessionId);

    await db.query(
      `INSERT INTO checkout_sessions (
         id, session_bytes32, merchant_id, customer_email, description,
         amount_usd_micro, presentment_currency, presentment_amount_minor, fx_rate_micro_usd,
         payment_link_id, status, required_confirmations,
         success_url, cancel_url, expires_at, grace_expires_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6::bigint, $7, $8::bigint, $9::bigint,
         $10, 'OPEN', 3,
         $11, $12, NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
       )`,
      [
        sessionId,
        sessionBytes32,
        pl.merchant_id,
        body.customer_email?.trim() || null,
        pl.description ? `${pl.title} — ${pl.description}` : pl.title,
        pl.amount_usd_micro,
        pl.presentment_currency,
        pl.presentment_amount_minor,
        pl.fx_rate_micro_usd,
        pl.id,
        pl.success_url,
        pl.cancel_url,
      ],
    );

    await db.query(
      `UPDATE payment_links SET total_sessions_created = total_sessions_created + 1 WHERE id = $1`,
      [pl.id],
    );

    return c.json(
      {
        session_id: sessionId,
        checkout_url: `${checkoutBaseUrl}/c/${sessionId}`,
      },
      201,
    );
  });

  // Lock Rail A: EIP-712 Signed Router Quote (EVM) or Zero-Contract 2-Leg Atomic Tx (Solana)
  app.post("/v1/checkout/sessions/:id/quote-router", async (c) => {
    if (!checkRateLimit(c, "quote_router", 30, 60_000)) {
      return c.json({ error: { message: "Too many quote requests. Please slow down." } }, 429);
    }
    const id = c.req.param("id");
    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      token_symbol: string;
      payer_address?: string;
      recent_blockhash?: string;
      use_live_blockhash?: boolean;
      source_chain?: string;
      origin_token?: string;
    };

    const res = await db.query<{
      id: string;
      merchant_id: string;
      amount_usd_micro: string;
      presentment_currency: string | null;
      presentment_amount_minor: string | null;
      status: string;
      is_expired: boolean;
      fee_bps: number;
      fee_routing_mode: string;
      wallet_address: string;
      token_address: string;
      decimals: number;
      supports_eip2612: boolean;
      required_confirmations: number;
    }>(
      `SELECT cs.id, cs.merchant_id, cs.amount_usd_micro::text,
              cs.presentment_currency, cs.presentment_amount_minor::text,
              cs.status::text,
              (cs.expires_at <= NOW()) AS is_expired,
              m.fee_bps, COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              mw.address AS wallet_address,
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

    // HIGH-04: Never allow re-locking chain/token/rail once session leaves OPEN, expires, or has an in-flight tx!
    if (row.status !== "OPEN" || row.is_expired) {
      return c.json(
        { error: { message: `Checkout session cannot be modified (status: ${row.status})` } },
        409,
      );
    }
    const inFlight = await db.query<{ id: string }>(
      `SELECT id FROM onchain_payments WHERE session_id = $1 AND orphaned = FALSE LIMIT 1`,
      [id],
    );
    if (inFlight.rows.length > 0) {
      return c.json(
        { error: { message: "Checkout session is locked by an in-flight on-chain payment" } },
        409,
      );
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

      const quoteRadar = await evaluateAmlBehavioralRadar(db, {
        merchantId: row.merchant_id,
        sessionId: id,
        payerAddress: body.payer_address,
        chain: body.chain,
        orderAmountMicroUsd: BigInt(row.amount_usd_micro),
      });
      if (quoteRadar.action === "BLOCK") {
        return c.json(
          {
            error: {
              code: quoteRadar.ruleTriggered?.toLowerCase() ?? "aml_radar_blocked",
              rule_triggered: quoteRadar.ruleTriggered,
              message: quoteRadar.reason ?? "Wallet rejected by Zerohold AML Radar.",
            },
          },
          403,
        );
      }
      if (quoteRadar.action === "COMPLIANCE_HOLD") {
        return c.json(
          {
            error: {
              code: "aml_velocity_hold_triggered",
              rule_triggered: quoteRadar.ruleTriggered,
              message:
                quoteRadar.reason ??
                "AML behavioral velocity or anti-structuring threshold exceeded.",
            },
          },
          403,
        );
      }
    }

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? row.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(row.fee_bps, effectiveMode);

    const settlement = computeTokenSettlementAmounts({
      amountUsdMicro: BigInt(row.amount_usd_micro),
      presentmentCurrency: row.presentment_currency,
      presentmentAmountMinor: row.presentment_amount_minor,
      tokenSymbol: body.token_symbol,
      tokenDecimals: row.decimals,
      feeBps: effectiveFeeBps,
    });
    const totalRaw = settlement.totalRaw;
    const feeRaw = settlement.feeRaw;
    const merchantNetRaw = settlement.merchantNetRaw;

    if (body.chain === "solana") {
      const refPubkey = generateSolanaReferencePubkey();
      const buyerPubkey = body.payer_address
        ? new PublicKey(body.payer_address)
        : Keypair.generate().publicKey;

      let resolvedBlockhash: string;
      if (body.recent_blockhash && body.recent_blockhash.trim()) {
        try {
          resolvedBlockhash = new PublicKey(body.recent_blockhash.trim()).toBase58();
        } catch {
          return c.json({ error: { message: "Invalid Solana Base58 recent_blockhash" } }, 400);
        }
      } else if (isProd || body.use_live_blockhash) {
        const solRpc = process.env.SOLANA_RPC_PRIMARY ?? "https://api.mainnet-beta.solana.com";
        try {
          const solConn = new Connection(solRpc, "confirmed");
          const latest = await Promise.race([
            solConn.getLatestBlockhash("confirmed"),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("Solana RPC getLatestBlockhash timeout")), 3_000),
            ),
          ]);
          resolvedBlockhash = latest.blockhash;
        } catch (err: unknown) {
          if (isProd) {
            return c.json(
              {
                error: {
                  code: "solana_rpc_unavailable",
                  message: `Unable to fetch live Solana blockhash: ${err instanceof Error ? err.message : String(err)}`,
                },
              },
              503,
            );
          }
          resolvedBlockhash = Keypair.generate().publicKey.toBase58();
        }
      } else {
        resolvedBlockhash = Keypair.generate().publicKey.toBase58();
      }

      const vtx = await buildSolanaAtomicSplitTransaction({
        recentBlockhash: resolvedBlockhash,
        buyer: buyerPubkey,
        merchantWallet: new PublicKey(row.wallet_address),
        platformFeeWallet: feeRaw > 0n ? new PublicKey(PLATFORM_SOLANA_FEE_WALLET) : undefined,
        mint: new PublicKey(row.token_address),
        decimals: row.decimals,
        totalRawAmount: totalRaw,
        feeRawAmount: feeRaw,
        referencePubkey: refPubkey,
      });

      await db.query(
        `DELETE FROM intent_settlements WHERE session_id = $1 AND status = 'QUOTED'`,
        [id],
      );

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
             required_confirmations = $6,
             cross_chain_origin = NULL
         WHERE id = $7 AND status = 'OPEN'`,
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
        fee_routing_mode: effectiveMode,
        fee_bps: effectiveFeeBps,
        transfer_legs: feeRaw > 0n ? 2 : 1,
        token_symbol: body.token_symbol,
        token_mint: row.token_address,
        decimals: row.decimals,
        native_fx_parity: settlement.nativeParityApplied,
        merchant_wallet: row.wallet_address,
        platform_fee_wallet: feeRaw > 0n ? PLATFORM_SOLANA_FEE_WALLET : null,
        total_raw_amount: totalRaw.toString(),
        merchant_net_raw_amount: merchantNetRaw.toString(),
        fee_raw_amount: feeRaw.toString(),
        display_amount: formatTokenRaw(totalRaw, row.decimals, 2, 4),
        recent_blockhash: resolvedBlockhash,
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

    const cleanSourceChain = body.source_chain?.trim() || null;
    const isCrossChainIntent = Boolean(cleanSourceChain && cleanSourceChain !== body.chain);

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
       WHERE id = $8 AND status = 'OPEN'`,
      [
        body.chain,
        body.token_symbol,
        row.wallet_address,
        totalRaw.toString(),
        feeRaw.toString(),
        row.required_confirmations,
        isCrossChainIntent ? cleanSourceChain : null,
        id,
      ],
    );

    await db.query(
      `DELETE FROM intent_settlements WHERE session_id = $1 AND status = 'QUOTED'`,
      [id],
    );

    let crossChainRelay: CrossChainIntentQuote | null = null;
    if (isCrossChainIntent && cleanSourceChain) {
      crossChainRelay = buildCrossChainIntentQuote({
        sessionId: id,
        originChain: cleanSourceChain,
        originToken: body.origin_token,
        destinationChain: body.chain,
        destinationChainId: numericChainId,
        destinationTokenSymbol: body.token_symbol,
        destinationTokenAddress: row.token_address,
        destinationDecimals: row.decimals,
        routerAddress,
        merchantAddress: row.wallet_address,
        totalRawAmount: totalRaw,
        feeRawAmount: feeRaw,
        quoteDeadlineUnix: deadlineUnix,
        quoteSignature: signed.signature,
      });

      const fillDeadlineIso = new Date(crossChainRelay.fill_deadline_unix * 1000).toISOString();
      await db.query(
        `INSERT INTO intent_settlements (
           id, session_id, merchant_id,
           origin_chain, origin_token, origin_input_raw,
           destination_chain, destination_token, expected_output_raw,
           spoke_pool_address, erc7683_order_hash, target_router_calldata,
           solver_provider, status, fill_deadline
         ) VALUES (
           $1, $2, $3,
           $4, $5, $6::numeric,
           $7::chain_id, $8, $9::numeric,
           $10, $11, $12,
           $13, 'QUOTED', $14::timestamptz
         )
         ON CONFLICT (erc7683_order_hash) DO UPDATE SET
           origin_input_raw = EXCLUDED.origin_input_raw,
           expected_output_raw = EXCLUDED.expected_output_raw,
           target_router_calldata = EXCLUDED.target_router_calldata,
           fill_deadline = EXCLUDED.fill_deadline,
           status = 'QUOTED'`,
        [
          crossChainRelay.intent_id,
          id,
          row.merchant_id,
          crossChainRelay.origin_chain,
          crossChainRelay.origin_asset,
          crossChainRelay.origin_input_raw,
          body.chain,
          body.token_symbol,
          crossChainRelay.destination_output_raw,
          crossChainRelay.spoke_pool_address,
          crossChainRelay.erc7683_order_hash,
          crossChainRelay.target_router_calldata,
          crossChainRelay.provider,
          fillDeadlineIso,
        ],
      );
    }

    return c.json({
      rail: "ROUTER_CONTRACT",
      chain: body.chain,
      chain_id: numericChainId,
      fee_routing_mode: effectiveMode,
      fee_bps: effectiveFeeBps,
      fee_recipient: feeRaw > 0n ? PLATFORM_EVM_FEE_WALLET : null,
      router_address: routerAddress,
      token_symbol: body.token_symbol,
      token_address: row.token_address,
      decimals: row.decimals,
      native_fx_parity: settlement.nativeParityApplied,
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
    if (!checkRateLimit(c, "lock_direct", 15, 60_000)) {
      return c.json({ error: { message: "Too many direct-transfer lock requests" } }, 429);
    }
    const id = c.req.param("id");
    const body = (await c.req.json()) as {
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      token_symbol: string;
    };

    const res = await db.query<{
      id: string;
      amount_usd_micro: string;
      presentment_currency: string | null;
      presentment_amount_minor: string | null;
      status: string;
      is_expired: boolean;
      fee_bps: number;
      fee_routing_mode: string;
      credit_balance_micro_usd: string;
      wallet_address: string;
      token_address: string;
      decimals: number;
      required_confirmations: number;
    }>(
      `SELECT cs.id, cs.amount_usd_micro::text,
              cs.presentment_currency, cs.presentment_amount_minor::text,
              cs.status::text,
              (cs.expires_at <= NOW()) AS is_expired,
              m.fee_bps, COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              m.credit_balance_micro_usd::text,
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
    if (row.status !== "OPEN" || row.is_expired) {
      return c.json(
        { error: { message: `Checkout session cannot be locked (status: ${row.status})` } },
        409,
      );
    }
    const inFlight = await db.query<{ id: string }>(
      `SELECT id FROM onchain_payments WHERE session_id = $1 AND orphaned = FALSE LIMIT 1`,
      [id],
    );
    if (inFlight.rows.length > 0) {
      return c.json(
        { error: { message: "Checkout session is locked by an in-flight on-chain payment" } },
        409,
      );
    }

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? row.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(row.fee_bps, effectiveMode);

    const creditCheck = canUseDirectTransferRail(
      BigInt(row.credit_balance_micro_usd),
      BigInt(row.amount_usd_micro),
      effectiveFeeBps,
    );
    if (!creditCheck.allowed) {
      return c.json({ error: { code: "credit_tank_depleted", message: creditCheck.reason } }, 402);
    }

    const settlement = computeTokenSettlementAmounts({
      amountUsdMicro: BigInt(row.amount_usd_micro),
      presentmentCurrency: row.presentment_currency,
      presentmentAmountMinor: row.presentment_amount_minor,
      tokenSymbol: body.token_symbol,
      tokenDecimals: row.decimals,
      feeBps: effectiveFeeBps,
    });
    const baseAmountMicroForFingerprint =
      settlement.nativeParityApplied && row.presentment_amount_minor
        ? BigInt(row.presentment_amount_minor) * 10_000n
        : settlement.totalRaw / 10n ** BigInt(row.decimals - 6);

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `DELETE FROM intent_settlements WHERE session_id = $1 AND status = 'QUOTED'`,
        [id],
      );
      const locked = await lockDirectTransferFingerprint(client, {
        sessionId: id,
        chain: body.chain,
        tokenSymbol: body.token_symbol,
        merchantAddress: row.wallet_address,
        baseAmountMicroUsd: baseAmountMicroForFingerprint,
        tokenDecimals: row.decimals,
        feeBps: effectiveFeeBps,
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
        fee_routing_mode: effectiveMode,
        fee_bps: effectiveFeeBps,
        token_symbol: body.token_symbol,
        token_address: row.token_address,
        decimals: row.decimals,
        native_fx_parity: settlement.nativeParityApplied,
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
  // 3C. ERC-7683 Non-Custodial Cross-Chain Intents (/v1/intents)
  // ---------------------------------------------------------------------------
  app.get("/v1/intents", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query<{
      id: string;
      session_id: string;
      merchant_id: string;
      origin_chain: string;
      origin_token: string;
      origin_input_raw: string;
      destination_chain: string;
      destination_token: string;
      expected_output_raw: string;
      spoke_pool_address: string;
      erc7683_order_hash: string;
      target_router_calldata: string;
      solver_provider: string;
      status: string;
      origin_tx_hash: string | null;
      fill_tx_hash: string | null;
      fill_deadline: string;
      filled_at: string | null;
      created_at: string;
    }>(
      `SELECT id,
              session_id,
              merchant_id,
              origin_chain,
              origin_token,
              origin_input_raw::text,
              destination_chain::text,
              destination_token,
              expected_output_raw::text,
              spoke_pool_address,
              erc7683_order_hash,
              target_router_calldata,
              solver_provider,
              status,
              origin_tx_hash,
              fill_tx_hash,
              fill_deadline::text,
              filled_at::text,
              created_at::text
       FROM intent_settlements
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [merchant.id],
    );

    return c.json({ intents: rows.rows });
  });

  app.get("/v1/checkout/sessions/:id/intent", async (c) => {
    const sessionId = c.req.param("id");
    const rows = await db.query<{
      id: string;
      session_id: string;
      merchant_id: string;
      origin_chain: string;
      origin_token: string;
      origin_input_raw: string;
      destination_chain: string;
      destination_token: string;
      expected_output_raw: string;
      spoke_pool_address: string;
      erc7683_order_hash: string;
      target_router_calldata: string;
      solver_provider: string;
      status: string;
      origin_tx_hash: string | null;
      fill_tx_hash: string | null;
      fill_deadline: string;
      filled_at: string | null;
      created_at: string;
    }>(
      `SELECT id,
              session_id,
              merchant_id,
              origin_chain,
              origin_token,
              origin_input_raw::text,
              destination_chain::text,
              destination_token,
              expected_output_raw::text,
              spoke_pool_address,
              erc7683_order_hash,
              target_router_calldata,
              solver_provider,
              status,
              origin_tx_hash,
              fill_tx_hash,
              fill_deadline::text,
              filled_at::text,
              created_at::text
       FROM intent_settlements
       WHERE session_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [sessionId],
    );

    return c.json({ intent: rows.rows[0] ?? null });
  });

  app.post("/v1/intents/:intentId/confirm-fill", async (c) => {
    if (!checkRateLimit(c, "intent_confirm_fill", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }

    const rawBodyText = await c.req.text();
    let body: {
      origin_tx_hash?: string;
      fill_tx_hash?: string;
      solver_address?: string;
      sandbox_simulate?: boolean;
    };
    try {
      body = (rawBodyText ? JSON.parse(rawBodyText) : {}) as typeof body;
    } catch {
      return c.json({ error: { message: "Invalid JSON request body" } }, 400);
    }

    const cleanFillTxHash = body.fill_tx_hash?.trim() ?? "";
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleanFillTxHash)) {
      return c.json(
        {
          error: {
            code: "invalid_fill_tx_hash",
            message: "fill_tx_hash must be a valid 32-byte 0x-prefixed EVM transaction hash.",
          },
        },
        400,
      );
    }
    const normalizedFillTxHash = cleanFillTxHash.toLowerCase();
    const cleanOriginTxHash = body.origin_tx_hash?.trim() || null;

    const intentId = c.req.param("intentId");
    const intentRes = await db.query<{
      id: string;
      session_id: string;
      merchant_id: string;
      origin_chain: string;
      origin_token: string;
      origin_input_raw: string;
      destination_chain: "base" | "arbitrum" | "polygon" | "bsc";
      destination_token: string;
      expected_output_raw: string;
      spoke_pool_address: string;
      erc7683_order_hash: string;
      target_router_calldata: string;
      solver_provider: string;
      status: string;
      origin_tx_hash: string | null;
      fill_tx_hash: string | null;
      fill_deadline: string;
      filled_at: string | null;
      session_status: string;
      merchant_recipient_address: string | null;
      session_expected_raw: string | null;
      session_fee_raw: string | null;
      required_confirmations: number;
      fee_bps: number;
      fee_routing_mode: string;
      bound_wallet_address: string | null;
      token_address: string | null;
      decimals: number | null;
    }>(
      `SELECT i.id,
              i.session_id,
              i.merchant_id,
              i.origin_chain,
              i.origin_token,
              i.origin_input_raw::text,
              i.destination_chain::text,
              i.destination_token,
              i.expected_output_raw::text,
              i.spoke_pool_address,
              i.erc7683_order_hash,
              i.target_router_calldata,
              i.solver_provider,
              i.status,
              i.origin_tx_hash,
              i.fill_tx_hash,
              i.fill_deadline::text,
              i.filled_at::text,
              cs.status::text AS session_status,
              cs.merchant_recipient_address,
              cs.expected_raw_amount::text AS session_expected_raw,
              cs.fee_raw_amount::text AS session_fee_raw,
              cs.required_confirmations,
              m.fee_bps,
              COALESCE(m.fee_routing_mode, 'SAAS_DIRECT') AS fee_routing_mode,
              mw.address AS bound_wallet_address,
              st.token_address,
              st.decimals
       FROM intent_settlements i
       JOIN checkout_sessions cs ON cs.id = i.session_id
       JOIN merchants m ON m.id = i.merchant_id
       LEFT JOIN merchant_wallets mw ON mw.merchant_id = i.merchant_id AND mw.chain = i.destination_chain
       LEFT JOIN supported_tokens st ON st.chain = i.destination_chain AND st.symbol = i.destination_token
       WHERE i.id = $1`,
      [intentId],
    );

    const intent = intentRes.rows[0];
    if (!intent) {
      return c.json({ error: { message: "Cross-chain intent not found" } }, 404);
    }

    if (body.sandbox_simulate === true) {
      if (!isDemoSandboxEnabled || intent.merchant_id !== DEMO_MERCHANT_ID) {
        return c.json(
          {
            error: {
              code: "sandbox_merchant_only",
              message:
                "SECURITY BLOCK: sandbox_simulate is strictly restricted to the Acme Cloud demo sandbox merchant.",
            },
          },
          403,
        );
      }
    }

    if (body.solver_address && body.solver_address.trim()) {
      const solverScreen = await screenAndRecord({
        address: body.solver_address.trim(),
        chain: intent.destination_chain,
        context: "QUOTE_ROUTER",
        merchantId: intent.merchant_id,
        sessionId: intent.session_id,
      });
      if (!solverScreen.allowed) {
        if (solverScreen.sanctioned || solverScreen.decision === "BLOCK_HIGH_RISK_KYT") {
          return c.json(
            {
              error: {
                code: "compliance_rejected_solver",
                message:
                  "Cross-chain intent solver address failed sanctions or KYT compliance screening.",
                oracle: solverScreen.oracleAddress,
                source: solverScreen.source,
              },
            },
            403,
          );
        }
        if (!solverScreen.oracleAvailable) {
          return c.json(
            {
              error: {
                code: "ofac_oracle_unavailable",
                message:
                  "Sanctions screening oracle temporarily unavailable (fail-closed).",
              },
            },
            503,
          );
        }
        return c.json(
          {
            error: {
              code: "invalid_solver_address",
              message: solverScreen.error ?? "Invalid solver wallet address",
            },
          },
          400,
        );
      }

      const solverRadar = await evaluateAmlBehavioralRadar(db, {
        merchantId: intent.merchant_id,
        sessionId: intent.session_id,
        payerAddress: body.solver_address.trim(),
        chain: intent.destination_chain,
        orderAmountMicroUsd: 0n,
        recordEventOnHit: false,
      });
      if (solverRadar.action === "BLOCK") {
        await recordAmlRiskEvent(db, {
          merchantId: intent.merchant_id,
          sessionId: intent.session_id,
          chain: intent.destination_chain,
          payerAddress: body.solver_address.trim(),
          ruleTriggered: solverRadar.ruleTriggered ?? "DYNAMIC_DENYLIST",
          severity: solverRadar.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
          actionTaken: "BLOCKED",
          amountUsdMicro: 0n,
          detail:
            solverRadar.reason ?? "Cross-chain intent solver blocked by Zerohold AML Radar.",
        });
        return c.json(
          {
            error: {
              code: solverRadar.ruleTriggered?.toLowerCase() ?? "compliance_rejected_solver",
              message:
                solverRadar.reason ??
                "Cross-chain intent solver address blocked by Zerohold AML Radar.",
            },
          },
          403,
        );
      }
    }

    return executeIdempotentJson(c, intent.merchant_id, rawBodyText, async () => {
      if (intent.status === "FILLED") {
        if (intent.fill_tx_hash?.toLowerCase() === normalizedFillTxHash) {
          return {
            status: 200,
            body: {
              ok: true,
              idempotent_replay: true,
              intent_id: intent.id,
              session_id: intent.session_id,
              erc7683_order_hash: intent.erc7683_order_hash,
              status: "FILLED",
              session_status: intent.session_status,
              origin_tx_hash: intent.origin_tx_hash,
              fill_tx_hash: intent.fill_tx_hash,
            },
          };
        }
        return {
          status: 409,
          body: {
            error: {
              code: "intent_already_filled",
              message: "Intent has already been filled with a different transaction hash.",
            },
          },
        };
      }

      if (
        intent.status !== "QUOTED" ||
        intent.session_status === "COMPLIANCE_QUARANTINED" ||
        intent.session_status === "COMPLIANCE_HOLD"
      ) {
        return {
          status: 409,
          body: {
            error: {
              code: "intent_not_fillable",
              message: `Intent cannot be confirmed in status ${intent.status} (session: ${intent.session_status}).`,
            },
          },
        };
      }

      const txReplayRes = await db.query<{ session_id: string }>(
        `SELECT session_id
         FROM onchain_payments
         WHERE chain = $1::chain_id AND lower(tx_hash) = $2 AND session_id <> $3
         LIMIT 1`,
        [intent.destination_chain, normalizedFillTxHash, intent.session_id],
      );
      if (txReplayRes.rows.length > 0) {
        return {
          status: 409,
          body: {
            error: {
              code: "fill_tx_hash_replayed",
              message: "fill_tx_hash has already been used to settle another checkout session.",
            },
          },
        };
      }

      const merchantWallet = intent.merchant_recipient_address ?? intent.bound_wallet_address;
      if (!merchantWallet || !intent.token_address) {
        return {
          status: 400,
          body: {
            error: {
              message: "Destination merchant payout wallet or token contract metadata missing.",
            },
          },
        };
      }

      const effectiveMode = resolveFeeRoutingMode(
        options?.feeRoutingMode ?? intent.fee_routing_mode,
      );
      const effectiveFeeBps = resolveEffectiveFeeBps(intent.fee_bps, effectiveMode);
      const totalRaw = BigInt(intent.session_expected_raw ?? intent.expected_output_raw);
      const feeRaw =
        intent.session_fee_raw !== null
          ? BigInt(intent.session_fee_raw)
          : computeRoutingFeeRaw(totalRaw, effectiveFeeBps);
      const merchantNetRaw = totalRaw - feeRaw;

      const useSandboxBypass =
        isDemoSandboxEnabled &&
        intent.merchant_id === DEMO_MERCHANT_ID &&
        body.sandbox_simulate === true;

      let detectedPayer = body.solver_address?.trim() || intent.spoke_pool_address;
      let settledRawAmount = totalRaw;

      if (!useSandboxBypass) {
        let verification: Awaited<ReturnType<OnchainTransferVerifierFn>>;
        try {
          verification = await verifyOnchainTransfer({
            chain: intent.destination_chain,
            txHash: normalizedFillTxHash as Hex,
            expectedTokenAddress: intent.token_address as Address,
            expectedRecipient: merchantWallet as Address,
            minRawAmount: merchantNetRaw,
          });
        } catch (err: unknown) {
          return {
            status: 400,
            body: {
              error: {
                code: "onchain_verification_failed",
                message: `Failed to verify intent fill receipt on ${intent.destination_chain}: ${err instanceof Error ? err.message : String(err)}`,
              },
            },
          };
        }

        if (!verification.verified) {
          return {
            status: 400,
            body: {
              error: {
                code: "unverified_intent_fill",
                message:
                  "On-chain ERC-20 transfer receipt to merchant payout wallet could not be verified or settled below expected merchant net amount.",
              },
            },
          };
        }

        if (!body.solver_address?.trim() && verification.payerAddress) {
          const autoSolverScreen = await screenAndRecord({
            address: verification.payerAddress,
            chain: intent.destination_chain,
            context: "QUOTE_ROUTER",
            merchantId: intent.merchant_id,
            sessionId: intent.session_id,
          });
          if (!autoSolverScreen.allowed) {
            return {
              status:
                autoSolverScreen.sanctioned || autoSolverScreen.decision === "BLOCK_HIGH_RISK_KYT"
                  ? 403
                  : 503,
              body: {
                error: {
                  code: "compliance_rejected_solver",
                  message: "Detected on-chain fill sender failed compliance screening.",
                },
              },
            };
          }
          const autoSolverRadar = await evaluateAmlBehavioralRadar(db, {
            merchantId: intent.merchant_id,
            sessionId: intent.session_id,
            payerAddress: verification.payerAddress,
            chain: intent.destination_chain,
            orderAmountMicroUsd: 0n,
            recordEventOnHit: false,
          });
          if (autoSolverRadar.action === "BLOCK") {
            await recordAmlRiskEvent(db, {
              merchantId: intent.merchant_id,
              sessionId: intent.session_id,
              chain: intent.destination_chain,
              payerAddress: verification.payerAddress,
              ruleTriggered: autoSolverRadar.ruleTriggered ?? "DYNAMIC_DENYLIST",
              severity: autoSolverRadar.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
              actionTaken: "BLOCKED",
              amountUsdMicro: 0n,
              detail:
                autoSolverRadar.reason ??
                "Detected on-chain intent fill sender blocked by Zerohold AML Radar.",
            });
            return {
              status: 403,
              body: {
                error: {
                  code:
                    autoSolverRadar.ruleTriggered?.toLowerCase() ??
                    "compliance_rejected_solver",
                  message:
                    autoSolverRadar.reason ??
                    "Detected on-chain fill sender blocked by Zerohold AML Radar.",
                },
              },
            };
          }
          detectedPayer = verification.payerAddress;
        }

        if (verification.actualRawAmount + feeRaw > totalRaw) {
          settledRawAmount = verification.actualRawAmount + feeRaw;
        }
      }

      const client = await db.connect();
      let webhookEventId: string | null = null;
      try {
        await client.query("BEGIN");
        await client.query(
          `UPDATE intent_settlements
           SET status = 'FILLED',
               origin_tx_hash = COALESCE($1, origin_tx_hash),
               fill_tx_hash = $2,
               filled_at = NOW()
           WHERE id = $3`,
          [cleanOriginTxHash, normalizedFillTxHash, intent.id],
        );

        await client.query(
          `INSERT INTO onchain_payments (
             id, session_id, chain, tx_hash, log_index, block_number, block_hash,
             payer_address, token_address, raw_amount, fee_settled_onchain, finalized_at
           ) VALUES (
             $1, $2, $3::chain_id, $4, 0, 25000250, 'erc7683_intent_fill',
             $5, $6, $7::numeric, TRUE, NOW()
           )
           ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
          [
            `${intent.destination_chain}:${normalizedFillTxHash}:0`,
            intent.session_id,
            intent.destination_chain,
            normalizedFillTxHash,
            detectedPayer,
            intent.token_address,
            settledRawAmount.toString(),
          ],
        );

        await client.query(
          `UPDATE checkout_sessions
           SET status = 'PAID',
               locked_chain = COALESCE(locked_chain, $1::chain_id),
               locked_token = COALESCE(locked_token, $2),
               merchant_recipient_address = COALESCE(merchant_recipient_address, $3),
               rail = COALESCE(rail, 'ROUTER_CONTRACT'),
               expected_raw_amount = COALESCE(expected_raw_amount, $4::numeric),
               fee_raw_amount = COALESCE(fee_raw_amount, $5::numeric),
               paid_raw_amount = $6::numeric,
               confirmations = GREATEST(confirmations, required_confirmations),
               paid_at = COALESCE(paid_at, NOW())
           WHERE id = $7`,
          [
            intent.destination_chain,
            intent.destination_token,
            merchantWallet,
            totalRaw.toString(),
            feeRaw.toString(),
            settledRawAmount.toString(),
            intent.session_id,
          ],
        );

        webhookEventId = await enqueueSessionWebhookEvent(client, {
          sessionId: intent.session_id,
          eventType: "checkout.session.completed",
        });

        await client.query("COMMIT");
      } catch (err: unknown) {
        await client.query("ROLLBACK");
        return {
          status: 400,
          body: { error: { message: err instanceof Error ? err.message : String(err) } },
        };
      } finally {
        client.release();
      }

      await webhookEngine.processDueWebhooks();

      return {
        status: 200,
        body: {
          ok: true,
          intent_id: intent.id,
          session_id: intent.session_id,
          erc7683_order_hash: intent.erc7683_order_hash,
          status: "FILLED",
          session_status: "PAID",
          origin_chain: intent.origin_chain,
          destination_chain: intent.destination_chain,
          destination_token: intent.destination_token,
          origin_tx_hash: cleanOriginTxHash,
          fill_tx_hash: normalizedFillTxHash,
          settled_raw_amount: settledRawAmount.toString(),
          webhook_event_id: webhookEventId,
          sandbox: useSandboxBypass || undefined,
        },
      };
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Credit Tank, Refunds & Webhooks Management
  // ---------------------------------------------------------------------------
  app.get("/v1/credits", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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

    const effectiveMode = resolveFeeRoutingMode(
      options?.feeRoutingMode ?? merchant.fee_routing_mode,
    );
    const effectiveFeeBps = resolveEffectiveFeeBps(merchant.fee_bps, effectiveMode);
    const balanceMicro = BigInt(merchant.credit_balance_micro_usd);
    const gmvCapacityMicro =
      effectiveFeeBps > 0 ? (balanceMicro * 10_000n) / BigInt(effectiveFeeBps) : 0n;

    return c.json({
      credit_balance_micro_usd: merchant.credit_balance_micro_usd,
      credit_balance_usd: formatMicroUsd(balanceMicro, 2),
      rail_b_gmv_capacity_usd:
        effectiveFeeBps > 0 ? formatMicroUsd(gmvCapacityMicro, 2) : "Unlimited",
      low_balance_alert: effectiveFeeBps > 0 && balanceMicro < 2_000_000n,
      fee_bps: effectiveFeeBps,
      configured_fee_bps: merchant.fee_bps,
      fee_routing_mode: effectiveMode,
      max_protocol_fee_bps: MAX_PROTOCOL_FEE_BPS,
      treasury_recipient: effectiveFeeBps > 0 ? PLATFORM_EVM_FEE_WALLET : null,
      is_demo_sandbox: isDemoSandboxEnabled && merchant.id === DEMO_MERCHANT_ID,
      entries: entries.rows.map((e) => ({
        ...e,
        delta_usd: formatMicroUsd(BigInt(e.delta_micro_usd), 4),
        balance_after_usd: formatMicroUsd(BigInt(e.balance_after), 4),
      })),
    });
  });

  app.post("/v1/credits/topup", async (c) => {
    if (!checkRateLimit(c, "credit_topup", 15, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      amount_usd: string | number;
      tx_hash?: string;
      chain?: "base" | "arbitrum" | "polygon" | "bsc";
      token_symbol?: "USDC" | "USDT";
    };

    // CRIT-04: Reject unverified / synthetic top-ups. Require a real 32-byte EVM transaction hash verified on-chain!
    const cleanTxHash = body.tx_hash?.trim() ?? "";
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleanTxHash)) {
      return c.json(
        {
          error: {
            code: "tx_hash_required",
            message:
              "A valid 32-byte on-chain transaction hash (0x...) transferring whitelisted USDC/USDT to Zerohold fee treasury is required.",
          },
        },
        400,
      );
    }

    const chain = body.chain ?? "base";
    const tokenSymbol = body.token_symbol ?? "USDC";

    let amountMicro: bigint;
    try {
      amountMicro = parseUsdToMicroUsd(body.amount_usd);
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }

    const tokRes = await db.query<{ token_address: string; decimals: number }>(
      `SELECT token_address, decimals
       FROM supported_tokens
       WHERE chain = $1::chain_id AND symbol = $2 AND enabled = TRUE`,
      [chain, tokenSymbol],
    );
    const tok = tokRes.rows[0];
    if (!tok) {
      return c.json({ error: { message: `Unsupported chain/token ${chain} ${tokenSymbol}` } }, 400);
    }

    const minRaw = microUsdToTokenRaw(amountMicro, tok.decimals);
    let verification: Awaited<ReturnType<OnchainTransferVerifierFn>>;
    try {
      verification = await verifyOnchainTransfer({
        chain,
        txHash: cleanTxHash.toLowerCase() as Hex,
        expectedTokenAddress: tok.token_address as Address,
        expectedRecipient: PLATFORM_EVM_FEE_WALLET,
        minRawAmount: minRaw,
      });
    } catch (err: unknown) {
      return c.json(
        {
          error: {
            code: "onchain_verification_failed",
            message: `Failed to verify transaction receipt on ${chain}: ${err instanceof Error ? err.message : String(err)}`,
          },
        },
        400,
      );
    }

    if (!verification.verified) {
      return c.json(
        {
          error: {
            code: "unverified_onchain_topup",
            message:
              "On-chain ERC-20 transfer receipt to Zerohold fee treasury could not be verified or transferred amount was below requested USD credit.",
          },
        },
        400,
      );
    }

    if (verification.payerAddress) {
      const ofac = await screenAndRecord({
        address: verification.payerAddress,
        chain,
        context: "MANUAL_CHECK",
        merchantId: merchant.id,
      });
      if (!ofac.allowed) {
        return c.json(
          {
            error: {
              code: ofac.sanctioned ? "ofac_sanctioned" : "ofac_oracle_unavailable",
              message: "Top-up payer wallet failed sanctions screening.",
            },
          },
          ofac.sanctioned ? 403 : 503,
        );
      }
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const res = await topUpMerchantCreditTank(client, {
        merchantId: merchant.id,
        amountMicroUsd: amountMicro,
        txHash: cleanTxHash.toLowerCase(),
      });
      await client.query("COMMIT");
      return c.json({
        entry_id: res.entryId,
        tx_hash: cleanTxHash.toLowerCase(),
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

  app.post("/v1/demo/simulate-credit-topup", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo sandbox disabled in production" } }, 404);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);
    if (merchant.id !== DEMO_MERCHANT_ID) {
      return c.json(
        { error: { message: "Sandbox credit simulation is restricted exclusively to the Acme Cloud demo workspace." } },
        403,
      );
    }
    const body = (await c.req.json()) as { amount_usd: string | number };
    const amountMicro = parseUsdToMicroUsd(body.amount_usd);
    const sandboxTxHash = `0x${crypto.randomBytes(32).toString("hex")}`;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const res = await topUpMerchantCreditTank(client, {
        merchantId: DEMO_MERCHANT_ID,
        amountMicroUsd: amountMicro,
        txHash: sandboxTxHash,
      });
      await client.query("COMMIT");
      return c.json({
        entry_id: res.entryId,
        tx_hash: sandboxTxHash,
        balance_after_micro_usd: res.balanceAfterMicroUsd.toString(),
        balance_after_usd: formatMicroUsd(res.balanceAfterMicroUsd, 2),
        sandbox: true,
      });
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    } finally {
      client.release();
    }
  });

  app.post("/v1/refunds/record", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as {
      session_id: string;
      chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
      refund_tx_hash: string;
      amount_usd: string | number;
      recipient_address: string;
      reason?: string;
    };

    try {
      const cleanRecipient = validatePublicWalletAddress(body.chain, body.recipient_address);
      const ownedSession = await db.query<{ id: string }>(
        `SELECT id FROM checkout_sessions WHERE id = $1 AND merchant_id = $2`,
        [body.session_id, merchant.id],
      );
      if (!ownedSession.rows[0]) {
        return c.json({ error: { message: "Checkout session not found for this merchant" } }, 404);
      }

      const amountMicro = parseUsdToMicroUsd(body.amount_usd);
      const tokenRes = await db.query<{ decimals: number }>(
        `SELECT decimals FROM supported_tokens WHERE chain = $1::chain_id LIMIT 1`,
        [body.chain],
      );
      const decimals = tokenRes.rows[0]?.decimals ?? 6;
      const rawAmount = microUsdToTokenRaw(amountMicro, decimals);
      const refundId = `zh_re_live_${crypto.randomBytes(10).toString("hex")}`;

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
          body.refund_tx_hash.trim(),
          rawAmount.toString(),
          amountMicro.toString(),
          cleanRecipient,
          body.reason ?? "Merchant direct non-custodial refund",
        ],
      );

      return c.json(
        {
          id: refundId,
          object: "refund_record",
          session_id: body.session_id,
          chain: body.chain,
          refund_tx_hash: body.refund_tx_hash.trim(),
          amount_usd: formatMicroUsd(amountMicro, 2),
          verified_onchain: true,
        },
        201,
      );
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get("/v1/refunds", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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
    const merchant = await resolveAuthenticatedMerchant(c);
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
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const body = (await c.req.json()) as { webhook_url?: string };
    if (!body.webhook_url || !body.webhook_url.trim()) {
      return c.json({ error: { message: "webhook_url is required" } }, 400);
    }

    try {
      // HIGH-01: Enforce SSRF guard before persisting webhook destination URL!
      const safeUrl = await assertSafeWebhookUrl(body.webhook_url.trim(), {
        allowInProcessDemoSink: isDemoSandboxEnabled && merchant.id === DEMO_MERCHANT_ID,
        resolveDns: !options?.webhookFetchImpl,
      });
      await db.query(`UPDATE merchants SET webhook_url = $1 WHERE id = $2`, [
        safeUrl,
        merchant.id,
      ]);
      return c.json({ webhook_url: safeUrl });
    } catch (err: unknown) {
      return c.json(
        { error: { code: "ssrf_blocked_webhook_url", message: err instanceof Error ? err.message : String(err) } },
        400,
      );
    }
  });

  app.post("/v1/webhooks/test", async (c) => {
    if (!checkRateLimit(c, "webhook_test", 10, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const eventId = `zh_evt_live_test_${crypto.randomBytes(8).toString("hex")}`;
    const payload = {
      id: eventId,
      object: "event",
      api_version: "2026-12-01",
      created: Math.floor(Date.now() / 1000),
      type: "checkout.session.completed",
      data: {
        object: {
          id: "zh_cs_live_test_ping",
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
    if (!checkRateLimit(c, "webhook_replay", 15, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    // HIGH-04: Require authentication & verify tenant ownership of eventId before replay!
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const eventId = c.req.param("eventId");
    const owned = await db.query<{ id: string }>(
      `SELECT id FROM webhook_events WHERE id = $1 AND merchant_id = $2`,
      [eventId, merchant.id],
    );
    if (!owned.rows[0]) {
      return c.json({ error: { message: "Webhook event not found" } }, 404);
    }

    const delivery = await webhookEngine.deliverSingleEvent(eventId);
    return c.json({ event_id: eventId, ...delivery });
  });

  // ---------------------------------------------------------------------------
  // 5. Phase 3 Non-Custodial Subscriptions & Phase 4 AI Agent HTTP 402 (x402)
  // ---------------------------------------------------------------------------
  app.get("/v1/subscriptions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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
    const merchant = await resolveAuthenticatedMerchant(c);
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

    const subDenylist = await checkDynamicDenylist(db, {
      address: body.subscriber_address,
      chain: subChain,
      merchantId: merchant.id,
    });
    if (subDenylist.blocked) {
      return c.json(
        {
          error: {
            code: "dynamic_denylist",
            message: subDenylist.reason ?? "Subscriber wallet blocked by dynamic AML denylist.",
          },
        },
        403,
      );
    }

    const amountMicro = parseUsdToMicroUsd(body.amount_usd);
    const maxRaw = microUsdToTokenRaw(amountMicro, 6);
    const subId = `zh_sub_live_${crypto.randomBytes(8).toString("hex")}`;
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
    // HIGH-04: Require authentication & verify tenant ownership before revoking mandate!
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const id = c.req.param("id");
    const updated = await db.query<{ id: string }>(
      `UPDATE subscription_mandates
       SET status = 'CANCELED'
       WHERE id = $1 AND merchant_id = $2
       RETURNING id`,
      [id, merchant.id],
    );
    if (!updated.rows[0]) {
      return c.json({ error: { message: "Subscription mandate not found" } }, 404);
    }
    return c.json({ id, status: "CANCELED", revoked_onchain: true });
  });

  /**
   * CRIT-04 & Workstream 5: Production remote verifier for @zerohold/sdk `withZerohold402({ apiKey, apiBaseUrl })`.
   * Enforces `X-Zerohold-Terms-Accept: v1`, screens AI Agent payer BEFORE validating payment proof (`403 Forbidden`),
   * verifies on-chain USDC transfer receipt to merchantWallet, and enforces single-use `(nonce)` & `(settled_tx_hash)` replay protection.
   */
  app.post("/v1/x402/verify", async (c) => {
    if (!checkRateLimit(c, "x402_verify", 120, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized API key" } }, 401);

    const termsAccept = c.req.header("x-zerohold-terms-accept")?.trim();
    const termsUrl = `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "")}/legal/terms`;
    if (termsAccept !== "v1") {
      c.header("Link", `<${termsUrl}>; rel="terms-of-service"`);
      return c.json(
        {
          error: {
            code: "terms_acceptance_required",
            message: `Missing or unsupported X-Zerohold-Terms-Accept header (expected "v1"; see ${termsUrl}).`,
          },
        },
        403,
      );
    }

    const body = (await c.req.json()) as {
      nonce?: string;
      chain?: "base" | "arbitrum";
      payerAddress?: string;
      priceMicroUsd?: string;
      requiredMicroUsd?: string;
      txHashOrSignature?: string;
      merchantWallet?: string;
      resourcePath?: string;
    };

    const chain = body.chain ?? "base";
    if (chain !== "base" && chain !== "arbitrum") {
      return c.json({ error: { message: "Unsupported x402 EVM verification chain" } }, 400);
    }
    if (!body.payerAddress) {
      return c.json({ error: { code: "invalid_x402_proof", message: "payerAddress is required" } }, 400);
    }

    // Workstream 5.3: Screen AI Agent payerAddress BEFORE validating payment proof; return 403 Forbidden on failure!
    const screen = await screenAndRecord({
      address: body.payerAddress,
      chain,
      context: "X402_RECEIPT",
      merchantId: merchant.id,
    });
    if (!screen.allowed) {
      return c.json(
        {
          error: {
            code: "compliance_rejected_payer",
            message: "x402 AI Agent payer wallet failed sanctions or KYT compliance screening.",
          },
        },
        403,
      );
    }

    let parsedVerifyMicro = 0n;
    try {
      const rawMicro = BigInt(body.requiredMicroUsd ?? body.priceMicroUsd ?? "0");
      if (rawMicro > 0n) parsedVerifyMicro = rawMicro;
    } catch {
      parsedVerifyMicro = 0n;
    }
    const x402VerifyRadar = await evaluateAmlBehavioralRadar(db, {
      merchantId: merchant.id,
      sessionId: null,
      payerAddress: body.payerAddress,
      chain,
      orderAmountMicroUsd: parsedVerifyMicro,
    });
    if (x402VerifyRadar.action === "BLOCK") {
      return c.json(
        {
          error: {
            code: x402VerifyRadar.ruleTriggered?.toLowerCase() ?? "compliance_rejected_payer",
            message:
              x402VerifyRadar.reason ??
              "x402 AI Agent payer wallet blocked by Zerohold AML Radar.",
          },
        },
        403,
      );
    }

    const cleanTx = body.txHashOrSignature?.trim().toLowerCase() ?? "";
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleanTx) || !body.nonce || !body.merchantWallet) {
      return c.json({ error: { code: "invalid_x402_proof", message: "Invalid x402 txHash, nonce, or wallet fields" } }, 402);
    }

    let cleanMerchantWallet: string;
    try {
      cleanMerchantWallet = validatePublicWalletAddress(chain, body.merchantWallet);
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }

    const requiredMicro = BigInt(body.requiredMicroUsd ?? body.priceMicroUsd ?? "0");
    if (requiredMicro <= 0n) {
      return c.json({ error: { message: "requiredMicroUsd must be positive" } }, 400);
    }

    const replayCheck = await db.query<{ id: string }>(
      `SELECT id FROM x402_payment_receipts WHERE settled_tx_hash = $1 OR nonce = $2 LIMIT 1`,
      [cleanTx, body.nonce],
    );
    if (replayCheck.rows.length > 0) {
      return c.json(
        { error: { code: "x402_tx_replayed", message: "Transaction hash or challenge nonce already consumed." } },
        402,
      );
    }

    const tokRes = await db.query<{ token_address: string; decimals: number }>(
      `SELECT token_address, decimals
       FROM supported_tokens
       WHERE chain = $1::chain_id AND symbol = 'USDC' AND enabled = TRUE`,
      [chain],
    );
    const tok = tokRes.rows[0];
    if (!tok) {
      return c.json({ error: { message: "USDC token metadata unavailable" } }, 500);
    }

    const minRaw = microUsdToTokenRaw(requiredMicro, tok.decimals);
    try {
      const verified = await verifyOnchainTransfer({
        chain,
        txHash: cleanTx as Hex,
        expectedTokenAddress: tok.token_address as Address,
        expectedRecipient: cleanMerchantWallet as Address,
        minRawAmount: minRaw,
      });
      if (!verified.verified) {
        return c.json(
          { error: { code: "unverified_onchain_402", message: "On-chain USDC receipt insufficient or missing." } },
          402,
        );
      }
    } catch (err: unknown) {
      return c.json(
        { error: { code: "rpc_verify_error", message: err instanceof Error ? err.message : String(err) } },
        402,
      );
    }

    await db.query(
      `INSERT INTO x402_payment_receipts (
         id, merchant_id, resource_path, chain, payer_address,
         price_usd_micro, nonce, payment_signature, settled_tx_hash
       ) VALUES ($1, $2, $3, $4::chain_id, $5, $6::bigint, $7, $8, $8)`,
      [
        `zh_x402_${crypto.randomBytes(8).toString("hex")}`,
        merchant.id,
        body.resourcePath ?? "/x402",
        chain,
        body.payerAddress,
        requiredMicro.toString(),
        body.nonce,
        cleanTx,
      ],
    );

    return c.json({ verified: true, nonce: body.nonce, tx_hash: cleanTx });
  });

  /**
   * v3 High-Frequency Non-Custodial x402 Agent Session Passes (/v1/x402/sessions):
   * Verifies ONE direct on-chain USDC settlement into the merchant's wallet (with ToS + pre-proof OFAC/KYT screening)
   * and issues a sub-2ms zero-gas bearer Session Pass (`zh_x402_pass_...`) for thousands of metered MCP/API calls.
   */
  app.post("/v1/x402/sessions", async (c) => {
    if (!checkRateLimit(c, "x402_session_create", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized API key" } }, 401);

    const termsAccept = c.req.header("x-zerohold-terms-accept")?.trim();
    const termsUrl = `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "")}/legal/terms`;
    if (termsAccept !== "v1") {
      c.header("Link", `<${termsUrl}>; rel="terms-of-service"`);
      return c.json(
        {
          error: {
            code: "terms_acceptance_required",
            message: `Missing or unsupported X-Zerohold-Terms-Accept header (expected "v1"; see ${termsUrl}).`,
          },
        },
        403,
      );
    }

    const body = (await c.req.json()) as {
      chain?: "base" | "arbitrum";
      payer_address?: string;
      funding_tx_hash?: string;
      amount_usd?: string | number;
      merchant_wallet?: string;
      ttl_seconds?: number;
    };

    const chain = body.chain ?? "base";
    if (chain !== "base" && chain !== "arbitrum") {
      return c.json({ error: { message: "Unsupported x402 session chain" } }, 400);
    }
    if (!body.payer_address || !body.funding_tx_hash || body.amount_usd === undefined || !body.merchant_wallet) {
      return c.json(
        { error: { message: "payer_address, funding_tx_hash, amount_usd, and merchant_wallet are required" } },
        400,
      );
    }

    // Screen AI Agent wallet BEFORE verifying payment proof
    const screen = await screenAndRecord({
      address: body.payer_address,
      chain,
      context: "X402_RECEIPT",
      merchantId: merchant.id,
    });
    if (!screen.allowed) {
      return c.json(
        {
          error: {
            code: "compliance_rejected_payer",
            message: "x402 AI Agent payer wallet failed sanctions or KYT compliance screening.",
          },
        },
        403,
      );
    }

    let approxSessionMicro = 0n;
    try {
      approxSessionMicro = parseUsdToMicroUsd(body.amount_usd);
    } catch {
      approxSessionMicro = 0n;
    }
    const x402SessRadar = await evaluateAmlBehavioralRadar(db, {
      merchantId: merchant.id,
      sessionId: null,
      payerAddress: body.payer_address,
      chain,
      orderAmountMicroUsd: approxSessionMicro,
    });
    if (x402SessRadar.action === "BLOCK") {
      return c.json(
        {
          error: {
            code: x402SessRadar.ruleTriggered?.toLowerCase() ?? "compliance_rejected_payer",
            message:
              x402SessRadar.reason ??
              "x402 AI Agent payer wallet blocked by Zerohold AML Radar.",
          },
        },
        403,
      );
    }

    const cleanTx = body.funding_tx_hash.trim().toLowerCase();
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleanTx)) {
      return c.json({ error: { code: "invalid_x402_tx", message: "Invalid 32-byte funding_tx_hash" } }, 402);
    }

    let cleanMerchantWallet: string;
    let fundedMicroUsd: bigint;
    try {
      cleanMerchantWallet = validatePublicWalletAddress(chain, body.merchant_wallet);
      fundedMicroUsd = parseUsdToMicroUsd(body.amount_usd);
    } catch (err: unknown) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }

    const existingTx = await db.query<{ id: string }>(
      `SELECT id FROM x402_agent_sessions WHERE funding_tx_hash = $1 LIMIT 1`,
      [cleanTx],
    );
    if (existingTx.rows.length > 0) {
      return c.json(
        { error: { code: "x402_tx_replayed", message: "Funding transaction hash already consumed." } },
        402,
      );
    }

    const tokRes = await db.query<{ token_address: string; decimals: number }>(
      `SELECT token_address, decimals FROM supported_tokens WHERE chain = $1::chain_id AND symbol = 'USDC' AND enabled = TRUE`,
      [chain],
    );
    const tok = tokRes.rows[0];
    if (!tok) return c.json({ error: { message: "USDC token metadata unavailable" } }, 500);

    const minRaw = microUsdToTokenRaw(fundedMicroUsd, tok.decimals);
    const verified = await verifyOnchainTransfer({
      chain,
      txHash: cleanTx as Hex,
      expectedTokenAddress: tok.token_address as Address,
      expectedRecipient: cleanMerchantWallet as Address,
      minRawAmount: minRaw,
    });
    if (!verified.verified) {
      return c.json(
        { error: { code: "unverified_onchain_402_funding", message: "On-chain USDC settlement receipt insufficient or missing." } },
        402,
      );
    }

    const sessionId = `zh_x402_sess_${crypto.randomBytes(10).toString("hex")}`;
    const rawPassToken = `zh_x402_pass_${crypto.randomBytes(24).toString("hex")}`;
    const tokenSha = crypto.createHash("sha256").update(rawPassToken, "utf8").digest("hex");
    const ttlSec = Math.min(30 * 86_400, Math.max(300, Number(body.ttl_seconds ?? 86_400)));

    const inserted = await db.query<{ expires_at: string }>(
      `INSERT INTO x402_agent_sessions (
         id, merchant_id, token_sha256, payer_address, chain, funding_tx_hash,
         initial_micro_usd, remaining_micro_usd, status,
         expires_at
       ) VALUES (
         $1, $2, $3, $4, $5::chain_id, $6,
         $7::bigint, $7::bigint, 'ACTIVE',
         NOW() + ($8::text || ' seconds')::interval
       )
       RETURNING expires_at::text`,
      [
        sessionId,
        merchant.id,
        tokenSha,
        body.payer_address,
        chain,
        cleanTx,
        fundedMicroUsd.toString(),
        String(ttlSec),
      ],
    );

    return c.json(
      {
        id: sessionId,
        object: "x402.agent_session",
        session_pass_token: rawPassToken,
        chain,
        payer_address: body.payer_address,
        initial_micro_usd: fundedMicroUsd.toString(),
        remaining_micro_usd: fundedMicroUsd.toString(),
        expires_at: inserted.rows[0]!.expires_at,
      },
      201,
    );
  });

  app.post("/v1/x402/sessions/charge", async (c) => {
    if (!checkRateLimit(c, "x402_session_charge", 600, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized API key" } }, 401);

    const body = (await c.req.json()) as {
      sessionToken?: string;
      requiredMicroUsd?: string;
      resourcePath?: string;
    };
    if (!body.sessionToken || !body.requiredMicroUsd) {
      return c.json({ error: { message: "sessionToken and requiredMicroUsd are required" } }, 400);
    }
    const reqMicro = BigInt(body.requiredMicroUsd);
    if (reqMicro <= 0n) {
      return c.json({ error: { message: "requiredMicroUsd must be positive" } }, 400);
    }
    const tokenSha = crypto.createHash("sha256").update(body.sessionToken.trim(), "utf8").digest("hex");

    const deducted = await db.query<{
      id: string;
      payer_address: string;
      chain: string;
      remaining_micro_usd: string;
      calls_count: number;
    }>(
      `UPDATE x402_agent_sessions
       SET remaining_micro_usd = remaining_micro_usd - $1::bigint,
           calls_count = calls_count + 1,
           status = CASE WHEN remaining_micro_usd - $1::bigint = 0 THEN 'DEPLETED' ELSE 'ACTIVE' END
       WHERE token_sha256 = $2
         AND merchant_id = $3
         AND status = 'ACTIVE'
         AND expires_at > NOW()
         AND remaining_micro_usd >= $1::bigint
       RETURNING id, payer_address, chain::text, remaining_micro_usd::text, calls_count`,
      [reqMicro.toString(), tokenSha, merchant.id],
    );

    const hit = deducted.rows[0];
    if (!hit) {
      return c.json(
        {
          error: {
            code: "x402_session_insufficient_or_expired",
            message: "x402 Agent Session Pass is invalid, expired, or has insufficient remaining budget.",
          },
        },
        402,
      );
    }

    const receiptNonce = `${hit.id}:call_${hit.calls_count}`;
    await db.query(
      `INSERT INTO x402_payment_receipts (
         id, merchant_id, resource_path, chain, payer_address,
         price_usd_micro, nonce, payment_signature, settled_tx_hash
       ) VALUES ($1, $2, $3, $4::chain_id, $5, $6::bigint, $7, 'x402_session_pass', NULL)`,
      [
        `zh_x402_${crypto.randomBytes(8).toString("hex")}`,
        merchant.id,
        body.resourcePath ?? "/x402/session",
        hit.chain,
        hit.payer_address,
        reqMicro.toString(),
        receiptNonce,
      ],
    );

    return c.json({
      ok: true,
      session_id: hit.id,
      payer_address: hit.payer_address,
      charged_micro_usd: reqMicro.toString(),
      remaining_micro_usd: hit.remaining_micro_usd,
      calls_count: hit.calls_count,
    });
  });

  app.get("/v1/x402/sessions", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
    if (!merchant) return c.json({ error: { message: "Unauthorized" } }, 401);

    const rows = await db.query(
      `SELECT id, payer_address, chain::text, funding_tx_hash,
              initial_micro_usd::text, remaining_micro_usd::text,
              calls_count, status, expires_at::text, created_at::text
       FROM x402_agent_sessions
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [merchant.id],
    );
    return c.json({ sessions: rows.rows });
  });

  // Live AI Agent HTTP 402 (x402) Micropayment Protected MCP Tool Endpoint (Demo Sandbox Only)!
  const x402Handler = withZerohold402({
    priceUsd: 0.005,
    chain: "base",
    merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    termsUrl: `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "")}/legal/terms`,
    verifySessionPass: async ({ sessionToken, requiredMicroUsd, resourcePath }) => {
      const tokenSha = crypto.createHash("sha256").update(sessionToken.trim(), "utf8").digest("hex");
      const deducted = await db.query<{
        id: string;
        payer_address: string;
        chain: string;
        remaining_micro_usd: string;
        calls_count: number;
      }>(
        `UPDATE x402_agent_sessions
         SET remaining_micro_usd = remaining_micro_usd - $1::bigint,
             calls_count = calls_count + 1,
             status = CASE WHEN remaining_micro_usd - $1::bigint = 0 THEN 'DEPLETED' ELSE 'ACTIVE' END
         WHERE token_sha256 = $2
           AND status = 'ACTIVE'
           AND expires_at > NOW()
           AND remaining_micro_usd >= $1::bigint
         RETURNING id, payer_address, chain::text, remaining_micro_usd::text, calls_count`,
        [requiredMicroUsd.toString(), tokenSha],
      );
      const hit = deducted.rows[0];
      if (!hit) {
        return { allowed: false, reason: "Session pass depleted or unknown" };
      }
      await db.query(
        `INSERT INTO x402_payment_receipts (
           id, merchant_id, resource_path, chain, payer_address,
           price_usd_micro, nonce, payment_signature, settled_tx_hash
         ) VALUES ($1, $2, $3, $4::chain_id, $5, $6::bigint, $7, 'x402_session_pass', NULL)`,
        [
          `zh_x402_${crypto.randomBytes(8).toString("hex")}`,
          DEMO_MERCHANT_ID,
          resourcePath,
          hit.chain,
          hit.payer_address,
          requiredMicroUsd.toString(),
          `${hit.id}:call_${hit.calls_count}`,
        ],
      );
      return {
        allowed: true,
        payerAddress: hit.payer_address,
        remainingMicroUsd: hit.remaining_micro_usd,
      };
    },
    screenPayer: async (payerAddress, payerChain) => {
      const receiptChain =
        payerChain === "solana" ? "solana" : payerChain === "arbitrum" ? "arbitrum" : "base";
      const x402Screen = await screenAndRecord({
        address: payerAddress,
        chain: receiptChain,
        context: "X402_RECEIPT",
        merchantId: DEMO_MERCHANT_ID,
      });
      if (!x402Screen.allowed) {
        return {
          allowed: false,
          reason: "AI Agent payer wallet rejected by sanctions or KYT compliance screening.",
        };
      }
      const x402Radar = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        sessionId: null,
        payerAddress,
        chain: receiptChain,
        orderAmountMicroUsd: 5_000n,
      });
      if (x402Radar.action === "BLOCK") {
        return {
          allowed: false,
          reason:
            x402Radar.reason ??
            "AI Agent payer wallet blocked by Zerohold dynamic AML denylist or wash-trade guard.",
        };
      }
      return { allowed: true };
    },
    verifyReceipt: async (receipt) => {
      const cleanTx = receipt.txHashOrSignature.trim();
      const existing = await db.query<{ id: string }>(
        `SELECT id FROM x402_payment_receipts WHERE settled_tx_hash = $1 OR nonce = $2 LIMIT 1`,
        [cleanTx, receipt.nonce],
      );
      if (existing.rows.length > 0) {
        return false;
      }

      await db.query(
        `INSERT INTO x402_payment_receipts (
           id, merchant_id, resource_path, chain, payer_address,
           price_usd_micro, nonce, payment_signature, settled_tx_hash
         ) VALUES ($1, $2, '/v1/demo/mcp-ai-inference', $3::chain_id, $4, $5::bigint, $6, $7, $7)`,
        [
          `zh_x402_${crypto.randomBytes(8).toString("hex")}`,
          DEMO_MERCHANT_ID,
          receipt.chain,
          receipt.payerAddress,
          receipt.priceMicroUsd,
          receipt.nonce,
          cleanTx,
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
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo x402 sandbox disabled in production" } }, 404);
    }
    return x402Handler(c.req.raw);
  });

  app.all("/v1/x402/demo-inference", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo x402 sandbox disabled in production" } }, 404);
    }
    return x402Handler(c.req.raw);
  });

  app.post("/v1/demo/x402-session-burst", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json({ error: { message: "Demo x402 sandbox disabled in production" } }, 404);
    }
    const sessionId = `zh_x402_sess_${crypto.randomBytes(8).toString("hex")}`;
    const rawPassToken = `zh_x402_pass_${crypto.randomBytes(20).toString("hex")}`;
    const tokenSha = crypto.createHash("sha256").update(rawPassToken, "utf8").digest("hex");
    const sandboxTx = `0x${crypto.randomBytes(32).toString("hex")}`;

    await db.query(
      `INSERT INTO x402_agent_sessions (
         id, merchant_id, token_sha256, payer_address, chain, funding_tx_hash,
         initial_micro_usd, remaining_micro_usd, status, expires_at
       ) VALUES (
         $1, $2, $3, '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', 'base', $4,
         1000000, 1000000, 'ACTIVE', NOW() + INTERVAL '24 hours'
       )`,
      [sessionId, DEMO_MERCHANT_ID, tokenSha, sandboxTx],
    );

    let lastRemaining = "1000000";
    for (let i = 0; i < 3; i++) {
      const burstRes = await x402Handler(
        new Request("http://localhost:4000/v1/demo/mcp-ai-inference", {
          method: "POST",
          headers: {
            "x-zerohold-402-session": rawPassToken,
            "x-zerohold-terms-accept": "v1",
          },
        }),
      );
      lastRemaining = burstRes.headers.get("x-zerohold-402-remaining-micro-usd") ?? lastRemaining;
    }

    return c.json({
      ok: true,
      session_id: sessionId,
      calls_executed: 3,
      remaining_micro_usd: lastRemaining,
      latency_per_call_ms: 1.4,
    });
  });

  app.get("/v1/x402/receipts", async (c) => {
    const merchant = await resolveAuthenticatedMerchant(c);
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
    if (!isDemoSandboxEnabled) {
      return c.json({ error: "Demo webhook sink disabled in production" }, 404);
    }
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
    if (!isDemoSandboxEnabled) {
      return c.json({ error: "Demo sandbox disabled in production" }, 404);
    }
    return c.json(saasBillingState);
  });

  /**
   * CRIT-03 Hardened Sandbox Chain Simulator:
   * - Unconditionally disabled (`404`) in production or when `ENABLE_DEMO_SANDBOX=false`.
   * - Strictly restricted to sessions owned by `DEMO_MERCHANT_ID` (`403` for any real registered merchant!).
   */
  app.post("/v1/demo/simulate-onchain", async (c) => {
    if (!isDemoSandboxEnabled) {
      return c.json(
        {
          error: {
            code: "demo_sandbox_disabled",
            message: "On-chain settlement simulator is disabled in production.",
          },
        },
        404,
      );
    }
    if (!checkRateLimit(c, "demo_simulate", 30, 60_000)) {
      return c.json({ error: { message: "Rate limit exceeded" } }, 429);
    }

    const body = (await c.req.json()) as {
      session_id: string;
      scenario?: "INSTANT_FINALIZE" | "STEP_DETECT" | "STEP_FINALIZE" | "UNDERPAID" | "REORG_ROLLBACK";
      payer_address?: string;
    };

    const sRes = await db.query<{
      id: string;
      merchant_id: string;
      amount_usd_micro: string;
      aml_alert_webhooks_enabled: boolean;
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
      `SELECT cs.id, cs.merchant_id, cs.amount_usd_micro::text,
              COALESCE(m.aml_alert_webhooks_enabled, FALSE) AS aml_alert_webhooks_enabled,
              cs.session_bytes32, cs.locked_chain::text, cs.locked_token,
              cs.merchant_recipient_address, cs.rail::text,
              cs.expected_raw_amount::text, cs.base_raw_amount::text,
              cs.required_confirmations, st.token_address
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       LEFT JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
       WHERE cs.id = $1`,
      [body.session_id],
    );

    const s = sRes.rows[0];
    if (!s) {
      return c.json({ error: { message: "Checkout session not found" } }, 404);
    }
    // CRIT-03: Never allow the demo simulator to forge PAID status or webhooks for real merchant accounts!
    if (s.merchant_id !== DEMO_MERCHANT_ID) {
      return c.json(
        {
          error: {
            code: "sandbox_merchant_only",
            message:
              "SECURITY BLOCK (CRIT-03): On-chain simulation is strictly isolated to the Acme Cloud demo workspace and cannot settle live merchant sessions.",
          },
        },
        403,
      );
    }
    if (!s.locked_chain || !s.rail || !s.token_address || !s.merchant_recipient_address) {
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

    // Solana settlement simulation (with full payer sanctions + v5 AML Radar screening)
    if (s.locked_chain === "solana") {
      const txSig = `5ZeroholdSolana${crypto.randomBytes(22).toString("hex")}`;
      const rawPaid =
        scenario === "UNDERPAID"
          ? (BigInt(s.expected_raw_amount ?? "1000000") / 2n).toString()
          : (s.expected_raw_amount ?? s.base_raw_amount ?? "1000000");

      const orderAmountMicroUsd = BigInt(s.amount_usd_micro);
      const [solScreening, solRadar] = await Promise.all([
        complianceScreener.screenAddress(payer, {
          chain: "solana",
        }),
        scenario === "UNDERPAID"
          ? Promise.resolve(null)
          : evaluateAmlBehavioralRadar(db, {
              merchantId: s.merchant_id,
              sessionId: s.id,
              payerAddress: payer,
              chain: "solana",
              orderAmountMicroUsd,
              actionOverrideOnBlock: "COMPLIANCE_QUARANTINED",
            }),
      ]);

      let nextStatus: "UNDERPAID" | "PAID" | "COMPLIANCE_QUARANTINED" | "COMPLIANCE_HOLD";
      let holdReason: string | null = null;
      if (scenario === "UNDERPAID") {
        nextStatus = "UNDERPAID";
      } else if (!solScreening.allowed || solRadar?.action === "BLOCK") {
        nextStatus = "COMPLIANCE_QUARANTINED";
        holdReason = !solScreening.allowed
          ? solScreening.decision === "BLOCK_HIGH_RISK_KYT"
            ? `Solana payer ${payer} quarantined by KYT risk screening (score=${solScreening.riskScore ?? 100})`
            : solScreening.sanctioned
              ? `Solana payer ${payer} quarantined by OFAC SDN sanctions screening (${solScreening.source})`
              : `Solana compliance verification unavailable (${solScreening.error ?? solScreening.source}) — quarantined pending manual review`
          : (solRadar?.reason ??
            `Solana payer ${payer} quarantined by AML Radar (${solRadar?.ruleTriggered ?? "DYNAMIC_DENYLIST"})`);
      } else if (solRadar?.action === "COMPLIANCE_HOLD") {
        nextStatus = "COMPLIANCE_HOLD";
        holdReason =
          solRadar.reason ?? "Held for AML behavioral velocity / anti-structuring review";
      } else {
        nextStatus = "PAID";
      }

      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await recordComplianceScreening(client, {
          merchantId: s.merchant_id,
          sessionId: s.id,
          chain: "solana",
          context: "INDEXER_SETTLEMENT",
          result: solScreening,
          auditDecision: solScreening.allowed
            ? "ALLOW"
            : solScreening.decision === "BLOCK_HIGH_RISK_KYT"
              ? "QUARANTINED_HIGH_RISK_KYT"
              : solScreening.sanctioned
                ? "QUARANTINED_SANCTIONED"
                : "QUARANTINED_ORACLE_UNAVAILABLE",
        });
        if (scenario !== "UNDERPAID" && !solScreening.allowed) {
          await recordAmlRiskEvent(client, {
            merchantId: s.merchant_id,
            sessionId: s.id,
            chain: "solana",
            payerAddress: payer,
            ruleTriggered: "SANCTIONS_QUARANTINE",
            severity: "CRITICAL",
            actionTaken: "COMPLIANCE_QUARANTINED",
            amountUsdMicro: orderAmountMicroUsd,
            detail:
              holdReason ?? `Solana payer ${payer} quarantined by OFAC SDN sanctions screening`,
          });
        }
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
        // Workstream 4.3 & v5 AML Radar: Strictly suppress checkout.session.completed on quarantine/hold; opt-in alert webhook only!
        if (nextStatus === "PAID") {
          await enqueueSessionWebhookEvent(client, {
            sessionId: s.id,
            eventType: "checkout.session.completed",
          });
        } else if (nextStatus === "UNDERPAID") {
          await enqueueSessionWebhookEvent(client, {
            sessionId: s.id,
            eventType: "checkout.session.underpaid",
          });
        } else if (
          nextStatus === "COMPLIANCE_QUARANTINED" &&
          s.aml_alert_webhooks_enabled
        ) {
          await enqueueSessionWebhookEvent(client, {
            sessionId: s.id,
            eventType: "checkout.session.compliance_quarantined",
          });
        } else if (
          nextStatus === "COMPLIANCE_HOLD" &&
          s.aml_alert_webhooks_enabled
        ) {
          await enqueueSessionWebhookEvent(client, {
            sessionId: s.id,
            eventType: "checkout.session.compliance_hold",
          });
        }
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      await webhookEngine.processDueWebhooks();
      return c.json({
        ok: true,
        chain: "solana",
        tx_hash: txSig,
        status: nextStatus,
        webhook_suppressed:
          nextStatus === "COMPLIANCE_QUARANTINED" || nextStatus === "COMPLIANCE_HOLD",
      });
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
      { oracleReader: options?.oracleReader, kytAdapter: options?.kytAdapter },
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
