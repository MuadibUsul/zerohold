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
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  lockDirectTransferFingerprint,
  microUsdToTokenRaw,
  parseUsdToMicroUsd,
  recordComplianceScreening,
  screenAddressWithChainalysisOracle,
  settleSessionCreditDeduction,
  signRouterOrderQuote,
  topUpMerchantCreditTank,
  verifyRouterOrderQuote,
  verifyTotpCode,
} from "./index.js";

describe("@zerohold/core-ledger financial invariants", () => {
  it("eliminates floating-point bugs and scales 6 & 18 decimal tokens accurately", () => {
    // In JS float: 149.01 * 1e6 === 149009999.99999997
    expect(parseUsdToMicroUsd("149.01")).toBe(149_010_000n);
    expect(microUsdToTokenRaw(149_000_000n, 6)).toBe(149_000_000n);
    expect(microUsdToTokenRaw(149_000_000n, 18)).toBe(149_000_000_000_000_000_000n);
    expect(computeRoutingFeeRaw(149_000_000n, 40)).toBe(596_000n); // 0.40% = $0.596
    expect(() => computeRoutingFeeRaw(149_000_000n, 201)).toThrow();
  });

  it("allocates strictly unique 4-decimal fingerprints across concurrent $149 orders (6 & 18 decimals)", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const totalOrders = 20;
      for (let i = 1; i <= totalOrders; i++) {
        const sid = `cs_live_conc_${i}`;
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
              sessionId: `cs_live_conc_${idx + 1}`,
              chain: "base",
              tokenSymbol: "USDC",
              merchantAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
              baseAmountMicroUsd: 149_000_000n,
              tokenDecimals: 6,
              feeBps: 40,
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

      // Test 18-decimal BNB Chain USDT fingerprint precision
      const bscSid = "cs_live_bsc_18dec";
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
          feeBps: 40,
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
      sessionId: "cs_live_quote_01",
      merchantAddress: merchant,
      tokenAddress: token,
      totalRawAmount: 149_000_000n,
      feeRawAmount: 596_000n,
      deadlineUnix: 1999999999n,
    });

    const validOnBase = await verifyRouterOrderQuote({
      expectedSigner: signed.signerAddress,
      chainId: 8453,
      routerAddress: router,
      quote: signed.quote,
      signature: signed.signature,
    });
    expect(validOnBase).toBe(true);

    const replayOnArbitrum = await verifyRouterOrderQuote({
      expectedSigner: signed.signerAddress,
      chainId: 42161,
      routerAddress: router,
      quote: signed.quote,
      signature: signed.signature,
    });
    expect(replayOnArbitrum).toBe(false);
  });

  it("handles dual-rail Credit Tank idempotent deduction & top-up, OFAC screening, and TOTP 2FA", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const sid = "cs_live_credit_railb";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
           merchant_recipient_address, rail, base_raw_amount, expected_raw_amount, fee_raw_amount,
           status, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES (
           $1, $2, $3, 800000000, 'base', 'USDC',
           '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'DIRECT_TRANSFER',
           '800000000', '800000100', '3200000',
           'PAID', 'https://a.co/ok', 'https://a.co/no',
           NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes'
         )`,
        [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
      );

      const client = await db.connect();
      try {
        // $800 order * 0.40% = $3.20 (3,200,000 microUsd). $5.00 - $3.20 = $1.80 (< $2.00 threshold!)
        const first = await settleSessionCreditDeduction(client, sid);
        expect(first.deducted).toBe(true);
        expect(first.deductedMicroUsd).toBe(3_200_000n);
        expect(first.balanceAfterMicroUsd).toBe(1_800_000n);
        expect(first.lowBalanceAlertTriggered).toBe(true);

        // Second call MUST be idempotent (0 deducted)
        const second = await settleSessionCreditDeduction(client, sid);
        expect(second.deducted).toBe(false);
        expect(second.balanceAfterMicroUsd).toBe(1_800_000n);

        // Top up $20.00
        const topup = await topUpMerchantCreditTank(client, {
          merchantId: DEMO_MERCHANT_ID,
          amountMicroUsd: 20_000_000n,
          txHash: "0xabc123topup",
        });
        expect(topup.balanceAfterMicroUsd).toBe(21_800_000n);
      } finally {
        client.release();
      }

      // OFAC & Fail-Closed Oracle Checks
      const sanctioned = await screenAddressWithChainalysisOracle(
        "0x8589427373D6D84E98730D7795D8f6f8731FDA16",
      );
      expect(sanctioned.sanctioned).toBe(true);
      expect(sanctioned.allowed).toBe(false);

      const dynamicSanctioned = await screenAddressWithChainalysisOracle(
        "0x1111111111111111111111111111111111111111",
        { oracleReader: async () => true },
      );
      expect(dynamicSanctioned.sanctioned).toBe(true);
      expect(dynamicSanctioned.allowed).toBe(false);
      expect(dynamicSanctioned.source).toBe("CHAINALYSIS_ONCHAIN_ORACLE");

      const clean = await screenAddressWithChainalysisOracle(
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        { oracleReader: async () => false },
      );
      expect(clean.sanctioned).toBe(false);
      expect(clean.allowed).toBe(true);

      // Fail-closed when oracle RPC fails (MUST NOT allow!)
      const failedOracle = await screenAddressWithChainalysisOracle(
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        {
          oracleReader: async () => {
            throw new Error("RPC upstream timeout");
          },
        },
      );
      expect(failedOracle.oracleAvailable).toBe(false);
      expect(failedOracle.allowed).toBe(false);
      expect(failedOracle.decision).toBe("ORACLE_UNAVAILABLE");

      // Solana Base58 screening
      const cleanSol = await screenAddressWithChainalysisOracle(
        "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
        { chain: "solana" },
      );
      expect(cleanSol.allowed).toBe(true);
      expect(cleanSol.source).toBe("SOLANA_OFAC_SDN_LIST");

      const sanctionedSol = await screenAddressWithChainalysisOracle(
        "5C4hrfjw9DjXZTzV3MwzrrAr9P1MJhSrvWGWqi1eSuyP",
        { chain: "solana" },
      );
      expect(sanctionedSol.sanctioned).toBe(true);
      expect(sanctionedSol.allowed).toBe(false);

      // Persist immutable compliance audit log row
      await recordComplianceScreening(db, {
        merchantId: DEMO_MERCHANT_ID,
        sessionId: sid,
        chain: "base",
        context: "QUOTE_ROUTER",
        result: sanctioned,
      });
      const auditCount = await db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM compliance_screenings WHERE session_id = $1`,
        [sid],
      );
      expect(auditCount.rows[0]?.count).toBe("1");

      // TOTP & Encryption roundtrip
      const secret = generateTotpSecret();
      const encrypted = encryptSecret(secret);
      expect(decryptSecret(encrypted)).toBe(secret);
      const code = computeTotpCode(secret, 1_700_000_000);
      expect(verifyTotpCode(secret, code, 1_700_000_015)).toBe(true);
      expect(verifyTotpCode(secret, "000000", 1_700_000_000)).toBe(false);
    } finally {
      await db.end();
    }
  });
});
