import crypto from "node:crypto";
import type { DbClientLike } from "@zerohold/db";

export const STARTER_CREDIT_MICRO_USD = 5_000_000n; // $5.00 starter credit ($1,250 free Rail B GMV at 0.4%)
export const LOW_CREDIT_ALERT_THRESHOLD_MICRO_USD = 2_000_000n; // $2.00 low balance warning threshold

export function computeCreditFeeMicroUsd(amountUsdMicro: bigint, feeBps: number): bigint {
  if (feeBps < 0 || feeBps > 200) {
    throw new Error("Fee bps out of protocol bounds");
  }
  return (amountUsdMicro * BigInt(feeBps)) / 10_000n;
}

export function canUseDirectTransferRail(
  creditBalanceMicroUsd: bigint,
  orderAmountMicroUsd: bigint,
  feeBps: number,
): {
  allowed: boolean;
  requiredFeeMicroUsd: bigint;
  reason?: string;
} {
  const requiredFeeMicroUsd = computeCreditFeeMicroUsd(orderAmountMicroUsd, feeBps);
  if (creditBalanceMicroUsd < requiredFeeMicroUsd) {
    return {
      allowed: false,
      requiredFeeMicroUsd,
      reason:
        "Merchant Credit Tank balance insufficient for Exchange Direct Transfer (Rail B). Web3 Wallet Connect (Rail A) remains 100% active without Credit.",
    };
  }
  return { allowed: true, requiredFeeMicroUsd };
}

/**
 * Idempotently deducts 0.4% routing fee from Merchant Credit Tank when a Rail B (DIRECT_TRANSFER)
 * session reaches PAID status. Rail A (ROUTER_CONTRACT / SOLANA_ATOMIC) settles fee atomically
 * on-chain and consumes 0 Credit Tank balance.
 */
export async function settleSessionCreditDeduction(
  client: DbClientLike,
  sessionId: string,
): Promise<{
  deducted: boolean;
  deductedMicroUsd: bigint;
  balanceAfterMicroUsd: bigint;
  lowBalanceAlertTriggered: boolean;
}> {
  const sessionRes = await client.query<{
    id: string;
    merchant_id: string;
    amount_usd_micro: string;
    rail: string | null;
    status: string;
    credit_deducted: boolean;
    fee_bps: number;
    credit_balance_micro_usd: string;
  }>(
    `SELECT cs.id, cs.merchant_id, cs.amount_usd_micro::text, cs.rail::text, cs.status::text,
            cs.credit_deducted, m.fee_bps, m.credit_balance_micro_usd::text
     FROM checkout_sessions cs
     JOIN merchants m ON m.id = cs.merchant_id
     WHERE cs.id = $1`,
    [sessionId],
  );

  const row = sessionRes.rows[0];
  if (!row) {
    throw new Error(`Session ${sessionId} not found`);
  }

  const currentBalance = BigInt(row.credit_balance_micro_usd);
  if (row.status !== "PAID" || row.rail !== "DIRECT_TRANSFER" || row.credit_deducted) {
    return {
      deducted: false,
      deductedMicroUsd: 0n,
      balanceAfterMicroUsd: currentBalance,
      lowBalanceAlertTriggered: false,
    };
  }

  const feeMicroUsd = computeCreditFeeMicroUsd(BigInt(row.amount_usd_micro), row.fee_bps);
  const updatedMerchant = await client.query<{ credit_balance_micro_usd: string }>(
    `UPDATE merchants
     SET credit_balance_micro_usd = credit_balance_micro_usd - $1::bigint
     WHERE id = $2
     RETURNING credit_balance_micro_usd::text`,
    [feeMicroUsd.toString(), row.merchant_id],
  );

  await client.query(
    `UPDATE checkout_sessions SET credit_deducted = TRUE WHERE id = $1`,
    [sessionId],
  );

  const balanceAfter = BigInt(updatedMerchant.rows[0]?.credit_balance_micro_usd ?? "0");
  await client.query(
    `INSERT INTO credit_ledger_entries (
       id, merchant_id, session_id, delta_micro_usd, balance_after, entry_type, note
     )
     VALUES ($1, $2, $3, $4::bigint, $5::bigint, 'RAIL_B_FEE_DEDUCTION', $6)`,
    [
      `crd_${crypto.randomBytes(8).toString("hex")}`,
      row.merchant_id,
      sessionId,
      (-feeMicroUsd).toString(),
      balanceAfter.toString(),
      `Rail B 0.${row.fee_bps / 10}% routing fee for session ${sessionId}`,
    ],
  );

  const crossedLowThreshold =
    currentBalance >= LOW_CREDIT_ALERT_THRESHOLD_MICRO_USD &&
    balanceAfter < LOW_CREDIT_ALERT_THRESHOLD_MICRO_USD;

  return {
    deducted: true,
    deductedMicroUsd: feeMicroUsd,
    balanceAfterMicroUsd: balanceAfter,
    lowBalanceAlertTriggered: crossedLowThreshold || balanceAfter < LOW_CREDIT_ALERT_THRESHOLD_MICRO_USD,
  };
}

export async function topUpMerchantCreditTank(
  client: DbClientLike,
  input: {
    merchantId: string;
    amountMicroUsd: bigint;
    txHash: string;
  },
): Promise<{ balanceAfterMicroUsd: bigint; entryId: string }> {
  if (input.amountMicroUsd <= 0n) {
    throw new Error("Top-up amount must be positive");
  }
  const updated = await client.query<{ credit_balance_micro_usd: string }>(
    `UPDATE merchants
     SET credit_balance_micro_usd = credit_balance_micro_usd + $1::bigint
     WHERE id = $2
     RETURNING credit_balance_micro_usd::text`,
    [input.amountMicroUsd.toString(), input.merchantId],
  );
  if (!updated.rows[0]) {
    throw new Error(`Merchant ${input.merchantId} not found`);
  }
  const balanceAfter = BigInt(updated.rows[0].credit_balance_micro_usd);
  const entryId = `crd_${crypto.randomBytes(8).toString("hex")}`;
  await client.query(
    `INSERT INTO credit_ledger_entries (
       id, merchant_id, delta_micro_usd, balance_after, entry_type, note, tx_hash
     )
     VALUES ($1, $2, $3::bigint, $4::bigint, 'TOPUP_ONCHAIN', $5, $6)`,
    [
      entryId,
      input.merchantId,
      input.amountMicroUsd.toString(),
      balanceAfter.toString(),
      `On-chain Credit Tank top-up via ZeroholdRouter`,
      input.txHash,
    ],
  );
  return { balanceAfterMicroUsd: balanceAfter, entryId };
}
