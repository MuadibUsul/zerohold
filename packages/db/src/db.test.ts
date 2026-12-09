import { describe, expect, it } from "vitest";
import {
  createDbPool,
  DEMO_MERCHANT_ID,
  DEMO_MERCHANT_SECRET_KEY,
  DEMO_WEBHOOK_SECRET,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "./index.js";

describe("@zerohold/db PostgreSQL schema & partial unique index invariants", () => {
  it("supports NUMERIC(78, 0) full uint256 range, zh_ prefixes, ToS columns, and COMPLIANCE_QUARANTINED fingerprint lock", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      expect(DEMO_MERCHANT_SECRET_KEY.startsWith("zh_mk_")).toBe(true);
      expect(DEMO_WEBHOOK_SECRET.startsWith("zh_whsec_")).toBe(true);

      const mRow = await db.query<{
        fee_bps: number;
        fee_routing_mode: string;
        tos_version: string | null;
      }>(
        `SELECT fee_bps, fee_routing_mode, tos_version FROM merchants WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      expect(mRow.rows[0]?.fee_bps).toBe(0);
      expect(mRow.rows[0]?.fee_routing_mode).toBe("SAAS_DIRECT");
      expect(mRow.rows[0]?.tos_version).toBe("2026-04-v2");

      const tokens = await db.query<{ chain: string; symbol: string; decimals: number }>(
        `SELECT chain::text, symbol, decimals FROM supported_tokens ORDER BY chain, symbol`,
      );
      expect(tokens.rows.length).toBeGreaterThanOrEqual(8);
      const bscUsdt = tokens.rows.find((t) => t.chain === "bsc" && t.symbol === "USDT");
      expect(bscUsdt?.decimals).toBe(18);

      const maxUint256 = (2n ** 256n - 1n).toString();
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
           merchant_recipient_address, rail, base_raw_amount, expected_raw_amount, fee_raw_amount,
           status, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES (
           'zh_cs_live_uint256_test', '0x1111', $1, 149000000, 'base', 'USDC',
           '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'DIRECT_TRANSFER',
           $2::numeric, '149000100', '0',
           'COMPLIANCE_QUARANTINED', 'https://example.com/ok', 'https://example.com/cancel',
           NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
         )`,
        [DEMO_MERCHANT_ID, maxUint256],
      );

      const stored = await db.query<{ base_raw_amount: string; status: string }>(
        `SELECT base_raw_amount::text, status::text FROM checkout_sessions WHERE id = 'zh_cs_live_uint256_test'`,
      );
      expect(stored.rows[0]?.base_raw_amount).toBe(maxUint256);
      expect(stored.rows[0]?.status).toBe("COMPLIANCE_QUARANTINED");

      // Duplicate DIRECT_TRANSFER against a COMPLIANCE_QUARANTINED slot MUST fail with 23505
      let caughtCode: string | undefined;
      try {
        await db.query(
          `INSERT INTO checkout_sessions (
             id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
             merchant_recipient_address, rail, base_raw_amount, expected_raw_amount, fee_raw_amount,
             status, success_url, cancel_url, expires_at, grace_expires_at
           ) VALUES (
             'zh_cs_live_dup_test', '0x2222', $1, 149000000, 'base', 'USDC',
             '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266', 'DIRECT_TRANSFER',
             '149000000', '149000100', '0',
             'OPEN', 'https://example.com/ok', 'https://example.com/cancel',
             NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
           )`,
          [DEMO_MERCHANT_ID],
        );
      } catch (err: unknown) {
        caughtCode = (err as { code?: string }).code;
      }
      expect(caughtCode).toBe("23505");
    } finally {
      await db.end();
    }
  });
});
