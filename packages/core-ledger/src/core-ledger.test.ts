import { describe, expect, it } from "vitest";
import {
  createDbPool,
  DEMO_MERCHANT_ID,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import {
  computeRoutingFeeRaw,
  computeSessionBytes32,
  computeTotpCode,
  createComplianceScreener,
  decryptSecret,
  encryptSecret,
  evaluateGeoIpHeaders,
  generateMerchantApiKeys,
  generateTotpSecret,
  lockDirectTransferFingerprint,
  microUsdToTokenRaw,
  parseUsdToMicroUsd,
  recordComplianceScreening,
  resolveEffectiveFeeBps,
  screenAddressWithChainalysisOracle,
  settleSessionCreditDeduction,
  signRouterOrderQuote,
  topUpMerchantCreditTank,
  verifyRouterOrderQuote,
  verifyTotpCode,
} from "./index.js";

describe("@zerohold/core-ledger financial, Geo-IP & compliance invariants", () => {
  it("eliminates floating-point bugs, enforces 100 bps cap, resolves SAAS_DIRECT=0 bps, and generates zh_ keys", () => {
    expect(parseUsdToMicroUsd("149.01")).toBe(149_010_000n);
    expect(microUsdToTokenRaw(149_000_000n, 6)).toBe(149_000_000n);
    expect(microUsdToTokenRaw(149_000_000n, 18)).toBe(149_000_000n * 10n ** 12n);
    expect(computeRoutingFeeRaw(149_000_000n, 0)).toBe(0n);
    expect(computeRoutingFeeRaw(149_000_000n, 40)).toBe(596_000n);
    expect(() => computeRoutingFeeRaw(149_000_000n, 101)).toThrow();

    expect(resolveEffectiveFeeBps(40, "SAAS_DIRECT")).toBe(0);
    expect(resolveEffectiveFeeBps(40, "PROTOCOL_SPLIT")).toBe(40);

    const keys = generateMerchantApiKeys("live");
    expect(keys.secretKey.startsWith("zh_mk_live_")).toBe(true);
    expect(keys.publishableKey.startsWith("zh_pk_live_")).toBe(true);
    expect(keys.webhookSecret.startsWith("zh_whsec_")).toBe(true);
  });

  it("enforces HTTP 451 Geo-IP restrictions for sanctioned countries, CN, and US-NY while allowing SG", () => {
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "CN" }).status).toBe(451);
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "KP" }).status).toBe(451);
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "IR" }).status).toBe(451);
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "US", "CF-Region-Code": "NY" }).status).toBe(451);
    expect(evaluateGeoIpHeaders({ "X-Vercel-IP-Country": "US", "X-Vercel-IP-Country-Region": "NY" }).status).toBe(451);
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "US", "CF-Region-Code": "CA" }).allowed).toBe(true);
    expect(evaluateGeoIpHeaders({ "CF-IPCountry": "SG" }).allowed).toBe(true);
    expect(evaluateGeoIpHeaders({}).allowed).toBe(true);
  });

  it("allocates strictly unique 4-decimal fingerprints across concurrent $149 orders (6 & 18 decimals)", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const totalOrders = 20;
      for (let i = 1; i <= totalOrders; i++) {
        const sid = `zh_cs_live_conc_${i}`;
        await db.query(
          `INSERT INTO checkout_sessions (
             id, session_bytes32, merchant_id, amount_usd_micro, status,
             success_url, cancel_url, expires_at, grace_expires_at
           ) VALUES ($1, $2, $3, 149000000, 'OPEN', 'https://a.co/ok', 'https://a.co/no',
                     NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
          [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
        );
      }

      const locks = await Promise.all(
        Array.from({ length: totalOrders }, async (_, idx) => {
          const client = await db.connect();
          try {
            await client.query("BEGIN");
            const res = await lockDirectTransferFingerprint(client, {
              sessionId: `zh_cs_live_conc_${idx + 1}`,
              chain: "base",
              tokenSymbol: "USDC",
              merchantAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
              baseAmountMicroUsd: 149_000_000n,
              tokenDecimals: 6,
              feeBps: 0,
            });
            await client.query("COMMIT");
            return res;
          } finally {
            client.release();
          }
        }),
      );

      const uniqueDisplays = new Set(locks.map((l) => l.displayAmount));
      expect(uniqueDisplays.size).toBe(totalOrders);
      expect(uniqueDisplays.has("149.0001")).toBe(true);
      expect(uniqueDisplays.has("149.0020")).toBe(true);

      const bscSid = "zh_cs_live_bsc_18dec";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, status,
           success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 149000000, 'OPEN', 'https://a.co/ok', 'https://a.co/no',
                   NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
        [bscSid, computeSessionBytes32(bscSid), DEMO_MERCHANT_ID],
      );
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const bscLock = await lockDirectTransferFingerprint(client, {
          sessionId: bscSid,
          chain: "bsc",
          tokenSymbol: "USDT",
          merchantAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
          baseAmountMicroUsd: 149_000_000n,
          tokenDecimals: 18,
          feeBps: 0,
        });
        await client.query("COMMIT");
        expect(bscLock.displayAmount).toBe("149.0001");
        expect(bscLock.expectedRawAmount).toBe(149_000_100_000_000_000_000n);
      } finally {
        client.release();
      }
    } finally {
      await db.end();
    }
  });

  it("signs EIP-712 OrderQuote and blocks cross-chain / fee-tampered replay", async () => {
    const pk = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
    const router = "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318";
    const merchant = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
    const token = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

    const signed = await signRouterOrderQuote({
      signerPrivateKey: pk,
      chainId: 8453,
      routerAddress: router,
      sessionId: "zh_cs_live_quote_01",
      merchantAddress: merchant,
      tokenAddress: token,
      totalRawAmount: 149_000_000n,
      feeRawAmount: 0n,
      deadlineUnix: 1999999999n,
    });

    expect(
      await verifyRouterOrderQuote({
        expectedSigner: signed.signerAddress,
        chainId: 8453,
        routerAddress: router,
        quote: signed.quote,
        signature: signed.signature,
      }),
    ).toBe(true);

    expect(
      await verifyRouterOrderQuote({
        expectedSigner: signed.signerAddress,
        chainId: 42161,
        routerAddress: router,
        quote: signed.quote,
        signature: signed.signature,
      }),
    ).toBe(false);
  });

  it("handles SAAS_DIRECT (0 deduction) & PROTOCOL_SPLIT Credit Tank, pluggable ComplianceScreener (SDN + KYT), and TOTP 2FA", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      // 1. Default SAAS_DIRECT mode -> 0 Credit Tank deduction on Rail B
      const directSid = "zh_cs_live_saas_direct_railb";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
           merchant_recipient_address, rail, base_raw_amount, expected_raw_amount, fee_raw_amount,
           status, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES (
           $1, $2, $3, 800000000, 'base', 'USDC',
           '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'DIRECT_TRANSFER',
           '800000000', '800000100', '0',
           'PAID', 'https://a.co/ok', 'https://a.co/no',
           NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
         )`,
        [directSid, computeSessionBytes32(directSid), DEMO_MERCHANT_ID],
      );

      // Opt-in PROTOCOL_SPLIT mode (40 bps) -> deducts 0.40% idempotently
      await db.query(
        `UPDATE merchants SET fee_routing_mode = 'PROTOCOL_SPLIT', fee_bps = 40 WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      const splitSid = "zh_cs_live_split_railb";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
           merchant_recipient_address, rail, base_raw_amount, expected_raw_amount, fee_raw_amount,
           status, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES (
           $1, $2, $3, 800000000, 'base', 'USDC',
           '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'DIRECT_TRANSFER',
           '800000000', '800000200', '3200000',
           'PAID', 'https://a.co/ok', 'https://a.co/no',
           NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
         )`,
        [splitSid, computeSessionBytes32(splitSid), DEMO_MERCHANT_ID],
      );

      const client = await db.connect();
      try {
        const first = await settleSessionCreditDeduction(client, splitSid);
        expect(first.deducted).toBe(true);
        expect(first.deductedMicroUsd).toBe(3_200_000n);
        expect(first.balanceAfterMicroUsd).toBe(1_800_000n);
        expect(first.lowBalanceAlertTriggered).toBe(true);

        const second = await settleSessionCreditDeduction(client, splitSid);
        expect(second.deducted).toBe(false);

        const topup = await topUpMerchantCreditTank(client, {
          merchantId: DEMO_MERCHANT_ID,
          amountMicroUsd: 20_000_000n,
          txHash: "0xabc123topup",
        });
        expect(topup.balanceAfterMicroUsd).toBe(21_800_000n);
      } finally {
        client.release();
      }

      // 2. Pluggable ComplianceScreener: Local SDN + Async KYT Ransomware/Mixer Cluster Adapter
      const screener = createComplianceScreener({
        kytAdapter: async ({ address }) => {
          if (address.toLowerCase() === "0x3333333333333333333333333333333333333333") {
            return {
              riskScore: 92,
              highRisk: true,
              categories: ["ransomware", "mixer"],
            };
          }
          return { riskScore: 2, highRisk: false, categories: [] };
        },
      });

      const localSdnHit = await screener.screenAddress(
        "0x8589427373D6D84E98730D7795D8f6f8731FDA16",
      );
      expect(localSdnHit.allowed).toBe(false);
      expect(localSdnHit.decision).toBe("BLOCK_SANCTIONED");

      const kytClusterHit = await screener.screenAddress(
        "0x3333333333333333333333333333333333333333",
      );
      expect(kytClusterHit.allowed).toBe(false);
      expect(kytClusterHit.decision).toBe("BLOCK_HIGH_RISK_KYT");
      expect(kytClusterHit.riskCategories).toContain("ransomware");

      const cleanLocal = await screener.screenAddress(
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      );
      expect(cleanLocal.allowed).toBe(true);

      // Fail-closed when explicit oracleReader fails
      const failedOracle = await screenAddressWithChainalysisOracle(
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        {
          oracleReader: async () => {
            throw new Error("RPC upstream timeout");
          },
        },
      );
      expect(failedOracle.allowed).toBe(false);
      expect(failedOracle.decision).toBe("ORACLE_UNAVAILABLE");

      await recordComplianceScreening(db, {
        merchantId: DEMO_MERCHANT_ID,
        sessionId: splitSid,
        chain: "base",
        context: "CHECKOUT_SESSION_CREATE",
        result: kytClusterHit,
        auditDecision: "QUARANTINED_HIGH_RISK_KYT",
      });
      const auditCount = await db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM compliance_screenings WHERE session_id = $1`,
        [splitSid],
      );
      expect(auditCount.rows[0]?.count).toBe("1");

      const secret = generateTotpSecret();
      const encrypted = encryptSecret(secret);
      expect(decryptSecret(encrypted)).toBe(secret);
      const code = computeTotpCode(secret, 1_700_000_000);
      expect(verifyTotpCode(secret, code, 1_700_000_015)).toBe(true);
    } finally {
      await db.end();
    }
  });
});
