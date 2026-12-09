import { Connection, PublicKey } from "@solana/web3.js";
import {
  createComplianceScreener,
  recordComplianceScreening,
  type ComplianceScreener,
  type ScreenAddressOptions,
} from "@zerohold/core-ledger";
import type { DbPoolLike } from "@zerohold/db";
import { findFinalizedSolanaReferencePayment } from "@zerohold/solana-pay";
import { enqueueSessionWebhookEvent } from "./webhook-worker.js";

export class SolanaReferenceIndexer {
  private readonly connection: Pick<Connection, "getSignaturesForAddress" | "getTransaction">;
  private readonly screener: ComplianceScreener;

  constructor(
    private readonly db: DbPoolLike,
    private readonly platformFeeWalletBase58?: string,
    rpcUrl = process.env.SOLANA_RPC_PRIMARY ?? "https://api.mainnet-beta.solana.com",
    injectedConnection?: Pick<Connection, "getSignaturesForAddress" | "getTransaction">,
    private readonly screeningOptions?: ScreenAddressOptions,
  ) {
    this.connection = injectedConnection ?? new Connection(rpcUrl, "finalized");
    this.screener = createComplianceScreener({
      oracleReader: screeningOptions?.oracleReader,
      kytAdapter: screeningOptions?.kytAdapter,
      externalScreeningUrl: screeningOptions?.externalScreeningUrl,
    });
  }

  async tick(): Promise<string[]> {
    const active = await this.db.query<{
      id: string;
      merchant_id: string;
      solana_reference_pubkey: string;
      merchant_recipient_address: string;
      expected_raw_amount: string;
      fee_raw_amount: string;
      token_address: string;
    }>(
      `SELECT cs.id, cs.merchant_id, cs.solana_reference_pubkey, cs.merchant_recipient_address,
              COALESCE(cs.expected_raw_amount, cs.base_raw_amount)::text AS expected_raw_amount,
              COALESCE(cs.fee_raw_amount, 0)::text AS fee_raw_amount,
              st.token_address
       FROM checkout_sessions cs
       JOIN supported_tokens st ON st.chain = 'solana' AND st.symbol = cs.locked_token
       WHERE cs.locked_chain = 'solana'
         AND cs.rail = 'SOLANA_ATOMIC'
         AND cs.solana_reference_pubkey IS NOT NULL
         AND cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING')`,
    );

    const settled: string[] = [];

    for (const row of active.rows) {
      const expectedFeeRaw = BigInt(row.fee_raw_amount);
      const verified = await findFinalizedSolanaReferencePayment({
        connection: this.connection,
        referencePubkey: new PublicKey(row.solana_reference_pubkey),
        expectedMint: new PublicKey(row.token_address),
        expectedMerchantWallet: new PublicKey(row.merchant_recipient_address),
        expectedPlatformFeeWallet:
          expectedFeeRaw > 0n && this.platformFeeWalletBase58
            ? new PublicKey(this.platformFeeWalletBase58)
            : undefined,
        expectedTotalRaw: BigInt(row.expected_raw_amount),
        expectedFeeRaw,
      });

      if (!verified) continue;

      const screening = await this.screener.screenAddress(verified.payerAddress, {
        ...this.screeningOptions,
        chain: "solana",
      });

      const isFull =
        verified.fullSplitSatisfied &&
        verified.totalPaidRaw >= BigInt(row.expected_raw_amount);
      const nextStatus = !isFull
        ? "UNDERPAID"
        : screening.allowed
          ? "PAID"
          : "COMPLIANCE_QUARANTINED";
      const quarantineReason = !screening.allowed
        ? screening.decision === "BLOCK_HIGH_RISK_KYT"
          ? `Solana payer ${verified.payerAddress} quarantined by KYT risk screening`
          : screening.sanctioned
            ? `Solana payer ${verified.payerAddress} quarantined by OFAC SDN sanctions screening (${screening.source})`
            : `Solana sanctions verification unavailable (${screening.error ?? screening.source}) — quarantined pending review`
        : null;

      const client = await this.db.connect();
      try {
        await client.query("BEGIN");

        await recordComplianceScreening(client, {
          merchantId: row.merchant_id,
          sessionId: row.id,
          chain: "solana",
          context: "INDEXER_SETTLEMENT",
          result: screening,
          auditDecision: screening.allowed
            ? "ALLOW"
            : screening.decision === "BLOCK_HIGH_RISK_KYT"
              ? "QUARANTINED_HIGH_RISK_KYT"
              : screening.sanctioned
                ? "QUARANTINED_SANCTIONED"
                : "QUARANTINED_ORACLE_UNAVAILABLE",
        });

        await client.query(
          `INSERT INTO onchain_payments (
             id, session_id, chain, tx_hash, log_index, block_number, block_hash,
             payer_address, token_address, raw_amount, fee_settled_onchain, finalized_at
           )
           VALUES ($1, $2, 'solana', $3, 0, $4, $5, $6, $7, $8::numeric, TRUE, CASE WHEN $9 = 'PAID' THEN NOW() ELSE NULL END)
           ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
          [
            `solana:${verified.signature}:0`,
            row.id,
            verified.signature,
            String(verified.slot),
            `slot_${verified.slot}`,
            verified.payerAddress,
            row.token_address,
            verified.totalPaidRaw.toString(),
            nextStatus,
          ],
        );

        await client.query(
          `UPDATE checkout_sessions
           SET status = $1::session_status,
               paid_raw_amount = $2::numeric,
               confirmations = 1,
               compliance_hold_reason = COALESCE($4, compliance_hold_reason),
               paid_at = CASE WHEN $1 = 'PAID' THEN COALESCE(paid_at, NOW()) ELSE paid_at END
           WHERE id = $3`,
          [nextStatus, verified.totalPaidRaw.toString(), row.id, quarantineReason],
        );

        // Workstream 4.3: Suppress checkout.session.completed when COMPLIANCE_QUARANTINED!
        if (nextStatus === "PAID") {
          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.completed",
          });
        } else if (nextStatus === "UNDERPAID") {
          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.underpaid",
          });
        }

        await client.query("COMMIT");
        if (nextStatus === "PAID") settled.push(row.id);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    return settled;
  }
}
