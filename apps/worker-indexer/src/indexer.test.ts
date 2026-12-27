import { describe, expect, it } from "vitest";
import { base } from "viem/chains";
import type { Address, Hex } from "viem";
import {
  addDynamicDenylistEntry,
  computeSessionBytes32,
  lockDirectTransferFingerprint,
} from "@zerohold/core-ledger";
import {
  createDbPool,
  DEMO_MERCHANT_ID,
  DEMO_WEBHOOK_SECRET,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import { verifyZeroholdWebhook } from "@zerohold/sdk";
import {
  EvmChainIndexer,
  WebhookDeliveryEngine,
  type Erc20TransferLog,
  type EvmBlockSummary,
  type RouterSessionPaidLog,
} from "./index.js";

const ROUTER_ADDR: Address = "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318";
const OFFICIAL_BASE_USDC: Address = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const FAKE_SCAM_USDC: Address = "0xdead00000000000000000000000000000000beef";
const MERCHANT_WALLET: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const BUYER_WALLET: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

describe("@zerohold/worker-indexer Reorg state machine, fake-token immunity, COMPLIANCE_QUARANTINED & webhook engine", () => {
  it("ignores fake ERC20 tokens, handles Chain Reorg rollback cleanly, settles SAAS_DIRECT (0 fee deduction) & delivers signed webhooks", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const sid = "zh_cs_live_reorg_railb_01";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, client_reference_id, amount_usd_micro,
           status, required_confirmations, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 'ord_99', 149000000, 'OPEN', 3,
                   'https://acme.example/ok', 'https://acme.example/cancel',
                   NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
        [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
      );

      const client = await db.connect();
      let expectedRaw = 0n;
      try {
        await client.query("BEGIN");
        const locked = await lockDirectTransferFingerprint(client, {
          sessionId: sid,
          chain: "base",
          tokenSymbol: "USDC",
          merchantAddress: MERCHANT_WALLET,
          baseAmountMicroUsd: 149_000_000n,
          tokenDecimals: 6,
          feeBps: 0,
          requiredConfirmations: 3,
        });
        expectedRaw = locked.expectedRawAmount;
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      expect(expectedRaw).toBe(149_000_100n);

      let headNumber = 1000n;
      const blocks = new Map<bigint, EvmBlockSummary>();
      for (let b = 975n; b <= 1000n; b++) {
        blocks.set(b, {
          number: b,
          hash: `0x${b.toString(16).padStart(64, "0")}` as Hex,
          parentHash: `0x${(b - 1n).toString(16).padStart(64, "0")}` as Hex,
        });
      }
      const routerLogs: RouterSessionPaidLog[] = [];
      let transferLogs: Erc20TransferLog[] = [];

      const indexer = new EvmChainIndexer(
        db,
        "base",
        base,
        ["http://mock-rpc-1", "http://mock-rpc-2"],
        ROUTER_ADDR,
        3n,
        {
          getBlockNumber: async () => headNumber,
          getBlock: async ({ blockNumber }) => {
            const b = blocks.get(blockNumber);
            if (!b) throw new Error(`Missing block ${blockNumber}`);
            return b;
          },
          getRouterLogs: async () => routerLogs,
          getTransferLogs: async () => transferLogs,
        },
        { oracleReader: async () => false },
      );

      await indexer.tick();

      headNumber = 1001n;
      blocks.set(1001n, {
        number: 1001n,
        hash: ("0x" + "a1".repeat(32)) as Hex,
        parentHash: blocks.get(1000n)!.hash,
      });
      transferLogs = [
        {
          address: FAKE_SCAM_USDC,
          transactionHash: ("0x" + "bad0".repeat(16)) as Hex,
          blockNumber: 1001n,
          blockHash: ("0x" + "a1".repeat(32)) as Hex,
          logIndex: 0,
          args: { from: BUYER_WALLET, to: MERCHANT_WALLET, value: 149_000_100n },
        },
        {
          address: OFFICIAL_BASE_USDC,
          transactionHash: ("0x" + "f001".repeat(16)) as Hex,
          blockNumber: 1001n,
          blockHash: ("0x" + "a1".repeat(32)) as Hex,
          logIndex: 1,
          args: { from: BUYER_WALLET, to: MERCHANT_WALLET, value: 149_000_100n },
        },
      ];

      await indexer.tick();

      const paymentsAfter1001 = await db.query<{ token_address: string }>(
        `SELECT token_address FROM onchain_payments WHERE session_id = $1`,
        [sid],
      );
      expect(paymentsAfter1001.rows.length).toBe(1);
      expect(paymentsAfter1001.rows[0]?.token_address).toBe(OFFICIAL_BASE_USDC);

      // Block 1002: Chain Reorg!
      headNumber = 1002n;
      blocks.set(1001n, {
        number: 1001n,
        hash: ("0x" + "b1".repeat(32)) as Hex,
        parentHash: blocks.get(1000n)!.hash,
      });
      blocks.set(1002n, {
        number: 1002n,
        hash: ("0x" + "b2".repeat(32)) as Hex,
        parentHash: ("0x" + "b1".repeat(32)) as Hex,
      });
      transferLogs = [];

      const reorgTick = await indexer.tick();
      expect(reorgTick.reorgDetected).toBe(true);

      const afterReorg = await db.query<{ status: string; confirmations: number }>(
        `SELECT status::text, confirmations FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(afterReorg.rows[0]?.status).toBe("OPEN");
      expect(afterReorg.rows[0]?.confirmations).toBe(0);

      // Canonical chain mines tx in block 1002 -> head advances to 1004 (3 confirmations)
      headNumber = 1004n;
      blocks.set(1003n, {
        number: 1003n,
        hash: ("0x" + "b3".repeat(32)) as Hex,
        parentHash: ("0x" + "b2".repeat(32)) as Hex,
      });
      blocks.set(1004n, {
        number: 1004n,
        hash: ("0x" + "b4".repeat(32)) as Hex,
        parentHash: ("0x" + "b3".repeat(32)) as Hex,
      });
      transferLogs = [
        {
          address: OFFICIAL_BASE_USDC,
          transactionHash: ("0x" + "c002".repeat(16)) as Hex,
          blockNumber: 1002n,
          blockHash: ("0x" + "b2".repeat(32)) as Hex,
          logIndex: 0,
          args: { from: BUYER_WALLET, to: MERCHANT_WALLET, value: 149_000_100n },
        },
      ];

      const settleTick = await indexer.tick();
      expect(settleTick.settledSessionIds).toContain(sid);

      // In default SAAS_DIRECT mode (fee_bps = 0), Credit Tank remains untouched ($5.00)!
      const merch = await db.query<{ credit_balance_micro_usd: string }>(
        `SELECT credit_balance_micro_usd::text FROM merchants WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      expect(BigInt(merch.rows[0]!.credit_balance_micro_usd)).toBe(5_000_000n);

      let deliveredRawBody = "";
      let deliveredSignature = "";
      let legacyHeaderPresent = false;
      const webhookEngine = new WebhookDeliveryEngine(db, {
        fetchImpl: (async (_url, init) => {
          deliveredRawBody = String(init?.body ?? "");
          const headers = init?.headers as Record<string, string>;
          deliveredSignature = headers["zerohold-signature"] ?? "";
          legacyHeaderPresent = Object.keys(headers).some(
            (h) => h.toLowerCase().endsWith("-signature") && h.toLowerCase() !== "zerohold-signature",
          );
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch,
      });

      const count = await webhookEngine.processDueWebhooks();
      expect(count).toBe(1);
      expect(legacyHeaderPresent).toBe(false);
      expect(
        verifyZeroholdWebhook(deliveredRawBody, deliveredSignature, DEMO_WEBHOOK_SECRET, 300),
      ).toBe(true);
    } finally {
      await db.end();
    }
  });

  it("transitions direct transfers from sanctioned or KYT high-risk payers to COMPLIANCE_QUARANTINED and suppresses checkout.session.completed webhooks", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const sid = "zh_cs_live_sanctioned_railb_01";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, client_reference_id, amount_usd_micro,
           status, required_confirmations, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 'ord_quarantine_01', 149000000, 'OPEN', 3,
                   'https://acme.example/ok', 'https://acme.example/cancel',
                   NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
        [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
      );

      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await lockDirectTransferFingerprint(client, {
          sessionId: sid,
          chain: "base",
          tokenSymbol: "USDC",
          merchantAddress: MERCHANT_WALLET,
          baseAmountMicroUsd: 149_000_000n,
          tokenDecimals: 6,
          feeBps: 0,
          requiredConfirmations: 3,
        });
        await client.query("COMMIT");
      } finally {
        client.release();
      }

      const SANCTIONED_SENDER: Address = "0x098b716b8aaf21512996dc57eb0615e2383e2f96";
      const blocks = new Map<bigint, EvmBlockSummary>();
      for (let b = 2000n; b <= 2004n; b++) {
        blocks.set(b, {
          number: b,
          hash: `0x${b.toString(16).padStart(64, "0")}` as Hex,
          parentHash: `0x${(b - 1n).toString(16).padStart(64, "0")}` as Hex,
        });
      }

      let headNumber = 2000n;
      let transferLogs: Erc20TransferLog[] = [];
      const indexer = new EvmChainIndexer(
        db,
        "base",
        base,
        ["http://mock-rpc-1"],
        ROUTER_ADDR,
        3n,
        {
          getBlockNumber: async () => headNumber,
          getBlock: async ({ blockNumber }) => blocks.get(blockNumber)!,
          getRouterLogs: async () => [],
          getTransferLogs: async () => transferLogs,
        },
        { oracleReader: async () => false },
      );

      await indexer.tick();

      headNumber = 2004n;
      transferLogs = [
        {
          address: OFFICIAL_BASE_USDC,
          transactionHash: ("0x" + "e999".repeat(16)) as Hex,
          blockNumber: 2001n,
          blockHash: blocks.get(2001n)!.hash,
          logIndex: 0,
          args: { from: SANCTIONED_SENDER, to: MERCHANT_WALLET, value: 149_000_100n },
        },
      ];

      const tickRes = await indexer.tick();
      expect(tickRes.settledSessionIds).not.toContain(sid);

      const quarantined = await db.query<{
        status: string;
        compliance_hold_reason: string | null;
      }>(
        `SELECT status::text, compliance_hold_reason FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(quarantined.rows[0]?.status).toBe("COMPLIANCE_QUARANTINED");
      expect(quarantined.rows[0]?.compliance_hold_reason).toContain("quarantined");

      // Workstream 4.3: checkout.session.completed MUST be completely suppressed!
      const webhooks = await db.query<{ event_type: string }>(
        `SELECT event_type FROM webhook_events WHERE session_id = $1`,
        [sid],
      );
      expect(webhooks.rows).toEqual([]);

      const screenings = await db.query<{ decision: string }>(
        `SELECT decision FROM compliance_screenings WHERE session_id = $1`,
        [sid],
      );
      expect(screenings.rows[0]?.decision).toBe("QUARANTINED_SANCTIONED");

      const riskEvents = await db.query<{ rule_triggered: string; action_taken: string }>(
        `SELECT rule_triggered, action_taken FROM aml_risk_events WHERE session_id = $1`,
        [sid],
      );
      expect(riskEvents.rows[0]?.rule_triggered).toBe("SANCTIONS_QUARANTINE");
      expect(riskEvents.rows[0]?.action_taken).toBe("COMPLIANCE_QUARANTINED");
    } finally {
      await db.end();
    }
  });

  it("enforces v5 AML Radar in EvmChainIndexer: dynamic denylist quarantine, velocity COMPLIANCE_HOLD, and opt-in alert webhooks", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      // Enable opt-in AML alert webhooks and set single-tx hold threshold to $500.00
      await db.query(
        `UPDATE merchants
         SET aml_alert_webhooks_enabled = TRUE,
             aml_max_single_tx_micro_usd = 500000000
         WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );

      const BLACKLISTED_PAYER: Address = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
      await addDynamicDenylistEntry(db, {
        merchantId: DEMO_MERCHANT_ID,
        chain: "base",
        address: BLACKLISTED_PAYER,
        category: "RANSOMWARE",
        reason: "Flagged darknet cluster",
      });

      const sidQuarantine = "zh_cs_live_radar_denylist_01";
      const sidHold = "zh_cs_live_radar_hold_01";
      for (const [sid, micro] of [
        [sidQuarantine, 100_000_000n],
        [sidHold, 600_000_000n],
      ] as const) {
        await db.query(
          `INSERT INTO checkout_sessions (
             id, session_bytes32, merchant_id, client_reference_id, amount_usd_micro,
             status, required_confirmations, success_url, cancel_url, expires_at, grace_expires_at
           ) VALUES ($1, $2, $3, $1, $4::bigint, 'OPEN', 3,
                     'https://acme.example/ok', 'https://acme.example/cancel',
                     NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
          [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID, micro.toString()],
        );
      }

      let expectedQuarantineRaw = 0n;
      let expectedHoldRaw = 0n;
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const l1 = await lockDirectTransferFingerprint(client, {
          sessionId: sidQuarantine,
          chain: "base",
          tokenSymbol: "USDC",
          merchantAddress: MERCHANT_WALLET,
          baseAmountMicroUsd: 100_000_000n,
          tokenDecimals: 6,
          feeBps: 0,
          requiredConfirmations: 3,
        });
        expectedQuarantineRaw = l1.expectedRawAmount;
        const l2 = await lockDirectTransferFingerprint(client, {
          sessionId: sidHold,
          chain: "base",
          tokenSymbol: "USDC",
          merchantAddress: MERCHANT_WALLET,
          baseAmountMicroUsd: 600_000_000n,
          tokenDecimals: 6,
          feeBps: 0,
          requiredConfirmations: 3,
        });
        expectedHoldRaw = l2.expectedRawAmount;
        await client.query("COMMIT");
      } finally {
        client.release();
      }

      const blocks = new Map<bigint, EvmBlockSummary>();
      for (let b = 3000n; b <= 3005n; b++) {
        blocks.set(b, {
          number: b,
          hash: `0x${b.toString(16).padStart(64, "0")}` as Hex,
          parentHash: `0x${(b - 1n).toString(16).padStart(64, "0")}` as Hex,
        });
      }

      let headNumber = 3000n;
      let transferLogs: Erc20TransferLog[] = [];
      const indexer = new EvmChainIndexer(
        db,
        "base",
        base,
        ["http://mock-rpc-1"],
        ROUTER_ADDR,
        3n,
        {
          getBlockNumber: async () => headNumber,
          getBlock: async ({ blockNumber }) => blocks.get(blockNumber)!,
          getRouterLogs: async () => [],
          getTransferLogs: async () => transferLogs,
        },
        { oracleReader: async () => false },
      );

      await indexer.tick();

      headNumber = 3004n;
      transferLogs = [
        {
          address: OFFICIAL_BASE_USDC,
          transactionHash: ("0x" + "d101".repeat(16)) as Hex,
          blockNumber: 3001n,
          blockHash: blocks.get(3001n)!.hash,
          logIndex: 0,
          args: { from: BLACKLISTED_PAYER, to: MERCHANT_WALLET, value: expectedQuarantineRaw },
        },
        {
          address: OFFICIAL_BASE_USDC,
          transactionHash: ("0x" + "d202".repeat(16)) as Hex,
          blockNumber: 3001n,
          blockHash: blocks.get(3001n)!.hash,
          logIndex: 1,
          args: { from: BUYER_WALLET, to: MERCHANT_WALLET, value: expectedHoldRaw },
        },
      ];

      const tickRes = await indexer.tick();
      expect(tickRes.settledSessionIds).toEqual([]);

      const statuses = await db.query<{ id: string; status: string }>(
        `SELECT id, status::text FROM checkout_sessions WHERE id = ANY($1::text[])`,
        [[sidQuarantine, sidHold]],
      );
      const mapStatus = new Map(statuses.rows.map((r) => [r.id, r.status]));
      expect(mapStatus.get(sidQuarantine)).toBe("COMPLIANCE_QUARANTINED");
      expect(mapStatus.get(sidHold)).toBe("COMPLIANCE_HOLD");

      const webhooks = await db.query<{ session_id: string; event_type: string }>(
        `SELECT session_id, event_type FROM webhook_events WHERE session_id = ANY($1::text[])`,
        [[sidQuarantine, sidHold]],
      );
      const mapWh = new Map(webhooks.rows.map((w) => [w.session_id, w.event_type]));
      expect(mapWh.get(sidQuarantine)).toBe("checkout.session.compliance_quarantined");
      expect(mapWh.get(sidHold)).toBe("checkout.session.compliance_hold");
    } finally {
      await db.end();
    }
  });
});
