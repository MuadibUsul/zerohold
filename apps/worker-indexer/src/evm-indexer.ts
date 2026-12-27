import {
  createPublicClient,
  fallback,
  http,
  parseAbiItem,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import {
  createComplianceScreener,
  evaluateAmlBehavioralRadar,
  recordAmlRiskEvent,
  recordComplianceScreening,
  sendOpsAlert,
  settleSessionCreditDeduction,
  type ComplianceAuditDecision,
  type ComplianceScreener,
  type OfacScreeningResult,
  type ScreenAddressOptions,
} from "@zerohold/core-ledger";
import type { DbPoolLike } from "@zerohold/db";
import {
  enqueueLowCreditWebhookEvent,
  enqueueSessionWebhookEvent,
} from "./webhook-worker.js";

export const SESSION_PAID_EVENT = parseAbiItem(
  "event SessionPaid(bytes32 indexed sessionId, address indexed merchant, address indexed token, address payer, uint256 merchantNetAmount, uint256 platformFeeAmount)",
);
export const ERC20_TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

export interface EvmBlockSummary {
  number: bigint;
  hash: Hex;
  parentHash: Hex;
}

export interface RouterSessionPaidLog {
  transactionHash: Hex | null;
  blockNumber: bigint | null;
  blockHash: Hex | null;
  logIndex: number | null;
  args: {
    sessionId?: Hex;
    merchant?: Address;
    token?: Address;
    payer?: Address;
    merchantNetAmount?: bigint;
    platformFeeAmount?: bigint;
  };
}

export interface Erc20TransferLog {
  address: Address;
  transactionHash: Hex | null;
  blockNumber: bigint | null;
  blockHash: Hex | null;
  logIndex: number | null;
  args: {
    from?: Address;
    to?: Address;
    value?: bigint;
  };
}

export interface EvmRpcClientLike {
  getBlockNumber(): Promise<bigint>;
  getBlock(params: { blockNumber: bigint }): Promise<EvmBlockSummary>;
  getRouterLogs(params: {
    address: Address;
    fromBlock: bigint;
    toBlock: bigint;
  }): Promise<RouterSessionPaidLog[]>;
  getTransferLogs(params: {
    tokenAddresses: Address[];
    recipientAddresses: Address[];
    fromBlock: bigint;
    toBlock: bigint;
  }): Promise<Erc20TransferLog[]>;
}

/**
 * Dual-RPC Failover Block Scanner & Chain Reorg Rollback State Machine (Section 7.3).
 */
export class EvmChainIndexer {
  private readonly rpc: EvmRpcClientLike;
  private readonly screener: ComplianceScreener;

  constructor(
    private readonly db: DbPoolLike,
    private readonly chainKey: "base" | "arbitrum" | "polygon" | "bsc",
    private readonly viemChain: Chain,
    private readonly rpcUrls: [string, ...string[]],
    private readonly routerAddress: Address,
    private readonly requiredConfirmations: bigint,
    injectedRpcClient?: EvmRpcClientLike,
    private readonly screeningOptions?: ScreenAddressOptions,
  ) {
    this.screener = createComplianceScreener({
      oracleReader: screeningOptions?.oracleReader,
      kytAdapter: screeningOptions?.kytAdapter,
      externalScreeningUrl: screeningOptions?.externalScreeningUrl,
    });
    if (injectedRpcClient) {
      this.rpc = injectedRpcClient;
    } else {
      const publicClient = createPublicClient({
        chain: this.viemChain,
        transport: fallback(
          this.rpcUrls.map((url) => http(url, { timeout: 8_000, retryCount: 2 })),
          { rank: true },
        ),
      });

      this.rpc = {
        getBlockNumber: () => publicClient.getBlockNumber(),
        getBlock: async ({ blockNumber }) => {
          const b = await publicClient.getBlock({ blockNumber });
          return {
            number: b.number,
            hash: b.hash,
            parentHash: b.parentHash,
          };
        },
        getRouterLogs: async ({ address, fromBlock, toBlock }) => {
          const logs = await publicClient.getLogs({
            address,
            event: SESSION_PAID_EVENT,
            fromBlock,
            toBlock,
          });
          return logs as unknown as RouterSessionPaidLog[];
        },
        getTransferLogs: async ({ tokenAddresses, recipientAddresses, fromBlock, toBlock }) => {
          const logs = await publicClient.getLogs({
            address: tokenAddresses,
            event: ERC20_TRANSFER_EVENT,
            args: { to: recipientAddresses },
            fromBlock,
            toBlock,
          });
          return logs as unknown as Erc20TransferLog[];
        },
      };
    }
  }

  async tick(): Promise<{
    headNumber: bigint;
    reorgDetected: boolean;
    settledSessionIds: string[];
  }> {
    const headNumber = await this.rpc.getBlockNumber();
    const cursor = await this.getOrInitCursor(headNumber);

    if (cursor.lastBlockNumber >= headNumber) {
      const settledSessionIds = await this.promoteConfirmingSessions(headNumber);
      return { headNumber, reorgDetected: false, settledSessionIds };
    }

    const nextBlockNumber = cursor.lastBlockNumber + 1n;
    const nextBlock = await this.rpc.getBlock({ blockNumber: nextBlockNumber });

    // Critical Chain Reorg Continuity Check: block.parentHash MUST match cursor.lastBlockHash
    if (nextBlock.parentHash.toLowerCase() !== cursor.lastBlockHash.toLowerCase()) {
      await this.handleReorg(cursor.lastBlockNumber);
      return { headNumber, reorgDetected: true, settledSessionIds: [] };
    }

    // Batch fetch up to 200 blocks per tick
    const toBlock = headNumber - nextBlockNumber > 199n ? nextBlockNumber + 199n : headNumber;
    const endBlock =
      toBlock === nextBlockNumber
        ? nextBlock
        : await this.rpc.getBlock({ blockNumber: toBlock });

    // 1. Scan Rail A: ZeroholdRouter SessionPaid events (skip when router is 0x0000...0000)
    const routerLogs =
      this.routerAddress.toLowerCase() === "0x0000000000000000000000000000000000000000"
        ? []
        : await this.rpc.getRouterLogs({
            address: this.routerAddress,
            fromBlock: nextBlockNumber,
            toBlock,
          });

    for (const log of routerLogs) {
      if (!log.transactionHash || log.blockNumber === null || !log.blockHash) continue;
      const totalPaid = (log.args.merchantNetAmount ?? 0n) + (log.args.platformFeeAmount ?? 0n);
      await this.recordRouterPayment({
        sessionBytes32: log.args.sessionId!,
        tokenAddress: log.args.token!.toLowerCase(),
        payerAddress: log.args.payer!.toLowerCase(),
        rawAmount: totalPaid,
        txHash: log.transactionHash.toLowerCase(),
        logIndex: log.logIndex ?? 0,
        blockNumber: log.blockNumber,
        blockHash: log.blockHash.toLowerCase(),
      });
    }

    // 2. Scan Rail B: Active DIRECT_TRANSFER whitelisted tokens & merchant recipient wallets
    const activeTargets = await this.getActiveDirectTransferTargets();
    if (
      activeTargets.tokenAddresses.length > 0 &&
      activeTargets.merchantAddresses.length > 0
    ) {
      const transferLogs = await this.rpc.getTransferLogs({
        tokenAddresses: activeTargets.tokenAddresses,
        recipientAddresses: activeTargets.merchantAddresses,
        fromBlock: nextBlockNumber,
        toBlock,
      });

      for (const log of transferLogs) {
        if (!log.transactionHash || log.blockNumber === null || !log.blockHash) continue;
        await this.matchDirectTransferPayment({
          tokenAddress: log.address.toLowerCase(),
          recipientAddress: log.args.to!.toLowerCase(),
          payerAddress: log.args.from!.toLowerCase(),
          rawAmount: log.args.value ?? 0n,
          txHash: log.transactionHash.toLowerCase(),
          logIndex: log.logIndex ?? 0,
          blockNumber: log.blockNumber,
          blockHash: log.blockHash.toLowerCase(),
        });
      }
    }

    await this.db.query(
      `UPDATE chain_cursors
       SET last_block_number = $1, last_block_hash = $2, updated_at = NOW()
       WHERE chain = $3::chain_id`,
      [toBlock.toString(), endBlock.hash.toLowerCase(), this.chainKey],
    );

    const settledSessionIds = await this.promoteConfirmingSessions(headNumber);
    return { headNumber, reorgDetected: false, settledSessionIds };
  }

  /**
   * When parentHash discontinuity (Chain Reorg) is detected:
   * Roll back 20 blocks (or genesis floor), mark unfinalized payments on orphaned blocks as orphaned = TRUE,
   * and reset DETECTED / CONFIRMING sessions back to OPEN with confirmations = 0.
   */
  public async handleReorg(
    divergedAtBlock: bigint,
    rollbackDepth = this.requiredConfirmations * 2n > 20n ? this.requiredConfirmations * 2n : 20n,
  ): Promise<void> {
    const safeRollbackTo = divergedAtBlock > rollbackDepth ? divergedAtBlock - rollbackDepth : 0n;
    const anchorBlock = await this.rpc.getBlock({ blockNumber: safeRollbackTo });

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const orphaned = await client.query<{ session_id: string }>(
        `UPDATE onchain_payments
         SET orphaned = TRUE
         WHERE chain = $1::chain_id AND block_number > $2 AND orphaned = FALSE
         RETURNING session_id`,
        [this.chainKey, safeRollbackTo.toString()],
      );

      if (orphaned.rows.length > 0) {
        const sessionIds = [...new Set(orphaned.rows.map((r) => r.session_id))];
        await client.query(
          `UPDATE checkout_sessions
           SET status = CASE WHEN expires_at <= NOW() AND grace_expires_at > NOW() THEN 'GRACE'::session_status ELSE 'OPEN'::session_status END,
               confirmations = 0, paid_raw_amount = 0
           WHERE id = ANY($1::text[]) AND status IN ('DETECTED', 'CONFIRMING')`,
          [sessionIds],
        );
      }

      await client.query(
        `UPDATE chain_cursors
         SET last_block_number = $1, last_block_hash = $2, updated_at = NOW()
         WHERE chain = $3::chain_id`,
        [safeRollbackTo.toString(), anchorBlock.hash.toLowerCase(), this.chainKey],
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  private async getOrInitCursor(headNumber: bigint) {
    const res = await this.db.query<{ last_block_number: string; last_block_hash: string }>(
      `SELECT last_block_number::text, last_block_hash FROM chain_cursors WHERE chain = $1::chain_id`,
      [this.chainKey],
    );
    if (res.rows[0]) {
      return {
        lastBlockNumber: BigInt(res.rows[0].last_block_number),
        lastBlockHash: res.rows[0].last_block_hash,
      };
    }
    const headBlock = await this.rpc.getBlock({ blockNumber: headNumber });
    await this.db.query(
      `INSERT INTO chain_cursors (chain, last_block_number, last_block_hash)
       VALUES ($1::chain_id, $2, $3)`,
      [this.chainKey, headNumber.toString(), headBlock.hash.toLowerCase()],
    );
    return { lastBlockNumber: headNumber, lastBlockHash: headBlock.hash.toLowerCase() };
  }

  private async getActiveDirectTransferTargets(): Promise<{
    tokenAddresses: Address[];
    merchantAddresses: Address[];
  }> {
    const res = await this.db.query<{ token_address: string; recipient: string }>(
      `SELECT DISTINCT st.token_address, lower(cs.merchant_recipient_address) AS recipient
       FROM checkout_sessions cs
       JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
       WHERE cs.locked_chain = $1::chain_id
         AND cs.rail = 'DIRECT_TRANSFER'
         AND (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE')
              OR (cs.status = 'EXPIRED' AND cs.grace_expires_at > NOW()))`,
      [this.chainKey],
    );
    return {
      tokenAddresses: [...new Set(res.rows.map((r) => r.token_address as Address))],
      merchantAddresses: [...new Set(res.rows.map((r) => r.recipient as Address))],
    };
  }

  public async recordRouterPayment(p: {
    sessionBytes32: Hex;
    tokenAddress: string;
    payerAddress: string;
    rawAmount: bigint;
    txHash: string;
    logIndex: number;
    blockNumber: bigint;
    blockHash: string;
  }) {
    // Validates official whitelisted token address + writes idempotent onchain_payments row
    await this.db.query(
      `WITH matched AS (
         SELECT cs.id
         FROM checkout_sessions cs
         JOIN supported_tokens st ON st.chain = $1::chain_id AND st.symbol = cs.locked_token
         WHERE cs.session_bytes32 = $2
           AND lower(st.token_address) = $3
       )
       INSERT INTO onchain_payments (
         id, session_id, chain, tx_hash, log_index, block_number, block_hash,
         payer_address, token_address, raw_amount, fee_settled_onchain
       )
       SELECT
         concat($1::text, ':', $4::text, ':', ($5::int)::text),
         matched.id, $1::chain_id, $4::text, $5::int, $6::bigint, $7::text, $8::text, $3::text, $9::numeric, TRUE
       FROM matched
       ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
      [
        this.chainKey,
        p.sessionBytes32,
        p.tokenAddress.toLowerCase(),
        p.txHash.toLowerCase(),
        p.logIndex,
        p.blockNumber.toString(),
        p.blockHash.toLowerCase(),
        p.payerAddress.toLowerCase(),
        p.rawAmount.toString(),
      ],
    );
  }

  public async matchDirectTransferPayment(p: {
    tokenAddress: string;
    recipientAddress: string;
    payerAddress: string;
    rawAmount: bigint;
    txHash: string;
    logIndex: number;
    blockNumber: bigint;
    blockHash: string;
  }) {
    await this.db.query(
      `WITH matched AS (
         SELECT cs.id
         FROM checkout_sessions cs
         JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
         WHERE cs.locked_chain = $1::chain_id
           AND lower(st.token_address) = $2
           AND lower(cs.merchant_recipient_address) = $3
           AND cs.rail = 'DIRECT_TRANSFER'
           AND cs.expected_raw_amount = $4::numeric
           AND (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE')
                OR (cs.status = 'EXPIRED' AND cs.grace_expires_at > NOW()))
         ORDER BY cs.created_at DESC
         LIMIT 1
       )
       INSERT INTO onchain_payments (
         id, session_id, chain, tx_hash, log_index, block_number, block_hash,
         payer_address, token_address, raw_amount, fee_settled_onchain
       )
       SELECT
         concat($1::text, ':', $5::text, ':', ($6::int)::text),
         matched.id, $1::chain_id, $5::text, $6::int, $7::bigint, $8::text, $9::text, $2::text, $4::numeric, FALSE
       FROM matched
       ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
      [
        this.chainKey,
        p.tokenAddress.toLowerCase(),
        p.recipientAddress.toLowerCase(),
        p.rawAmount.toString(),
        p.txHash.toLowerCase(),
        p.logIndex,
        p.blockNumber.toString(),
        p.blockHash.toLowerCase(),
        p.payerAddress.toLowerCase(),
      ],
    );
  }

  public async promoteConfirmingSessions(headNumber: bigint): Promise<string[]> {
    // 1. Pre-screen payers of sessions about to reach finality OUTSIDE the DB transaction lock
    const readyCandidates = await this.db.query<{
      session_id: string;
      merchant_id: string;
      amount_usd_micro: string;
      aml_alert_webhooks_enabled: boolean;
      payer_address: string;
    }>(
      `SELECT DISTINCT cs.id AS session_id,
              cs.merchant_id,
              cs.amount_usd_micro::text AS amount_usd_micro,
              COALESCE(m.aml_alert_webhooks_enabled, FALSE) AS aml_alert_webhooks_enabled,
              op.payer_address
       FROM checkout_sessions cs
       JOIN merchants m ON m.id = cs.merchant_id
       JOIN (
         SELECT session_id, SUM(raw_amount) AS total_paid, MAX(block_number) AS max_block
         FROM onchain_payments
         WHERE chain = $3::chain_id AND orphaned = FALSE
         GROUP BY session_id
       ) sub ON sub.session_id = cs.id
       JOIN onchain_payments op ON op.session_id = cs.id AND op.chain = $3::chain_id AND op.orphaned = FALSE
       WHERE (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE')
              OR (cs.status = 'EXPIRED' AND cs.grace_expires_at > NOW()))
         AND sub.total_paid >= COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
         AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)`,
      [headNumber.toString(), this.requiredConfirmations.toString(), this.chainKey],
    );

    const sessionQuarantineReasons = new Map<string, string>();
    const sessionHoldReasons = new Map<string, string>();
    const sessionAlertWebhooksEnabled = new Map<string, boolean>();
    const screeningRecords: Array<{
      sessionId: string;
      merchantId: string;
      result: OfacScreeningResult;
      auditDecision: ComplianceAuditDecision;
    }> = [];
    const sanctionsRiskEvents: Array<{
      merchantId: string;
      sessionId: string;
      payerAddress: string;
      amountUsdMicro: bigint;
      detail: string;
    }> = [];

    for (const cand of readyCandidates.rows) {
      sessionAlertWebhooksEnabled.set(cand.session_id, Boolean(cand.aml_alert_webhooks_enabled));
      const orderAmountMicroUsd = BigInt(cand.amount_usd_micro);

      const [res, radar] = await Promise.all([
        this.screener.screenAddress(cand.payer_address, {
          ...this.screeningOptions,
          chain: this.chainKey,
        }),
        evaluateAmlBehavioralRadar(this.db, {
          merchantId: cand.merchant_id,
          sessionId: cand.session_id,
          payerAddress: cand.payer_address,
          chain: this.chainKey,
          orderAmountMicroUsd,
          actionOverrideOnBlock: "COMPLIANCE_QUARANTINED",
        }),
      ]);

      if (!res.allowed) {
        const reason =
          res.decision === "BLOCK_HIGH_RISK_KYT"
            ? `Payer ${cand.payer_address} quarantined by KYT risk screening (score ${res.riskScore ?? 100}: ${(res.riskCategories ?? []).join(",") || "high_risk"})`
            : res.sanctioned
              ? `Payer ${cand.payer_address} quarantined by sanctions screening (${res.source})`
              : `Sanctions oracle verification unavailable (${res.error ?? res.source}) — quarantined pending compliance review`;
        sessionQuarantineReasons.set(cand.session_id, reason);
        sessionHoldReasons.delete(cand.session_id);
        sanctionsRiskEvents.push({
          merchantId: cand.merchant_id,
          sessionId: cand.session_id,
          payerAddress: cand.payer_address,
          amountUsdMicro: orderAmountMicroUsd,
          detail: reason,
        });
        screeningRecords.push({
          sessionId: cand.session_id,
          merchantId: cand.merchant_id,
          result: res,
          auditDecision:
            res.decision === "BLOCK_HIGH_RISK_KYT"
              ? "QUARANTINED_HIGH_RISK_KYT"
              : res.sanctioned
                ? "QUARANTINED_SANCTIONED"
                : "QUARANTINED_ORACLE_UNAVAILABLE",
        });
      } else {
        screeningRecords.push({
          sessionId: cand.session_id,
          merchantId: cand.merchant_id,
          result: res,
          auditDecision: "ALLOW",
        });
        if (radar.action === "BLOCK") {
          const blockReason =
            radar.reason ??
            `Payer ${cand.payer_address} quarantined by Zerohold AML Radar (${radar.ruleTriggered ?? "DYNAMIC_DENYLIST"})`;
          sessionQuarantineReasons.set(cand.session_id, blockReason);
          sessionHoldReasons.delete(cand.session_id);
        } else if (
          radar.action === "COMPLIANCE_HOLD" &&
          !sessionQuarantineReasons.has(cand.session_id)
        ) {
          sessionHoldReasons.set(
            cand.session_id,
            radar.reason ?? "Held for AML velocity / anti-structuring compliance review",
          );
        }
      }
    }

    const quarantinedSessionIds = [...sessionQuarantineReasons.keys()];
    const heldSessionIds = [...sessionHoldReasons.keys()];

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      for (const rec of screeningRecords) {
        await recordComplianceScreening(client, {
          merchantId: rec.merchantId,
          sessionId: rec.sessionId,
          chain: this.chainKey,
          context: "INDEXER_SETTLEMENT",
          result: rec.result,
          auditDecision: rec.auditDecision,
        });
      }

      for (const sEvt of sanctionsRiskEvents) {
        await recordAmlRiskEvent(client, {
          merchantId: sEvt.merchantId,
          sessionId: sEvt.sessionId,
          chain: this.chainKey,
          payerAddress: sEvt.payerAddress,
          ruleTriggered: "SANCTIONS_QUARANTINE",
          severity: "CRITICAL",
          actionTaken: "COMPLIANCE_QUARANTINED",
          amountUsdMicro: sEvt.amountUsdMicro,
          detail: sEvt.detail,
        });
      }

      const updated = await client.query<{
        id: string;
        merchant_id: string;
        status: string;
        rail: string | null;
      }>(
        `UPDATE checkout_sessions cs
         SET confirmations = LEAST(999, GREATEST(0, ($1::bigint - sub.max_block + 1)::int)),
             paid_raw_amount = sub.total_paid,
             status = CASE
               WHEN sub.total_paid >= COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
                    AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)
                    AND cs.id = ANY($4::text[])
                 THEN 'COMPLIANCE_QUARANTINED'::session_status
               WHEN sub.total_paid >= COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
                    AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)
                    AND cs.id = ANY($5::text[])
                 THEN 'COMPLIANCE_HOLD'::session_status
               WHEN sub.total_paid >= COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
                    AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)
                 THEN 'PAID'::session_status
               WHEN sub.total_paid < COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
                    AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)
                 THEN 'UNDERPAID'::session_status
               WHEN ($1::bigint - sub.max_block + 1) <= 1
                 THEN 'DETECTED'::session_status
               ELSE 'CONFIRMING'::session_status
             END,
             paid_at = CASE
               WHEN sub.total_paid >= COALESCE(cs.expected_raw_amount, cs.base_raw_amount)
                    AND ($1::bigint - sub.max_block + 1) >= LEAST($2::bigint, cs.required_confirmations::bigint)
                    AND NOT (cs.id = ANY($4::text[]))
                    AND NOT (cs.id = ANY($5::text[]))
                 THEN COALESCE(cs.paid_at, NOW())
               ELSE cs.paid_at
             END
         FROM (
           SELECT session_id, SUM(raw_amount) AS total_paid, MAX(block_number) AS max_block
           FROM onchain_payments
           WHERE chain = $3::chain_id AND orphaned = FALSE
           GROUP BY session_id
         ) sub
         WHERE cs.id = sub.session_id
           AND (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE')
                OR (cs.status = 'EXPIRED' AND cs.grace_expires_at > NOW()))
         RETURNING cs.id, cs.merchant_id, cs.status::text, cs.rail::text`,
        [
          headNumber.toString(),
          this.requiredConfirmations.toString(),
          this.chainKey,
          quarantinedSessionIds,
          heldSessionIds,
        ],
      );

      const settledIds: string[] = [];
      const opsAlertsToFire: Array<{
        status: "COMPLIANCE_QUARANTINED" | "COMPLIANCE_HOLD";
        merchantId: string;
        sessionId: string;
        reason: string;
      }> = [];

      for (const row of updated.rows) {
        if (row.status === "PAID") {
          settledIds.push(row.id);
          await client.query(
            `UPDATE onchain_payments
             SET finalized_at = COALESCE(finalized_at, NOW())
             WHERE session_id = $1 AND orphaned = FALSE`,
            [row.id],
          );

          const creditRes = await settleSessionCreditDeduction(client, row.id);
          if (creditRes.deducted && creditRes.lowBalanceAlertTriggered) {
            await enqueueLowCreditWebhookEvent(
              client,
              row.merchant_id,
              creditRes.balanceAfterMicroUsd,
            );
          }

          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.completed",
          });
        } else if (row.status === "COMPLIANCE_QUARANTINED") {
          const reason =
            sessionQuarantineReasons.get(row.id) ??
            "Quarantined by sanctions/KYT screening — webhook suppressed";
          await client.query(
            `UPDATE checkout_sessions SET compliance_hold_reason = $1 WHERE id = $2`,
            [reason, row.id],
          );
          // Workstream 4.3 & v5 AML Radar: ALWAYS suppress checkout.session.completed; opt-in alert webhook only!
          if (sessionAlertWebhooksEnabled.get(row.id) === true) {
            await enqueueSessionWebhookEvent(client, {
              sessionId: row.id,
              eventType: "checkout.session.compliance_quarantined",
            });
          }
          opsAlertsToFire.push({
            status: "COMPLIANCE_QUARANTINED",
            merchantId: row.merchant_id,
            sessionId: row.id,
            reason,
          });
        } else if (row.status === "COMPLIANCE_HOLD") {
          const reason =
            sessionHoldReasons.get(row.id) ??
            "Held for AML behavioral velocity / anti-structuring review — webhook suppressed";
          await client.query(
            `UPDATE checkout_sessions SET compliance_hold_reason = $1 WHERE id = $2`,
            [reason, row.id],
          );
          if (sessionAlertWebhooksEnabled.get(row.id) === true) {
            await enqueueSessionWebhookEvent(client, {
              sessionId: row.id,
              eventType: "checkout.session.compliance_hold",
            });
          }
          opsAlertsToFire.push({
            status: "COMPLIANCE_HOLD",
            merchantId: row.merchant_id,
            sessionId: row.id,
            reason,
          });
        } else if (row.status === "UNDERPAID") {
          await enqueueSessionWebhookEvent(client, {
            sessionId: row.id,
            eventType: "checkout.session.underpaid",
          });
        }
      }

      // MED-01: Transition expired DIRECT_TRANSFER sessions into GRACE (protected by partial unique index!)
      // until grace_expires_at elapses, then transition GRACE / non-direct sessions to EXPIRED.
      await client.query(
        `UPDATE checkout_sessions
         SET status = 'GRACE'
         WHERE status = 'OPEN'
           AND rail = 'DIRECT_TRANSFER'
           AND expires_at <= NOW()
           AND grace_expires_at > NOW()`,
      );
      await client.query(
        `UPDATE checkout_sessions
         SET status = 'EXPIRED'
         WHERE (status = 'OPEN' AND expires_at <= NOW() AND (rail IS DISTINCT FROM 'DIRECT_TRANSFER' OR grace_expires_at <= NOW()))
            OR (status = 'GRACE' AND grace_expires_at <= NOW())`,
      );

      await client.query("COMMIT");

      for (const alert of opsAlertsToFire) {
        const isQuarantined = alert.status === "COMPLIANCE_QUARANTINED";
        sendOpsAlert({
          severity: isQuarantined ? "CRITICAL" : "WARN",
          category: isQuarantined ? "AML_QUARANTINE" : "AML_HOLD",
          title: isQuarantined
            ? `EVM session quarantined on ${this.chainKey} (${alert.sessionId})`
            : `EVM session placed in compliance hold on ${this.chainKey} (${alert.sessionId})`,
          detail: alert.reason,
          merchantId: alert.merchantId,
          sessionId: alert.sessionId,
        }).catch(() => {});
      }

      return settledIds;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}
