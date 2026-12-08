import { describe, expect, it } from "vitest";
import { base } from "viem/chains";
import type { Address, Hex } from "viem";
import {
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

describe("@zerohold/worker-indexer Reorg state machine, fake-token immunity & webhook engine", () => {
  it("ignores fake ERC20 tokens, handles Chain Reorg rollback cleanly, and delivers signed webhooks", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const sid = "cs_live_reorg_railb_01";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, client_reference_id, amount_usd_micro,
           status, required_confirmations, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 'ord_99', 149000000, 'OPEN', 3,
                   'https://acme.example/ok', 'https://acme.example/cancel',
                   NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
        [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
      );

      // Lock Rail B micro-fingerprint ($149.0001 -> 149_000_100 raw USDC)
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
          feeBps: 40,
          requiredConfirmations: 3,
        });
        expectedRaw = locked.expectedRawAmount;
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      expect(expectedRaw).toBe(149_000_100n);

      // Build controllable mock chain state
      let headNumber = 1000n;
      const blocks = new Map<bigint, EvmBlockSummary>();
      for (let b = 975n; b <= 1000n; b++) {
        blocks.set(b, {
          number: b,
          hash: `0x${b.toString(16).padStart(64, "0")}` as Hex,
          parentHash: `0x${(b - 1n).toString(16).padStart(64, "0")}` as Hex,
        });
      }
      let routerLogs: RouterSessionPaidLog[] = [];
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

      // Tick 0: Initialize cursor at block 1000
      await indexer.tick();

      // Block 1001 (Fork A): Attacker sends FAKE_SCAM_USDC with exact 149_000_100n + real buyer sends OFFICIAL_BASE_USDC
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

      // Verify fake token was completely rejected and official token moved session to DETECTED (1/3)
      const paymentsAfter1001 = await db.query<{ token_address: string; orphaned: boolean }>(
        `SELECT token_address, orphaned FROM onchain_payments WHERE session_id = $1`,
        [sid],
      );
      expect(paymentsAfter1001.rows.length).toBe(1);
      expect(paymentsAfter1001.rows[0]?.token_address).toBe(OFFICIAL_BASE_USDC);

      const state1001 = await db.query<{ status: string; confirmations: number }>(
        `SELECT status::text, confirmations FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(state1001.rows[0]?.status).toBe("DETECTED");
      expect(state1001.rows[0]?.confirmations).toBe(1);

      // Block 1002: CHAIN REORG! Block 1001 (0xa1..a1) was orphaned; new canonical Block 1001' has hash 0xb1..b1,
      // so Block 1002's parentHash is 0xb1..b1 !== cursor's 0xa1..a1!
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

      // Session MUST roll back to OPEN with 0 confirmations, and fork-A payment marked orphaned = TRUE!
      const afterReorg = await db.query<{ status: string; confirmations: number }>(
        `SELECT status::text, confirmations FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(afterReorg.rows[0]?.status).toBe("OPEN");
      expect(afterReorg.rows[0]?.confirmations).toBe(0);

      const orphanedCheck = await db.query<{ orphaned: boolean }>(
        `SELECT orphaned FROM onchain_payments WHERE session_id = $1`,
        [sid],
      );
      expect(orphanedCheck.rows[0]?.orphaned).toBe(true);

      // Canonical chain now mines the tx in block 1002, and head advances to 1004 (3 confirmations: 1002, 1003, 1004)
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

      const finalSession = await db.query<{
        status: string;
        confirmations: number;
        credit_deducted: boolean;
      }>(
        `SELECT status::text, confirmations, credit_deducted FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(finalSession.rows[0]?.status).toBe("PAID");
      expect(finalSession.rows[0]?.confirmations).toBe(3);
      expect(finalSession.rows[0]?.credit_deducted).toBe(true);

      // Verify Credit Tank deducted 0.40% of $149.00 = $0.596 (596,000 microUsd) from initial $5.00
      const merch = await db.query<{ credit_balance_micro_usd: string }>(
        `SELECT credit_balance_micro_usd::text FROM merchants WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      expect(BigInt(merch.rows[0]!.credit_balance_micro_usd)).toBe(5_000_000n - 596_000n);

      // Deliver enqueued checkout.session.completed webhook and verify Stripe-compatible HMAC signature!
      let deliveredRawBody = "";
      let deliveredSignature = "";
      const webhookEngine = new WebhookDeliveryEngine(db, {
        fetchImpl: (async (_url, init) => {
          deliveredRawBody = String(init?.body ?? "");
          const headers = init?.headers as Record<string, string>;
          deliveredSignature = headers["zerohold-signature"] ?? "";
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch,
      });

      const count = await webhookEngine.processDueWebhooks();
      expect(count).toBe(1);
      expect(
        verifyZeroholdWebhook(deliveredRawBody, deliveredSignature, DEMO_WEBHOOK_SECRET, 300),
      ).toBe(true);
    } finally {
      await db.end();
    }
  });

  it("places direct CEX transfers from sanctioned or unverified payers into COMPLIANCE_HOLD instead of PAID", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const sid = "cs_live_sanctioned_railb_01";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, client_reference_id, amount_usd_micro,
           status, required_confirmations, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 'ord_hold_01', 149000000, 'OPEN', 3,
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
          feeBps: 40,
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

      await indexer.tick(); // init cursor at 2000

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

      const held = await db.query<{
        status: string;
        compliance_hold_reason: string | null;
        credit_deducted: boolean;
      }>(
        `SELECT status::text, compliance_hold_reason, credit_deducted FROM checkout_sessions WHERE id = $1`,
        [sid],
      );
      expect(held.rows[0]?.status).toBe("COMPLIANCE_HOLD");
      expect(held.rows[0]?.credit_deducted).toBe(false);
      expect(held.rows[0]?.compliance_hold_reason).toContain("flagged by sanctions screening");

      const webhooks = await db.query<{ event_type: string }>(
        `SELECT event_type FROM webhook_events WHERE session_id = $1`,
        [sid],
      );
      expect(webhooks.rows.map((w) => w.event_type)).toEqual(["checkout.session.compliance_hold"]);

      const screenings = await db.query<{ decision: string }>(
        `SELECT decision FROM compliance_screenings WHERE session_id = $1`,
        [sid],
      );
      expect(screenings.rows[0]?.decision).toBe("HOLD_SANCTIONED");
    } finally {
      await db.end();
    }
  });
});
