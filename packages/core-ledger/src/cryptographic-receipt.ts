import crypto from "node:crypto";

export interface CryptographicReceiptInput {
  sessionId: string;
  invoiceNumber: string | null;
  merchantId: string;
  merchantName: string;
  merchantRecipientAddress: string;
  payerAddress: string | null;
  customerEmail: string | null;
  description: string | null;
  chain: string;
  token: string;
  rail: string;
  txHash: string;
  confirmations: number;
  requiredConfirmations: number;
  presentmentCurrency: string;
  presentmentDisplay: string;
  fxRateMicroUsd: string;
  settledUsd: string;
  taxUsd: string;
  feeRoutingMode: string;
  feeUsd: string;
  netMerchantUsd: string;
  settledTokenAmount: string;
  paidAt: string;
}

export interface CryptographicSettlementReceipt {
  id: string;
  object: "settlement.receipt";
  schema_version: "zerohold.receipt.v3";
  custody_model: "ZERO_CUSTODY_DIRECT_TO_WALLET";
  session_id: string;
  invoice_number: string;
  merchant: {
    id: string;
    name: string;
    recipient_wallet: string;
  };
  payer: {
    wallet_address: string | null;
    email: string | null;
  };
  line_summary: string;
  presentment: {
    currency: string;
    formatted_amount: string;
    fx_rate_micro_usd: string;
  };
  settlement: {
    chain: string;
    token: string;
    rail: string;
    tx_hash: string;
    confirmations: number;
    required_confirmations: number;
    settled_token_amount: string;
    gross_usd: string;
    tax_usd: string;
    fee_routing_mode: string;
    protocol_fee_usd: string;
    net_merchant_usd: string;
    paid_at: string;
  };
  cryptographic_proof: {
    canonical_payload: string;
    sha256_digest: string;
    attestation_signature: string;
  };
}

function buildCanonicalReceiptString(input: {
  receiptId: string;
  sessionId: string;
  invoiceNumber: string;
  merchantId: string;
  merchantRecipientAddress: string;
  payerAddress: string | null;
  chain: string;
  token: string;
  rail: string;
  txHash: string;
  presentmentCurrency: string;
  settledUsd: string;
  taxUsd: string;
  feeUsd: string;
  netMerchantUsd: string;
  paidAt: string;
}): string {
  return [
    "zerohold.receipt.v3",
    input.receiptId,
    input.sessionId,
    input.invoiceNumber,
    input.merchantId,
    input.merchantRecipientAddress.toLowerCase(),
    (input.payerAddress ?? "unknown").toLowerCase(),
    input.chain.toLowerCase(),
    input.token.toUpperCase(),
    input.rail,
    input.txHash.toLowerCase(),
    input.presentmentCurrency.toUpperCase(),
    input.settledUsd,
    input.taxUsd,
    input.feeUsd,
    input.netMerchantUsd,
    input.paidAt,
  ].join("|");
}

/**
 * Generates a deterministic, tamper-evident Cryptographic Settlement Receipt & Tax Invoice
 * for finalized non-custodial settlements (auditable by CFOs, ERPs, and tax authorities).
 */
export function buildCryptographicSettlementReceipt(
  input: CryptographicReceiptInput,
  signingSecret: string,
): CryptographicSettlementReceipt {
  const idSeed = crypto
    .createHash("sha256")
    .update(`${input.sessionId}:${input.txHash.toLowerCase()}`, "utf8")
    .digest("hex")
    .slice(0, 24);
  const receiptId = `zh_rcpt_${idSeed}`;
  const invoiceNumber =
    input.invoiceNumber?.trim() ||
    `INV-${input.paidAt.slice(0, 10).replace(/-/g, "")}-${idSeed.slice(0, 8).toUpperCase()}`;

  const canonical = buildCanonicalReceiptString({
    receiptId,
    sessionId: input.sessionId,
    invoiceNumber,
    merchantId: input.merchantId,
    merchantRecipientAddress: input.merchantRecipientAddress,
    payerAddress: input.payerAddress,
    chain: input.chain,
    token: input.token,
    rail: input.rail,
    txHash: input.txHash,
    presentmentCurrency: input.presentmentCurrency,
    settledUsd: input.settledUsd,
    taxUsd: input.taxUsd,
    feeUsd: input.feeUsd,
    netMerchantUsd: input.netMerchantUsd,
    paidAt: input.paidAt,
  });

  const sha256Digest = crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
  const hmacHex = crypto
    .createHmac("sha256", signingSecret)
    .update(sha256Digest, "utf8")
    .digest("hex");

  return {
    id: receiptId,
    object: "settlement.receipt",
    schema_version: "zerohold.receipt.v3",
    custody_model: "ZERO_CUSTODY_DIRECT_TO_WALLET",
    session_id: input.sessionId,
    invoice_number: invoiceNumber,
    merchant: {
      id: input.merchantId,
      name: input.merchantName,
      recipient_wallet: input.merchantRecipientAddress,
    },
    payer: {
      wallet_address: input.payerAddress,
      email: input.customerEmail,
    },
    line_summary: input.description ?? "Direct Non-Custodial Stablecoin Settlement",
    presentment: {
      currency: input.presentmentCurrency.toUpperCase(),
      formatted_amount: input.presentmentDisplay,
      fx_rate_micro_usd: input.fxRateMicroUsd,
    },
    settlement: {
      chain: input.chain,
      token: input.token,
      rail: input.rail,
      tx_hash: input.txHash,
      confirmations: input.confirmations,
      required_confirmations: input.requiredConfirmations,
      settled_token_amount: input.settledTokenAmount,
      gross_usd: input.settledUsd,
      tax_usd: input.taxUsd,
      fee_routing_mode: input.feeRoutingMode,
      protocol_fee_usd: input.feeUsd,
      net_merchant_usd: input.netMerchantUsd,
      paid_at: input.paidAt,
    },
    cryptographic_proof: {
      canonical_payload: canonical,
      sha256_digest: sha256Digest,
      attestation_signature: `zh_att_v1_${hmacHex}`,
    },
  };
}

/**
 * Verifies a CryptographicSettlementReceipt against tampering in constant time.
 */
export function verifyCryptographicSettlementReceipt(
  receipt: CryptographicSettlementReceipt,
  signingSecret: string,
): boolean {
  const expectedCanonical = buildCanonicalReceiptString({
    receiptId: receipt.id,
    sessionId: receipt.session_id,
    invoiceNumber: receipt.invoice_number,
    merchantId: receipt.merchant.id,
    merchantRecipientAddress: receipt.merchant.recipient_wallet,
    payerAddress: receipt.payer.wallet_address,
    chain: receipt.settlement.chain,
    token: receipt.settlement.token,
    rail: receipt.settlement.rail,
    txHash: receipt.settlement.tx_hash,
    presentmentCurrency: receipt.presentment.currency,
    settledUsd: receipt.settlement.gross_usd,
    taxUsd: receipt.settlement.tax_usd,
    feeUsd: receipt.settlement.protocol_fee_usd,
    netMerchantUsd: receipt.settlement.net_merchant_usd,
    paidAt: receipt.settlement.paid_at,
  });

  if (expectedCanonical !== receipt.cryptographic_proof.canonical_payload) {
    return false;
  }

  const expectedDigest = crypto
    .createHash("sha256")
    .update(expectedCanonical, "utf8")
    .digest("hex");
  if (expectedDigest !== receipt.cryptographic_proof.sha256_digest) {
    return false;
  }

  const expectedSig = `zh_att_v1_${crypto
    .createHmac("sha256", signingSecret)
    .update(expectedDigest, "utf8")
    .digest("hex")}`;

  const a = Buffer.from(expectedSig, "utf8");
  const b = Buffer.from(receipt.cryptographic_proof.attestation_signature, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
