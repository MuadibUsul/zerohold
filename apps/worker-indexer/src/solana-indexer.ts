import { Connection, PublicKey } from "@solana/web3.js";
import {
  createComplianceScreener,
  evaluateAmlBehavioralRadar,
  recordAmlRiskEvent,
  recordComplianceScreening,
  sendOpsAlert,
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
      amount_usd_micro: string;
      aml_alert_webhooks_enabled: boolean;
      solana_reference_pubkey: string;
      merchant_recipient_address: string;
      expected_raw_amount: string;
      fee_raw_amount: string;
      token_address: string;
    }>(
      `SELECT cs.id, cs.merchant_id,
              cs.amount_usd_micro::text AS amount_usd_micro,
              COALESCE(m.aml_alert_webhooks_enabled, FALSE) AS aml_alert_webhooks_enabled,
              cs.solana_reference_pubkey, cs.merchant_recipient_address,
              COALESCE(cs.expected_raw_amount, cs.base_raw_amount)::text AS expected_raw_amount,
              COALESCE(cs.fee_raw_amount, 0)::text AS fee_raw_amount,
              st.token_address
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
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

      const orderAmountMicroUsd = BigInt(row.amount_usd_micro);
      const [screening, radar] = await Promise.all([
        this.screener.screenAddress(verified.payerAddress, {
          ...this.screeningOptions,
          chain: "solana",
        }),
        evaluateAmlBehavioralRadar(this.db, {
          merchantId: row.merchant_id,
          sessionId: row.id,
          payerAddress: verified.payerAddress,
          chain: "solana",
          orderAmountMicroUsd,
          actionOverrideOnBlock: "COMPLIANCE_QUARANTINED",
        }),
      ]);

      const isFull =
        verified.fullSplitSatisfied &&
        verified.totalPaidRaw >= BigInt(row.expected_raw_amount);

      let nextStatus: "UNDERPAID" | "PAID" | "COMPLIANCE_QUARANTINED" | "COMPLIANCE_HOLD";
      let quarantineReason: string | null = null;

      if (!isFull) {
        nextStatus = "UNDERPAID";
      } else if (!screening.allowed || radar.action === "BLOCK") {
        nextStatus = "COMPLIANCE_QUARANTINED";
        quarantineReason = !screening.allowed
          ? screening.decision === "BLOCK_HIGH_RISK_KYT"
            ? `Solana payer ${verified.payerAddress} quarantined by KYT risk screening`
            : screening.sanctioned
              ? `Solana payer ${verified.payerAddress} quarantined by OFAC SDN sanctions screening (${screening.source})`
              : `Solana sanctions verification unavailable (${screening.error ?? screening.source}) — quarantined pending review`
          : (radar.reason ??
            `Solana payer ${verified.payerAddress} quarantined by AML Radar (${radar.ruleTriggered ?? "DYNAMIC_DENYLIST"})`);
      } else if (radar.action === "COMPLIANCE_HOLD") {
        nextStatus = "COMPLIANCE_HOLD";
        quarantineReason =
          radar.reason ?? "Held for AML behavioral velocity / anti-structuring review";
      } else {
        nextStatus = "PAID";
      }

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

        if (isFull && !screening.allowed) {
          await recordAmlRiskEvent(client, {
            merchantId: row.merchant_id,
            sessionId: row.id,
            chain: "solana",
            payerAddress: verified.payerAddress,
            ruleTriggered: "SANCTIONS_QUARANTINE",
            severity: "CRITICAL",
            actionTaken: "COMPLIANCE_QUARANTINED",
            amountUsdMicro: orderAmountMicroUsd,
            detail:
              quarantineReason ??
              `Solana payer ${verified.payerAddress} quarantined by sanctions screening`,
          });
        }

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

        // Workstream 4.3 & v5 AML Radar: Suppress checkout.session.completed on COMPLIANCE_QUARANTINED & COMPLIANCE_HOLD!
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
        } else if (
          nextStatus === "COMPLIANCE_QUARANTINED" &&
          row.aml_alert_webhooks_enabled
        ) {
          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.compliance_quarantined",
          });
        } else if (
          nextStatus === "COMPLIANCE_HOLD" &&
          row.aml_alert_webhooks_enabled
        ) {
          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.compliance_hold",
          });
        }

        await client.query("COMMIT");
        if (nextStatus === "PAID") {
          settled.push(row.id);
        } else if (
          nextStatus === "COMPLIANCE_QUARANTINED" ||
          nextStatus === "COMPLIANCE_HOLD"
        ) {
          const isQuarantined = nextStatus === "COMPLIANCE_QUARANTINED";
          sendOpsAlert({
            severity: isQuarantined ? "CRITICAL" : "WARN",
            category: isQuarantined ? "AML_QUARANTINE" : "AML_HOLD",
            title: isQuarantined
              ? `Solana session quarantined (${row.id})`
              : `Solana session placed in compliance hold (${row.id})`,
            detail:
              quarantineReason ??
              `Solana session ${row.id} transitioned to ${nextStatus}`,
            merchantId: row.merchant_id,
            sessionId: row.id,
          }).catch(() => {});
        }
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
