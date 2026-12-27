import crypto from "node:crypto";
import { isAddress } from "viem";
import type { DbClientLike, DbPoolLike } from "@zerohold/db";

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PRIVATE_KEY_64_HEX_REGEX = /^(0x|0X)?[0-9a-fA-F]{64}$/;

export type AmlRuleCode =
  | "DYNAMIC_DENYLIST"
  | "SELF_DEALING_WASH_TRADE"
  | "SINGLE_TX_THRESHOLD"
  | "VELOCITY_24H_CAP"
  | "ANTI_STRUCTURING_SMURFING"
  | "SANCTIONS_QUARANTINE";

export interface AmlRadarDecision {
  allowed: boolean;
  action: "ALLOW" | "BLOCK" | "COMPLIANCE_HOLD";
  ruleTriggered: AmlRuleCode | null;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  reason: string | null;
  metrics: {
    payerTxCount1h: number;
    payerVolume24hMicroUsd: string;
  };
}

/**
 * Validates and normalizes an EVM 20-byte hex address (lowercased `0x...`) or
 * Solana Base58 public key (exact Base58 case preserved).
 * Strictly rejects 32-byte (64-hex) private keys and malformed addresses.
 */
export function normalizeWatchAddress(address: string): string {
  if (typeof address !== "string") {
    throw new Error("Watch address must be a string");
  }
  const trimmed = address.trim();
  if (!trimmed) {
    throw new Error("Watch address is required");
  }
  if (PRIVATE_KEY_64_HEX_REGEX.test(trimmed)) {
    throw new Error(
      "Refusing 32-byte (64-hex) private key string; provide a public EVM or Solana wallet address",
    );
  }
  if (trimmed.startsWith("0x") || trimmed.startsWith("0X")) {
    const hexCandidate = `0x${trimmed.slice(2)}`;
    if (!isAddress(hexCandidate, { strict: false })) {
      throw new Error("Invalid EVM 20-byte hex wallet address");
    }
    return hexCandidate.toLowerCase();
  }
  if (!SOLANA_BASE58_REGEX.test(trimmed)) {
    throw new Error("Invalid Solana Base58 public key or unrecognized wallet address format");
  }
  return trimmed;
}

function safeNormalizeWatchAddress(address: string): string {
  const trimmed = (address ?? "").trim();
  if (!trimmed) return "";
  try {
    return normalizeWatchAddress(trimmed);
  } catch {
    if (trimmed.startsWith("0x") || trimmed.startsWith("0X")) {
      return `0x${trimmed.slice(2).toLowerCase()}`;
    }
    return trimmed;
  }
}

function normalizeDenylistChain(chain?: string | null): string {
  const trimmed = (chain ?? "").trim();
  if (!trimmed || trimmed.toUpperCase() === "ANY") {
    return "ANY";
  }
  return trimmed.toLowerCase();
}

function formatMicroUsd(microUsd: bigint): string {
  const negative = microUsd < 0n;
  const abs = negative ? -microUsd : microUsd;
  const whole = abs / 1_000_000n;
  const cents = ((abs % 1_000_000n) / 10_000n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${cents}`;
}

/**
 * Adds (or updates an active matching) zero-restart dynamic address blacklist entry.
 * Validates address format and rejects invalid addresses or 64-hex private keys.
 */
export async function addDynamicDenylistEntry(
  db: DbClientLike | DbPoolLike,
  input: {
    merchantId?: string | null;
    chain?: string;
    address: string;
    reason: string;
    category?: string;
    source?: string;
    expiresAt?: string | null;
  },
): Promise<{
  id: string;
  addressNorm: string;
  addressDisplay: string;
  category: string;
  chain: string;
}> {
  const addressDisplay = input.address.trim();
  const addressNorm = normalizeWatchAddress(addressDisplay);
  const merchantId = input.merchantId?.trim() ? input.merchantId.trim() : null;
  const chain = normalizeDenylistChain(input.chain);
  const reason = (input.reason ?? "").trim() || "Manual AML blacklist block";
  const category = (input.category ?? "").trim().toUpperCase() || "MANUAL_AML_BLOCK";
  const source = (input.source ?? "").trim().toUpperCase() || "CONSOLE_ADMIN";

  let expiresAtIso: string | null = null;
  if (input.expiresAt !== undefined && input.expiresAt !== null && input.expiresAt.trim() !== "") {
    const parsed = new Date(input.expiresAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("Invalid expiresAt timestamp");
    }
    expiresAtIso = parsed.toISOString();
  }

  const candidateId = `zh_dny_${crypto.randomBytes(10).toString("hex")}`;

  const res = await db.query<{
    id: string;
    address_norm: string;
    address_display: string;
    category: string;
    chain: string;
  }>(
    `INSERT INTO compliance_denylist (
       id, merchant_id, chain, address_norm, address_display,
       reason, category, source, active, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9::timestamptz)
     ON CONFLICT ((COALESCE(merchant_id, 'GLOBAL')), chain, address_norm)
     WHERE active = TRUE
     DO UPDATE SET
       address_display = EXCLUDED.address_display,
       reason = EXCLUDED.reason,
       category = EXCLUDED.category,
       source = EXCLUDED.source,
       expires_at = EXCLUDED.expires_at
     RETURNING id, address_norm, address_display, category, chain`,
    [
      candidateId,
      merchantId,
      chain,
      addressNorm,
      addressDisplay,
      reason,
      category,
      source,
      expiresAtIso,
    ],
  );

  const row = res.rows[0]!;
  return {
    id: row.id,
    addressNorm: row.address_norm,
    addressDisplay: row.address_display,
    category: row.category,
    chain: row.chain,
  };
}

/**
 * Deactivates a merchant-scoped dynamic denylist entry immediately without restart.
 * Global entries (`merchant_id IS NULL`) and other merchants' entries cannot be removed.
 */
export async function removeDynamicDenylistEntry(
  db: DbClientLike | DbPoolLike,
  input: { id: string; merchantId: string },
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `UPDATE compliance_denylist
     SET active = FALSE
     WHERE id = $1 AND merchant_id = $2 AND active = TRUE
     RETURNING id`,
    [input.id.trim(), input.merchantId.trim()],
  );
  return res.rows.length > 0;
}

/**
 * Checks zero-restart `compliance_denylist` for active, non-expired global or merchant-scoped blocks.
 */
export async function checkDynamicDenylist(
  db: DbClientLike | DbPoolLike,
  input: { address: string; chain?: string | null; merchantId?: string | null },
): Promise<{
  blocked: boolean;
  entryId?: string;
  category?: string;
  reason?: string;
  scope?: "GLOBAL" | "MERCHANT";
}> {
  const normAddr = safeNormalizeWatchAddress(input.address);
  if (!normAddr) {
    return { blocked: false };
  }
  const chainParam = input.chain?.trim() ? input.chain.trim() : null;
  const merchantParam = input.merchantId?.trim() ? input.merchantId.trim() : null;

  const res = await db.query<{
    id: string;
    merchant_id: string | null;
    category: string;
    reason: string;
  }>(
    `SELECT id, merchant_id, category, reason
     FROM compliance_denylist
     WHERE active = TRUE
       AND (expires_at IS NULL OR expires_at > NOW())
       AND address_norm = $1
       AND (
         chain = 'ANY'
         OR ($2::text IS NOT NULL AND (lower($2::text) = 'any' OR lower(chain) = lower($2::text)))
       )
       AND (
         merchant_id IS NULL
         OR ($3::text IS NOT NULL AND merchant_id = $3::text)
       )
     ORDER BY CASE WHEN merchant_id IS NULL THEN 0 ELSE 1 END ASC, created_at DESC
     LIMIT 1`,
    [normAddr, chainParam, merchantParam],
  );

  const match = res.rows[0];
  if (!match) {
    return { blocked: false };
  }

  return {
    blocked: true,
    entryId: match.id,
    category: match.category,
    reason: match.reason,
    scope: match.merchant_id === null ? "GLOBAL" : "MERCHANT",
  };
}

/**
 * Persists an immutable risk event into `aml_risk_events` for compliance review and SAR export.
 */
export async function recordAmlRiskEvent(
  db: DbClientLike | DbPoolLike,
  input: {
    merchantId: string;
    sessionId?: string | null;
    chain?: string | null;
    payerAddress: string;
    ruleTriggered: AmlRuleCode;
    severity: "MEDIUM" | "HIGH" | "CRITICAL";
    actionTaken: "BLOCKED" | "COMPLIANCE_HOLD" | "COMPLIANCE_QUARANTINED";
    amountUsdMicro: bigint;
    detail: string;
  },
): Promise<string> {
  const id = `zh_aml_${crypto.randomBytes(10).toString("hex")}`;
  const sessionParam = input.sessionId?.trim() ? input.sessionId.trim() : null;
  const chainParam = input.chain?.trim() ? input.chain.trim().toLowerCase() : null;

  await db.query(
    `INSERT INTO aml_risk_events (
       id, merchant_id, session_id, chain, payer_address,
       rule_triggered, severity, action_taken, amount_usd_micro, detail
     ) VALUES (
       $1,
       $2,
       CASE WHEN $3::text IS NULL THEN NULL ELSE (SELECT id FROM checkout_sessions WHERE id = $3::text) END,
       $4,
       $5,
       $6,
       $7,
       $8,
       $9::bigint,
       $10
     )`,
    [
      id,
      input.merchantId,
      sessionParam,
      chainParam,
      input.payerAddress.trim(),
      input.ruleTriggered,
      input.severity,
      input.actionTaken,
      input.amountUsdMicro.toString(),
      input.detail,
    ],
  );

  return id;
}

/**
 * Stripe Radar-grade multi-layer behavioral & dynamic denylist AML engine:
 * 1. Zero-restart dynamic address denylist (`DYNAMIC_DENYLIST`) -> BLOCK
 * 2. Self-dealing treasury wash-trade loop guard (`SELF_DEALING_WASH_TRADE`) -> BLOCK
 * 3. Single-order threshold (`SINGLE_TX_THRESHOLD`), 1h anti-structuring smurfing
 *    (`ANTI_STRUCTURING_SMURFING`), and 24h cumulative payer velocity (`VELOCITY_24H_CAP`) -> COMPLIANCE_HOLD
 */
export async function evaluateAmlBehavioralRadar(
  db: DbClientLike | DbPoolLike,
  input: {
    merchantId: string;
    sessionId?: string | null;
    payerAddress: string;
    chain?: string | null;
    orderAmountMicroUsd: bigint;
    recordEventOnHit?: boolean;
    actionOverrideOnBlock?: "BLOCKED" | "COMPLIANCE_QUARANTINED";
  },
): Promise<AmlRadarDecision> {
  const shouldRecord = input.recordEventOnHit !== false;
  const blockActionTaken = input.actionOverrideOnBlock ?? "BLOCKED";
  const rawAddr = input.payerAddress.trim();
  const normAddr = safeNormalizeWatchAddress(rawAddr);
  const zeroMetrics = {
    payerTxCount1h: 0,
    payerVolume24hMicroUsd: "0",
  };

  // Step 1: Zero-restart dynamic denylist check
  const denylistHit = await checkDynamicDenylist(db, {
    address: rawAddr,
    chain: input.chain ?? null,
    merchantId: input.merchantId,
  });

  if (denylistHit.blocked) {
    const reason = `Dynamic AML denylist block (${denylistHit.scope ?? "MERCHANT"} / ${denylistHit.category ?? "MANUAL_AML_BLOCK"}): ${denylistHit.reason ?? "Address is blacklisted"}`;
    if (shouldRecord) {
      await recordAmlRiskEvent(db, {
        merchantId: input.merchantId,
        sessionId: input.sessionId ?? null,
        chain: input.chain ?? null,
        payerAddress: rawAddr,
        ruleTriggered: "DYNAMIC_DENYLIST",
        severity: "CRITICAL",
        actionTaken: blockActionTaken,
        amountUsdMicro: input.orderAmountMicroUsd,
        detail: reason,
      });
    }
    return {
      allowed: false,
      action: "BLOCK",
      ruleTriggered: "DYNAMIC_DENYLIST",
      severity: "CRITICAL",
      reason,
      metrics: zeroMetrics,
    };
  }

  // Step 2: Merchant AML policy + Self-Dealing Wash-Trade Loop Guard
  const merchantRes = await db.query<{
    aml_max_single_tx_micro_usd: string;
    aml_max_payer_24h_micro_usd: string;
    aml_max_structuring_tx_1h: number;
    aml_block_self_dealing: boolean;
  }>(
    `SELECT
       aml_max_single_tx_micro_usd::text,
       aml_max_payer_24h_micro_usd::text,
       aml_max_structuring_tx_1h,
       aml_block_self_dealing
     FROM merchants
     WHERE id = $1`,
    [input.merchantId],
  );

  const policy = merchantRes.rows[0];
  const maxSingleTx = BigInt(policy?.aml_max_single_tx_micro_usd ?? "50000000000");
  const maxPayer24h = BigInt(policy?.aml_max_payer_24h_micro_usd ?? "100000000000");
  const maxStructuring1h = Number(policy?.aml_max_structuring_tx_1h ?? 8);
  const blockSelfDealing = policy?.aml_block_self_dealing ?? true;

  if (blockSelfDealing && normAddr) {
    const walletsRes = await db.query<{ address: string }>(
      `SELECT address FROM merchant_wallets WHERE merchant_id = $1`,
      [input.merchantId],
    );
    const matchesOwnTreasury = walletsRes.rows.some(
      (w) => safeNormalizeWatchAddress(w.address) === normAddr,
    );
    if (matchesOwnTreasury) {
      const reason =
        "Self-dealing wash-trade blocked: payer address matches merchant bound treasury wallet.";
      if (shouldRecord) {
        await recordAmlRiskEvent(db, {
          merchantId: input.merchantId,
          sessionId: input.sessionId ?? null,
          chain: input.chain ?? null,
          payerAddress: rawAddr,
          ruleTriggered: "SELF_DEALING_WASH_TRADE",
          severity: "HIGH",
          actionTaken: blockActionTaken,
          amountUsdMicro: input.orderAmountMicroUsd,
          detail: reason,
        });
      }
      return {
        allowed: false,
        action: "BLOCK",
        ruleTriggered: "SELF_DEALING_WASH_TRADE",
        severity: "HIGH",
        reason,
        metrics: zeroMetrics,
      };
    }
  }

  // Step 3: Behavioral Velocity & Anti-Structuring Smurfing Engine
  const sessionExcludeParam = input.sessionId?.trim() ? input.sessionId.trim() : null;
  const velocityRes = await db.query<{
    tx_count_1h: number;
    volume_24h_micro_usd: string;
  }>(
    `SELECT
       COALESCE(COUNT(*) FILTER (WHERE s.in_1h), 0)::int AS tx_count_1h,
       TRUNC(COALESCE(SUM(s.amount_usd_micro), 0))::text AS volume_24h_micro_usd
     FROM (
       SELECT
         cs.id,
         cs.amount_usd_micro,
         BOOL_OR(op.detected_at >= NOW() - INTERVAL '1 hour') AS in_1h
       FROM onchain_payments op
       JOIN checkout_sessions cs ON cs.id = op.session_id
       WHERE cs.merchant_id = $1
         AND op.orphaned = FALSE
         AND ($2::text IS NULL OR cs.id <> $2::text)
         AND op.detected_at >= NOW() - INTERVAL '24 hours'
         AND (
           CASE
             WHEN op.payer_address LIKE '0x%' OR op.payer_address LIKE '0X%'
             THEN lower(op.payer_address)
             ELSE op.payer_address
           END
         ) = $3
       GROUP BY cs.id, cs.amount_usd_micro
     ) s`,
    [input.merchantId, sessionExcludeParam, normAddr],
  );

  const payerTxCount1h = Number(velocityRes.rows[0]?.tx_count_1h ?? 0);
  const payerVolume24h = BigInt(velocityRes.rows[0]?.volume_24h_micro_usd ?? "0");
  const metrics = {
    payerTxCount1h,
    payerVolume24hMicroUsd: payerVolume24h.toString(),
  };

  let holdRule: AmlRuleCode | null = null;
  let holdSeverity: "MEDIUM" | "HIGH" = "MEDIUM";
  let holdReason: string | null = null;

  if (input.orderAmountMicroUsd > maxSingleTx) {
    holdRule = "SINGLE_TX_THRESHOLD";
    holdSeverity = "MEDIUM";
    holdReason = `Single transaction amount ($${formatMicroUsd(input.orderAmountMicroUsd)}) exceeds merchant AML hold threshold ($${formatMicroUsd(maxSingleTx)}).`;
  } else if (payerTxCount1h >= maxStructuring1h) {
    holdRule = "ANTI_STRUCTURING_SMURFING";
    holdSeverity = "HIGH";
    holdReason = `Anti-structuring smurfing radar triggered: payer executed ${payerTxCount1h} transactions in the past 1h (limit: ${maxStructuring1h}).`;
  } else if (payerVolume24h + input.orderAmountMicroUsd > maxPayer24h) {
    holdRule = "VELOCITY_24H_CAP";
    holdSeverity = "HIGH";
    holdReason = `24h cumulative payer volume ($${formatMicroUsd(payerVolume24h + input.orderAmountMicroUsd)}) exceeds merchant AML 24h cap ($${formatMicroUsd(maxPayer24h)}).`;
  }

  if (holdRule && holdReason) {
    if (shouldRecord) {
      await recordAmlRiskEvent(db, {
        merchantId: input.merchantId,
        sessionId: input.sessionId ?? null,
        chain: input.chain ?? null,
        payerAddress: rawAddr,
        ruleTriggered: holdRule,
        severity: holdSeverity,
        actionTaken: "COMPLIANCE_HOLD",
        amountUsdMicro: input.orderAmountMicroUsd,
        detail: holdReason,
      });
    }
    return {
      allowed: false,
      action: "COMPLIANCE_HOLD",
      ruleTriggered: holdRule,
      severity: holdSeverity,
      reason: holdReason,
      metrics,
    };
  }

  return {
    allowed: true,
    action: "ALLOW",
    ruleTriggered: null,
    severity: "LOW",
    reason: null,
    metrics,
  };
}
