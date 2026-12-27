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

      const tokens = await db.query<{
        chain: string;
        symbol: string;
        token_address: string;
        decimals: number;
        supports_eip2612: boolean;
      }>(
        `SELECT chain::text, symbol, token_address, decimals, supports_eip2612 FROM supported_tokens ORDER BY chain, symbol`,
      );
      expect(tokens.rows.length).toBeGreaterThanOrEqual(11);
      const bscUsdt = tokens.rows.find((t) => t.chain === "bsc" && t.symbol === "USDT");
      expect(bscUsdt?.decimals).toBe(18);
      const baseEurc = tokens.rows.find((t) => t.chain === "base" && t.symbol === "EURC");
      expect(baseEurc?.token_address).toBe("0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42");
      expect(baseEurc?.decimals).toBe(6);
      expect(baseEurc?.supports_eip2612).toBe(true);
      const solEurc = tokens.rows.find((t) => t.chain === "solana" && t.symbol === "EURC");
      expect(solEurc?.token_address).toBe("HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr");
      expect(solEurc?.decimals).toBe(6);
      expect(solEurc?.supports_eip2612).toBe(false);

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

      // v3 tables: idempotency_records, payment_links, x402_agent_sessions & PROCESSING webhook state
      await db.query(
        `INSERT INTO payment_links (
           id, merchant_id, title, presentment_currency, presentment_amount_minor,
           amount_usd_micro, fx_rate_micro_usd, success_url, cancel_url
         ) VALUES (
           'zh_pl_live_eur_test', $1, 'Enterprise Cloud EU', 'EUR', 14900,
           161665000, 1085000, 'https://example.com/ok', 'https://example.com/cancel'
         )`,
        [DEMO_MERCHANT_ID],
      );
      const plRow = await db.query<{ presentment_currency: string; presentment_amount_minor: string }>(
        `SELECT presentment_currency, presentment_amount_minor::text FROM payment_links WHERE id = 'zh_pl_live_eur_test'`,
      );
      expect(plRow.rows[0]?.presentment_currency).toBe("EUR");
      expect(plRow.rows[0]?.presentment_amount_minor).toBe("14900");

      await db.query(
        `INSERT INTO x402_agent_sessions (
           id, merchant_id, token_sha256, payer_address, chain, funding_tx_hash,
           initial_micro_usd, remaining_micro_usd, expires_at
         ) VALUES (
           'zh_x402_sess_01', $1, 'sha256_sess_01', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
           'base', '0xfunding_tx_01', 5000000, 5000000, NOW() + INTERVAL '24 hours'
         )`,
        [DEMO_MERCHANT_ID],
      );
      const sessRow = await db.query<{ remaining_micro_usd: string }>(
        `SELECT remaining_micro_usd::text FROM x402_agent_sessions WHERE id = 'zh_x402_sess_01'`,
      );
      expect(sessRow.rows[0]?.remaining_micro_usd).toBe("5000000");

      // v4 table: intent_settlements (ERC-7683 cross-chain non-custodial intent tracking)
      await db.query(
        `INSERT INTO intent_settlements (
           id, session_id, merchant_id, origin_chain, origin_token, origin_input_raw,
           destination_chain, destination_token, expected_output_raw, spoke_pool_address,
           erc7683_order_hash, target_router_calldata, solver_provider, status, fill_deadline
         ) VALUES (
           'zh_intent_009_test_0001', 'zh_cs_live_uint256_test', $1, 'optimism', 'USDC',
           '149059600', 'base', 'USDC', '149000000',
           '0x6f26Bf09B1C792e3228e5467807a900A503c0281',
           '0x' || repeat('ab', 32), '0x12345678', 'Across Protocol v3 (ERC-7683)',
           'QUOTED', NOW() + INTERVAL '30 minutes'
         )`,
        [DEMO_MERCHANT_ID],
      );
      const intentRow = await db.query<{
        status: string;
        origin_input_raw: string;
        expected_output_raw: string;
        destination_chain: string;
      }>(
        `SELECT status, origin_input_raw::text, expected_output_raw::text, destination_chain::text
         FROM intent_settlements WHERE id = 'zh_intent_009_test_0001'`,
      );
      expect(intentRow.rows[0]?.status).toBe("QUOTED");
      expect(intentRow.rows[0]?.origin_input_raw).toBe("149059600");
      expect(intentRow.rows[0]?.expected_output_raw).toBe("149000000");
      expect(intentRow.rows[0]?.destination_chain).toBe("base");

      // v5 AML Radar migration 010: merchant AML defaults, compliance_denylist partial unique index, and aml_risk_events
      const amlPolicyRow = await db.query<{
        aml_max_single_tx_micro_usd: string;
        aml_max_payer_24h_micro_usd: string;
        aml_max_structuring_tx_1h: number;
        aml_block_self_dealing: boolean;
        aml_alert_webhooks_enabled: boolean;
      }>(
        `SELECT aml_max_single_tx_micro_usd::text,
                aml_max_payer_24h_micro_usd::text,
                aml_max_structuring_tx_1h,
                aml_block_self_dealing,
                aml_alert_webhooks_enabled
         FROM merchants WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      expect(amlPolicyRow.rows[0]?.aml_max_single_tx_micro_usd).toBe("50000000000");
      expect(amlPolicyRow.rows[0]?.aml_max_payer_24h_micro_usd).toBe("100000000000");
      expect(amlPolicyRow.rows[0]?.aml_max_structuring_tx_1h).toBe(8);
      expect(amlPolicyRow.rows[0]?.aml_block_self_dealing).toBe(true);
      expect(amlPolicyRow.rows[0]?.aml_alert_webhooks_enabled).toBe(false);

      await db.query(
        `INSERT INTO compliance_denylist (
           id, merchant_id, chain, address_norm, address_display, reason, category, source, active
         ) VALUES (
           'zh_dny_test_01', $1, 'ANY', '0x1111111111111111111111111111111111111111',
           '0x1111111111111111111111111111111111111111', 'Stolen funds report', 'STOLEN_FUNDS', 'CONSOLE_ADMIN', TRUE
         )`,
        [DEMO_MERCHANT_ID],
      );

      let dupDenyCode: string | undefined;
      try {
        await db.query(
          `INSERT INTO compliance_denylist (
             id, merchant_id, chain, address_norm, address_display, reason
           ) VALUES (
             'zh_dny_test_02', $1, 'ANY', '0x1111111111111111111111111111111111111111',
             '0x1111111111111111111111111111111111111111', 'Duplicate active'
           )`,
          [DEMO_MERCHANT_ID],
        );
      } catch (err: unknown) {
        dupDenyCode = (err as { code?: string }).code;
      }
      expect(dupDenyCode).toBe("23505");

      // Deactivating allows re-adding a fresh active entry for the same scope + chain + address_norm
      await db.query(`UPDATE compliance_denylist SET active = FALSE WHERE id = 'zh_dny_test_01'`);
      await db.query(
        `INSERT INTO compliance_denylist (
           id, merchant_id, chain, address_norm, address_display, reason
         ) VALUES (
           'zh_dny_test_03', $1, 'ANY', '0x1111111111111111111111111111111111111111',
           '0x1111111111111111111111111111111111111111', 'Re-added active'
         )`,
        [DEMO_MERCHANT_ID],
      );

      await db.query(
        `INSERT INTO aml_risk_events (
           id, merchant_id, session_id, chain, payer_address,
           rule_triggered, severity, action_taken, amount_usd_micro, detail
         ) VALUES (
           'zh_aml_test_01', $1, 'zh_cs_live_uint256_test', 'base',
           '0x1111111111111111111111111111111111111111',
           'DYNAMIC_DENYLIST', 'CRITICAL', 'COMPLIANCE_QUARANTINED', 149000000,
           'Matched merchant dynamic denylist'
         )`,
        [DEMO_MERCHANT_ID],
      );
      const amlEvtRow = await db.query<{ rule_triggered: string; severity: string; resolved: boolean }>(
        `SELECT rule_triggered, severity, resolved FROM aml_risk_events WHERE id = 'zh_aml_test_01'`,
      );
      expect(amlEvtRow.rows[0]?.rule_triggered).toBe("DYNAMIC_DENYLIST");
      expect(amlEvtRow.rows[0]?.severity).toBe("CRITICAL");
      expect(amlEvtRow.rows[0]?.resolved).toBe(false);

      // v6 Commercial Production migration 011: merchant white-label & plan columns, platform_plan_upgrades, and merchant_recovery_challenges
      const v6MerchantCols = await db.query<{
        plan_expires_at: string | null;
        whitelabel_enabled: boolean;
        brand_accent_color: string | null;
        brand_logo_url: string | null;
      }>(
        `SELECT plan_expires_at::text, whitelabel_enabled, brand_accent_color, brand_logo_url
         FROM merchants WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      expect(v6MerchantCols.rows[0]?.plan_expires_at).toBeNull();
      expect(v6MerchantCols.rows[0]?.whitelabel_enabled).toBe(false);
      expect(v6MerchantCols.rows[0]?.brand_accent_color).toBeNull();
      expect(v6MerchantCols.rows[0]?.brand_logo_url).toBeNull();

      await db.query(
        `INSERT INTO platform_plan_upgrades (
           id, merchant_id, target_plan, billing_session_id, amount_usd_micro, status, tx_hash, activated_at
         ) VALUES (
           'zh_upg_test_01', $1, 'GROWTH', 'zh_cs_live_uint256_test', 99000000, 'ACTIVATED', '0x' || repeat('cd', 32), NOW()
         )`,
        [DEMO_MERCHANT_ID],
      );
      const upgradeRow = await db.query<{
        target_plan: string;
        amount_usd_micro: string;
        status: string;
      }>(
        `SELECT target_plan, amount_usd_micro::text, status FROM platform_plan_upgrades WHERE id = 'zh_upg_test_01'`,
      );
      expect(upgradeRow.rows[0]?.target_plan).toBe("GROWTH");
      expect(upgradeRow.rows[0]?.amount_usd_micro).toBe("99000000");
      expect(upgradeRow.rows[0]?.status).toBe("ACTIVATED");

      // Invalid target_plan check constraint MUST reject unknown plan tiers
      let invalidPlanCode: string | undefined;
      try {
        await db.query(
          `INSERT INTO platform_plan_upgrades (
             id, merchant_id, target_plan, amount_usd_micro
           ) VALUES ('zh_upg_bad_plan', $1, 'INVALID_TIER', 99000000)`,
          [DEMO_MERCHANT_ID],
        );
      } catch (err: unknown) {
        invalidPlanCode = (err as { code?: string }).code;
      }
      expect(invalidPlanCode).toBe("23514");

      await db.query(
        `INSERT INTO merchant_recovery_challenges (
           id, merchant_id, code_sha256, expires_at
         ) VALUES (
           'zh_rec_test_01', $1, repeat('ef', 32), NOW() + INTERVAL '10 minutes'
         )`,
        [DEMO_MERCHANT_ID],
      );
      const recRow = await db.query<{ attempts: number; consumed_at: string | null }>(
        `SELECT attempts, consumed_at::text FROM merchant_recovery_challenges WHERE id = 'zh_rec_test_01'`,
      );
      expect(recRow.rows[0]?.attempts).toBe(0);
      expect(recRow.rows[0]?.consumed_at).toBeNull();
    } finally {
      await db.end();
    }
  });
});
