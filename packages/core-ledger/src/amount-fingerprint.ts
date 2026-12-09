import type { DbClientLike } from "@zerohold/db";

export const MAX_PROTOCOL_FEE_BPS = 100; // Hard cap: 1.00%
export type FeeRoutingMode = "SAAS_DIRECT" | "PROTOCOL_SPLIT";

export function resolveFeeRoutingMode(explicitMode?: string | null): FeeRoutingMode {
  const raw = (explicitMode ?? process.env.FEE_ROUTING_MODE ?? "SAAS_DIRECT").trim().toUpperCase();
  return raw === "PROTOCOL_SPLIT" ? "PROTOCOL_SPLIT" : "SAAS_DIRECT";
}

export function resolveEffectiveFeeBps(
  configuredFeeBps: number,
  explicitMode?: string | null,
): number {
  const mode = resolveFeeRoutingMode(explicitMode);
  if (mode === "SAAS_DIRECT") {
    return 0;
  }
  const fallbackBps = configuredFeeBps > 0 ? configuredFeeBps : 40;
  return Math.min(MAX_PROTOCOL_FEE_BPS, Math.max(0, fallbackBps));
}

/**
 * Pure string-based USD parser into micro-USD (1 USD = 1_000_000 microUsd).
 * Eliminates JS floating-point bugs like 149.01 * 1e6 === 149009999.99999997.
 */
export function parseUsdToMicroUsd(usdInput: string | number): bigint {
  const normalized = typeof usdInput === "number" ? usdInput.toFixed(6) : usdInput.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) {
    throw new Error(`Invalid USD amount format: "${usdInput}"`);
  }
  const [wholePart = "0", fracPart = ""] = normalized.split(".");
  const paddedFrac = fracPart.padEnd(6, "0").slice(0, 6);
  const micro = BigInt(wholePart) * 1_000_000n + BigInt(paddedFrac);
  if (micro <= 0n) {
    throw new Error("Amount must be positive");
  }
  return micro;
}

export function formatMicroUsd(microUsd: bigint, fractionDigits = 2): string {
  const negative = microUsd < 0n;
  const abs = negative ? -microUsd : microUsd;
  const whole = abs / 1_000_000n;
  const fracFull = (abs % 1_000_000n).toString().padStart(6, "0");
  const trimmed =
    fractionDigits >= 6
      ? fracFull
      : fracFull.slice(0, Math.max(0, fractionDigits));
  const prefix = negative ? "-" : "";
  return trimmed.length > 0 ? `${prefix}${whole.toString()}.${trimmed}` : `${prefix}${whole.toString()}`;
}

/**
 * Converts micro-USD (1 USD = 1_000_000 microUsd) into exact token smallest unit BigInt.
 */
export function microUsdToTokenRaw(microUsd: bigint, tokenDecimals: number): bigint {
  if (microUsd <= 0n) throw new Error("Amount must be positive");
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 6 || tokenDecimals > 36) {
    throw new Error("Unsupported token decimals (must be integer >= 6)");
  }
  const scaleFactor = 10n ** BigInt(tokenDecimals - 6);
  return microUsd * scaleFactor;
}

export function formatTokenRaw(
  rawAmount: bigint,
  tokenDecimals: number,
  minDecimals = 2,
  maxDecimals = 6,
): string {
  const divisor = 10n ** BigInt(tokenDecimals);
  const whole = rawAmount / divisor;
  const rem = (rawAmount % divisor).toString().padStart(tokenDecimals, "0");
  let frac = rem.slice(0, maxDecimals).replace(/0+$/, "");
  if (frac.length < minDecimals) {
    frac = rem.slice(0, minDecimals).padEnd(minDecimals, "0");
  }
  return frac.length > 0 ? `${whole.toString()}.${frac}` : whole.toString();
}

/**
 * Computes optional protocol routing fee using floor integer division (hard capped at 100 bps = 1.00%).
 */
export function computeRoutingFeeRaw(totalRaw: bigint, feeBps: number): bigint {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > MAX_PROTOCOL_FEE_BPS) {
    throw new Error(`Fee bps out of protocol bounds (0..${MAX_PROTOCOL_FEE_BPS})`);
  }
  if (totalRaw < 0n) {
    throw new Error("totalRaw cannot be negative");
  }
  return (totalRaw * BigInt(feeBps)) / 10_000n;
}

/**
 * Concurrency-safe 4-decimal micro-fingerprint allocator for Rail B (Exchange Direct Transfer).
 * Step size = $0.0001 (100 microUsd), up to +$0.4999 (4,999 concurrent slots per wallet+chain+token).
 * Relies on PostgreSQL partial unique index idx_unique_direct_transfer_fingerprint + SAVEPOINT retry.
 */
export async function lockDirectTransferFingerprint(
  db: DbClientLike,
  input: {
    sessionId: string;
    chain: string;
    tokenSymbol: string;
    merchantAddress: string;
    baseAmountMicroUsd: bigint;
    tokenDecimals: number;
    feeBps: number;
    requiredConfirmations?: number;
  },
): Promise<{
  expectedRawAmount: bigint;
  baseRawAmount: bigint;
  feeRawAmount: bigint;
  displayAmount: string;
  slot: number;
}> {
  const STEP_MICRO_USD = 100n;
  const MAX_SLOT = 4999;

  const existing = await db.query<{
    rail: string | null;
    locked_chain: string | null;
    locked_token: string | null;
    merchant_recipient_address: string | null;
    base_raw_amount: string | null;
    expected_raw_amount: string | null;
    fee_raw_amount: string | null;
    status: string;
    expired: boolean;
  }>(
    `SELECT rail::text, locked_chain::text, locked_token, merchant_recipient_address,
            base_raw_amount::text, expected_raw_amount::text, fee_raw_amount::text, status::text,
            (expires_at <= NOW()) AS expired
     FROM checkout_sessions
     WHERE id = $1`,
    [input.sessionId],
  );

  const cur = existing.rows[0];
  if (!cur) {
    throw new Error(`Checkout session ${input.sessionId} not found`);
  }
  if (cur.status !== "OPEN" || cur.expired) {
    throw new Error(`Cannot lock or modify fingerprint when session is ${cur.expired ? "EXPIRED" : cur.status}`);
  }
  if (
    cur.rail === "DIRECT_TRANSFER" &&
    cur.locked_chain === input.chain &&
    cur.locked_token === input.tokenSymbol &&
    cur.merchant_recipient_address?.toLowerCase() === input.merchantAddress.toLowerCase() &&
    cur.expected_raw_amount &&
    cur.base_raw_amount &&
    cur.fee_raw_amount
  ) {
    const expectedRaw = BigInt(cur.expected_raw_amount);
    const baseRaw = BigInt(cur.base_raw_amount);
    const stepRaw = microUsdToTokenRaw(STEP_MICRO_USD, input.tokenDecimals);
    const slot = Number((expectedRaw - baseRaw) / stepRaw);
    const candidateMicroUsd = input.baseAmountMicroUsd + BigInt(slot) * STEP_MICRO_USD;
    const whole = candidateMicroUsd / 1_000_000n;
    const frac4 = ((candidateMicroUsd % 1_000_000n) / 100n).toString().padStart(4, "0");
    return {
      expectedRawAmount: expectedRaw,
      baseRawAmount: baseRaw,
      feeRawAmount: BigInt(cur.fee_raw_amount),
      displayAmount: `${whole.toString()}.${frac4}`,
      slot,
    };
  }

  const occupiedRes = await db.query<{ expected_raw_amount: string }>(
    `SELECT expected_raw_amount::text
     FROM checkout_sessions
     WHERE locked_chain = $1::chain_id
       AND locked_token = $2
       AND lower(merchant_recipient_address) = lower($3)
       AND rail = 'DIRECT_TRANSFER'
       AND id <> $4
       AND (status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE', 'COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED')
            OR (status = 'EXPIRED' AND grace_expires_at > NOW()))`,
    [input.chain, input.tokenSymbol, input.merchantAddress, input.sessionId],
  );
  const occupied = new Set(occupiedRes.rows.map((r) => r.expected_raw_amount));
  const baseRaw = microUsdToTokenRaw(input.baseAmountMicroUsd, input.tokenDecimals);

  for (let slot = 1; slot <= MAX_SLOT; slot++) {
    const candidateMicroUsd = input.baseAmountMicroUsd + BigInt(slot) * STEP_MICRO_USD;
    const expectedRaw = microUsdToTokenRaw(candidateMicroUsd, input.tokenDecimals);
    if (occupied.has(expectedRaw.toString())) continue;

    const feeRaw = computeRoutingFeeRaw(expectedRaw, input.feeBps);

    await db.query("SAVEPOINT sp_fingerprint");
    try {
      await db.query(
        `UPDATE checkout_sessions
         SET locked_chain = $1::chain_id,
             locked_token = $2,
             merchant_recipient_address = $3,
             rail = 'DIRECT_TRANSFER',
             base_raw_amount = $4::numeric,
             expected_raw_amount = $5::numeric,
             fee_raw_amount = $6::numeric,
             required_confirmations = COALESCE($8::int, required_confirmations)
         WHERE id = $7`,
        [
          input.chain,
          input.tokenSymbol,
          input.merchantAddress,
          baseRaw.toString(),
          expectedRaw.toString(),
          feeRaw.toString(),
          input.sessionId,
          input.requiredConfirmations ?? null,
        ],
      );
      await db.query("RELEASE SAVEPOINT sp_fingerprint");

      const whole = candidateMicroUsd / 1_000_000n;
      const frac4 = ((candidateMicroUsd % 1_000_000n) / 100n).toString().padStart(4, "0");
      return {
        expectedRawAmount: expectedRaw,
        baseRawAmount: baseRaw,
        feeRawAmount: feeRaw,
        displayAmount: `${whole.toString()}.${frac4}`,
        slot,
      };
    } catch (err: unknown) {
      await db.query("ROLLBACK TO SAVEPOINT sp_fingerprint");
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") {
        continue;
      }
      throw err;
    }
  }

  throw new Error(
    "All 4,999 concurrent direct-transfer slots busy for this wallet; use Wallet Connect rail.",
  );
}
