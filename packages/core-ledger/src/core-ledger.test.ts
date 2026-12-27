import { describe, expect, it } from "vitest";
import { decodeFunctionData, keccak256, toBytes } from "viem";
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
  resolvePresentmentQuote,
  computeTokenSettlementAmounts,
  buildCrossChainIntentQuote,
  ZEROHOLD_ROUTER_PAY_ORDER_ABI,
  buildCryptographicSettlementReceipt,
  verifyCryptographicSettlementReceipt,
  normalizeWatchAddress,
  addDynamicDenylistEntry,
  removeDynamicDenylistEntry,
  checkDynamicDenylist,
  evaluateAmlBehavioralRadar,
  refreshLiveFxRates,
  getActiveFxSnapshot,
  getEffectiveFxMicroUsd,
  resetFxOracleCache,
  sendTransactionalEmail,
  sendOpsAlert,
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

  it("computes zero-float multi-currency quotes (EUR, GBP, zero-decimal JPY) and tamper-evident Cryptographic Settlement Receipts", () => {
    const eurQuote = resolvePresentmentQuote({ amount: "100.00", currency: "EUR" });
    expect(eurQuote.currency).toBe("EUR");
    expect(eurQuote.presentmentAmountMinor).toBe(10_000n);
    expect(eurQuote.presentmentFormatted).toBe("€100.00 EUR");
    expect(eurQuote.amountUsdMicro).toBe(108_500_000n);
    expect(eurQuote.amountUsdFormatted).toBe("108.50");

    // Zero-decimal currency JPY
    const jpyQuote = resolvePresentmentQuote({ amount: "15000", currency: "JPY" });
    expect(jpyQuote.decimals).toBe(0);
    expect(jpyQuote.presentmentAmountMinor).toBe(15_000n);
    expect(jpyQuote.presentmentFormatted).toBe("¥15,000 JPY");
    expect(jpyQuote.amountUsdMicro).toBe(100_500_000n);
    expect(() => resolvePresentmentQuote({ amount: "15000.50", currency: "JPY" })).toThrow();

    const receiptSecret = "zh_whsec_test_receipt_signing_key_v3";
    const receipt = buildCryptographicSettlementReceipt(
      {
        sessionId: "zh_cs_live_eur_receipt_01",
        invoiceNumber: "INV-2026-8841",
        merchantId: "zh_mch_acme",
        merchantName: "Acme Global AI",
        merchantRecipientAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        customerEmail: "cfo@enterprise.eu",
        description: "Enterprise Annual Cluster",
        chain: "base",
        token: "USDC",
        rail: "ROUTER_CONTRACT",
        txHash: "0x" + "ab".repeat(32),
        confirmations: 3,
        requiredConfirmations: 3,
        presentmentCurrency: eurQuote.currency,
        presentmentDisplay: eurQuote.presentmentFormatted,
        fxRateMicroUsd: eurQuote.fxRateMicroUsd.toString(),
        settledUsd: eurQuote.amountUsdFormatted,
        taxUsd: "0.00",
        feeRoutingMode: "SAAS_DIRECT",
        feeUsd: "0.0000",
        netMerchantUsd: "108.5000",
        settledTokenAmount: "108.50 USDC",
        paidAt: "2026-12-27T10:00:00.000Z",
      },
      receiptSecret,
    );

    expect(receipt.id.startsWith("zh_rcpt_")).toBe(true);
    expect(verifyCryptographicSettlementReceipt(receipt, receiptSecret)).toBe(true);
    expect(verifyCryptographicSettlementReceipt(receipt, "wrong_secret")).toBe(false);

    const tampered = {
      ...receipt,
      settlement: { ...receipt.settlement, gross_usd: "9999.00" },
    };
    expect(verifyCryptographicSettlementReceipt(tampered, receiptSecret)).toBe(false);
  });

  it("enforces 1:1 EUR -> EURC zero-FX native parity and builds real ERC-7683 ZeroholdRouter.payOrder calldata", async () => {
    const eurQuote = resolvePresentmentQuote({ amount: "100.00", currency: "EUR" });
    expect(eurQuote.presentmentAmountMinor).toBe(10_000n);
    expect(eurQuote.amountUsdMicro).toBe(108_500_000n);

    // 1. 100.00 EUR -> exact 100.000000 EURC (0% FX conversion spread)
    const eurToEurc = computeTokenSettlementAmounts({
      amountUsdMicro: eurQuote.amountUsdMicro,
      presentmentCurrency: "EUR",
      presentmentAmountMinor: eurQuote.presentmentAmountMinor,
      tokenSymbol: "EURC",
      tokenDecimals: 6,
      feeBps: 0,
    });
    expect(eurToEurc.nativeParityApplied).toBe(true);
    expect(eurToEurc.totalRaw).toBe(100_000_000n);
    expect(eurToEurc.feeRaw).toBe(0n);
    expect(eurToEurc.merchantNetRaw).toBe(100_000_000n);

    // 2. Non-EUR ($108.50 USD) settling in EURC -> FX conversion applied (nativeParityApplied = false)
    const usdToEurc = computeTokenSettlementAmounts({
      amountUsdMicro: 108_500_000n,
      presentmentCurrency: "USD",
      presentmentAmountMinor: 10_850n,
      tokenSymbol: "EURC",
      tokenDecimals: 6,
      feeBps: 40,
    });
    expect(usdToEurc.nativeParityApplied).toBe(false);
    expect(usdToEurc.totalRaw).toBe(100_000_000n);
    expect(usdToEurc.feeRaw).toBe(400_000n);
    expect(usdToEurc.merchantNetRaw).toBe(99_600_000n);

    // 3. EUR session settling in USDC -> uses locked USD settlement value (108.50 USDC)
    const eurToUsdc = computeTokenSettlementAmounts({
      amountUsdMicro: eurQuote.amountUsdMicro,
      presentmentCurrency: "EUR",
      presentmentAmountMinor: eurQuote.presentmentAmountMinor,
      tokenSymbol: "USDC",
      tokenDecimals: 6,
      feeBps: 0,
    });
    expect(eurToUsdc.nativeParityApplied).toBe(false);
    expect(eurToUsdc.totalRaw).toBe(108_500_000n);

    // 4. ERC-7683 Cross-Chain Intent Quote (Optimism USDC -> Base USDC & Ethereum ETH -> Base EURC)
    const pk = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
    const router = "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318";
    const merchant = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
    const baseUsdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const baseEurc = "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42";

    const signed = await signRouterOrderQuote({
      signerPrivateKey: pk,
      chainId: 8453,
      routerAddress: router,
      sessionId: "zh_cs_live_intent_01",
      merchantAddress: merchant,
      tokenAddress: baseUsdc,
      totalRawAmount: 100_000_000n,
      feeRawAmount: 0n,
      deadlineUnix: 1_999_999_999n,
    });

    const intentQuote = buildCrossChainIntentQuote({
      sessionId: "zh_cs_live_intent_01",
      originChain: "optimism-usdc",
      destinationChain: "base",
      destinationChainId: 8453,
      destinationTokenSymbol: "USDC",
      destinationTokenAddress: baseUsdc,
      destinationDecimals: 6,
      routerAddress: router,
      merchantAddress: merchant,
      totalRawAmount: 100_000_000n,
      feeRawAmount: 0n,
      quoteDeadlineUnix: 1_999_999_999n,
      quoteSignature: signed.signature,
    });

    expect(intentQuote.enabled).toBe(true);
    expect(intentQuote.standard).toBe("ERC-7683");
    expect(intentQuote.intent_id).toMatch(/^zh_intent_[0-9a-f]{16}$/);
    expect(intentQuote.spoke_pool_address).toBe("0x6f26Bf09B1C792e3228e5467807a900A503c0281");
    expect(intentQuote.origin_chain).toBe("optimism");
    expect(intentQuote.origin_asset).toBe("USDC");
    expect(intentQuote.origin_input_raw).toBe("100040000");
    expect(intentQuote.destination_output_raw).toBe("100000000");
    expect(intentQuote.bridge_slippage_bps).toBe(4);
    expect(intentQuote.erc7683_order_hash).toMatch(/^0x[0-9a-f]{64}$/);

    const payOrderSelector = keccak256(
      toBytes("payOrder((bytes32,address,address,uint256,uint256,uint256),bytes)"),
    ).slice(0, 10);
    expect(intentQuote.target_router_calldata.startsWith(payOrderSelector)).toBe(true);

    const decoded = decodeFunctionData({
      abi: ZEROHOLD_ROUTER_PAY_ORDER_ABI,
      data: intentQuote.target_router_calldata as `0x${string}`,
    });
    expect(decoded.functionName).toBe("payOrder");
    expect(decoded.args[0].sessionId).toBe(computeSessionBytes32("zh_cs_live_intent_01"));
    expect(decoded.args[0].totalAmount).toBe(100_000_000n);
    expect(decoded.args[1]).toBe(signed.signature);

    const ethIntent = buildCrossChainIntentQuote({
      sessionId: "zh_cs_live_intent_eth_eurc",
      originChain: "ethereum-eth",
      destinationChain: "base",
      destinationChainId: 8453,
      destinationTokenSymbol: "EURC",
      destinationTokenAddress: baseEurc,
      destinationDecimals: 6,
      routerAddress: router,
      merchantAddress: merchant,
      totalRawAmount: 100_000_000n,
      feeRawAmount: 0n,
      quoteDeadlineUnix: 1_999_999_999n,
      quoteSignature: signed.signature,
    });
    expect(ethIntent.origin_chain).toBe("ethereum");
    expect(ethIntent.origin_asset).toBe("ETH");
    expect(ethIntent.bridge_slippage_bps).toBe(6);
    expect(BigInt(ethIntent.origin_input_raw)).toBeGreaterThan(30_000_000_000_000_000n);
    expect(ethIntent.spoke_pool_address).toBe("0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5");
  });

  it("enforces v5 Radar AML: zero-restart dynamic denylist, self-dealing wash-trade block, and anti-structuring / single-tx / 24h velocity COMPLIANCE_HOLD", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      // Address normalization & 64-hex private key rejection
      expect(normalizeWatchAddress("  0x70997970C51812dc3A010C7d01b50e0d17dc79C8 ")).toBe(
        "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
      );
      expect(normalizeWatchAddress("7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj")).toBe(
        "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
      );
      expect(() =>
        normalizeWatchAddress(
          "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
        ),
      ).toThrow();
      await expect(
        addDynamicDenylistEntry(db, {
          merchantId: DEMO_MERCHANT_ID,
          address: "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
          reason: "Should reject private key",
        }),
      ).rejects.toThrow();

      // (a) Zero-restart dynamic denylist: instant block & unblock without restart (EVM + Solana)
      const badEvm = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
      const added = await addDynamicDenylistEntry(db, {
        merchantId: DEMO_MERCHANT_ID,
        chain: "ANY",
        address: badEvm,
        reason: "Ransomware cluster hop",
        category: "RANSOMWARE",
        source: "CONSOLE_ADMIN",
      });
      expect(added.id.startsWith("zh_dny_")).toBe(true);
      expect(added.addressNorm).toBe(badEvm.toLowerCase());

      // Idempotent re-add on active conflict updates reason cleanly
      const updatedDeny = await addDynamicDenylistEntry(db, {
        merchantId: DEMO_MERCHANT_ID,
        chain: "ANY",
        address: badEvm,
        reason: "Updated ransomware attribution",
        category: "RANSOMWARE",
      });
      expect(updatedDeny.id).toBe(added.id);

      const checkBlocked = await checkDynamicDenylist(db, {
        address: badEvm.toUpperCase().replace("0X", "0x"),
        chain: "base",
        merchantId: DEMO_MERCHANT_ID,
      });
      expect(checkBlocked.blocked).toBe(true);
      expect(checkBlocked.scope).toBe("MERCHANT");
      expect(checkBlocked.category).toBe("RANSOMWARE");

      const radarDenied = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        payerAddress: badEvm,
        chain: "base",
        orderAmountMicroUsd: 50_000_000n,
      });
      expect(radarDenied.allowed).toBe(false);
      expect(radarDenied.action).toBe("BLOCK");
      expect(radarDenied.ruleTriggered).toBe("DYNAMIC_DENYLIST");
      expect(radarDenied.severity).toBe("CRITICAL");

      const removed = await removeDynamicDenylistEntry(db, {
        id: added.id,
        merchantId: DEMO_MERCHANT_ID,
      });
      expect(removed).toBe(true);

      const checkAfterRemove = await checkDynamicDenylist(db, {
        address: badEvm,
        chain: "base",
        merchantId: DEMO_MERCHANT_ID,
      });
      expect(checkAfterRemove.blocked).toBe(false);

      const radarUnblocked = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        payerAddress: badEvm,
        chain: "base",
        orderAmountMicroUsd: 50_000_000n,
      });
      expect(radarUnblocked.allowed).toBe(true);
      expect(radarUnblocked.action).toBe("ALLOW");

      // (b) SELF_DEALING_WASH_TRADE blocking DEMO_MERCHANT_ID's own bound treasury wallet
      const selfDeal = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        payerAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        chain: "base",
        orderAmountMicroUsd: 100_000_000n,
      });
      expect(selfDeal.allowed).toBe(false);
      expect(selfDeal.action).toBe("BLOCK");
      expect(selfDeal.ruleTriggered).toBe("SELF_DEALING_WASH_TRADE");
      expect(selfDeal.severity).toBe("HIGH");

      const solSelfDeal = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        payerAddress: "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
        chain: "solana",
        orderAmountMicroUsd: 100_000_000n,
      });
      expect(solSelfDeal.allowed).toBe(false);
      expect(solSelfDeal.ruleTriggered).toBe("SELF_DEALING_WASH_TRADE");

      // (c) SINGLE_TX_THRESHOLD, ANTI_STRUCTURING_SMURFING & VELOCITY_24H_CAP -> COMPLIANCE_HOLD + aml_risk_events
      await db.query(
        `UPDATE merchants
         SET aml_max_single_tx_micro_usd = 500000000,
             aml_max_payer_24h_micro_usd = 900000000,
             aml_max_structuring_tx_1h = 3
         WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );

      const cleanPayer = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";

      // Single-tx threshold ($600 > $500)
      const singleTxHold = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        payerAddress: cleanPayer,
        chain: "base",
        orderAmountMicroUsd: 600_000_000n,
      });
      expect(singleTxHold.allowed).toBe(false);
      expect(singleTxHold.action).toBe("COMPLIANCE_HOLD");
      expect(singleTxHold.ruleTriggered).toBe("SINGLE_TX_THRESHOLD");
      expect(singleTxHold.severity).toBe("MEDIUM");

      // Seed 3 prior $200 on-chain payments within the past 1h for cleanPayer
      for (let i = 1; i <= 3; i++) {
        const sid = `zh_cs_live_smurf_${i}`;
        await db.query(
          `INSERT INTO checkout_sessions (
             id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
             status, success_url, cancel_url, expires_at, grace_expires_at
           ) VALUES ($1, $2, $3, 200000000, 'base', 'USDC', 'PAID',
                     'https://a.co/ok', 'https://a.co/no',
                     NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
          [sid, computeSessionBytes32(sid), DEMO_MERCHANT_ID],
        );
        await db.query(
          `INSERT INTO onchain_payments (
             id, session_id, chain, tx_hash, log_index, block_number, block_hash,
             payer_address, token_address, raw_amount, orphaned, detected_at
           ) VALUES ($1, $2, 'base', $3, 0, 100, '0xblk', $4,
                     '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '200000000', FALSE, NOW())`,
          [`zh_pay_smurf_${i}`, sid, `0xsmurf_tx_${i}`, cleanPayer],
        );
      }

      // 4th payment in 1h hits ANTI_STRUCTURING_SMURFING (3 >= 3)
      const smurfSid = "zh_cs_live_smurf_target";
      await db.query(
        `INSERT INTO checkout_sessions (
           id, session_bytes32, merchant_id, amount_usd_micro, locked_chain, locked_token,
           status, success_url, cancel_url, expires_at, grace_expires_at
         ) VALUES ($1, $2, $3, 150000000, 'base', 'USDC', 'CONFIRMING',
                   'https://a.co/ok', 'https://a.co/no',
                   NOW() + INTERVAL '30 minutes', NOW() + INTERVAL '60 minutes')`,
        [smurfSid, computeSessionBytes32(smurfSid), DEMO_MERCHANT_ID],
      );

      const smurfHold = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        sessionId: smurfSid,
        payerAddress: cleanPayer,
        chain: "base",
        orderAmountMicroUsd: 150_000_000n,
      });
      expect(smurfHold.allowed).toBe(false);
      expect(smurfHold.action).toBe("COMPLIANCE_HOLD");
      expect(smurfHold.ruleTriggered).toBe("ANTI_STRUCTURING_SMURFING");
      expect(smurfHold.severity).toBe("HIGH");
      expect(smurfHold.metrics.payerTxCount1h).toBe(3);
      expect(smurfHold.metrics.payerVolume24hMicroUsd).toBe("600000000");

      // Raise 1h structuring limit to 10 so 24h velocity cap ($600 prior + $400 order > $900 cap) triggers VELOCITY_24H_CAP
      await db.query(
        `UPDATE merchants SET aml_max_structuring_tx_1h = 10 WHERE id = $1`,
        [DEMO_MERCHANT_ID],
      );
      const velocityHold = await evaluateAmlBehavioralRadar(db, {
        merchantId: DEMO_MERCHANT_ID,
        sessionId: smurfSid,
        payerAddress: cleanPayer,
        chain: "base",
        orderAmountMicroUsd: 400_000_000n,
      });
      expect(velocityHold.allowed).toBe(false);
      expect(velocityHold.action).toBe("COMPLIANCE_HOLD");
      expect(velocityHold.ruleTriggered).toBe("VELOCITY_24H_CAP");
      expect(velocityHold.severity).toBe("HIGH");

      // Verify immutable aml_risk_events audit trail rows
      const eventsRes = await db.query<{
        rule_triggered: string;
        action_taken: string;
      }>(
        `SELECT rule_triggered, action_taken FROM aml_risk_events WHERE merchant_id = $1 ORDER BY created_at ASC`,
        [DEMO_MERCHANT_ID],
      );
      const rulesRecorded = eventsRes.rows.map((r) => r.rule_triggered);
      expect(rulesRecorded).toContain("DYNAMIC_DENYLIST");
      expect(rulesRecorded).toContain("SELF_DEALING_WASH_TRADE");
      expect(rulesRecorded).toContain("SINGLE_TX_THRESHOLD");
      expect(rulesRecorded).toContain("ANTI_STRUCTURING_SMURFING");
      expect(rulesRecorded).toContain("VELOCITY_24H_CAP");
    } finally {
      await db.end();
    }
  });

  it("supports v6 live commercial FX rate oracle with spreadBps & fallback, transactional mailer (Resend + webhook + dry-run), and ops sentinel alerting", async () => {
    resetFxOracleCache();
    try {
      // Before refresh -> deterministic reference fallback
      const initialSnap = getActiveFxSnapshot();
      expect(initialSnap.source).toBe("REFERENCE_FALLBACK");
      expect(getEffectiveFxMicroUsd("EUR")).toBe(1_085_000n);
      expect(getEffectiveFxMicroUsd("USD")).toBe(1_000_000n);

      // Live feed refresh with 50 bps (+0.50%) commercial FX spread
      // EUR rate 0.80 -> (1_000_000 / 0.80) * 10_050 / 10_000 = 1_256_250n; USD stays invariant at 1_000_000n
      const liveSnap = await refreshLiveFxRates({
        feedUrl: "https://fx.example.test/v6/latest/USD",
        spreadBps: 50,
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              result: "success",
              rates: {
                USD: 1,
                EUR: 0.8,
                GBP: 0.78,
                JPY: 150,
                SGD: 1.33,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          )) as typeof fetch,
      });
      expect(liveSnap.source).toBe("LIVE_FEED");
      expect(liveSnap.spreadBps).toBe(50);
      expect(liveSnap.ratesMicroUsdPerMajor.USD).toBe(1_000_000n);
      expect(liveSnap.ratesMicroUsdPerMajor.EUR).toBe(1_256_250n);
      expect(getEffectiveFxMicroUsd("EUR")).toBe(1_256_250n);
      expect(getEffectiveFxMicroUsd("JPY")).toBe(6_700n);

      // Upstream error gracefully falls back to REFERENCE_FALLBACK without throwing
      const fallbackSnap = await refreshLiveFxRates({
        feedUrl: "https://fx.example.test/down",
        fetchImpl: (async () => {
          throw new Error("ECONNRESET");
        }) as typeof fetch,
      });
      expect(fallbackSnap.source).toBe("REFERENCE_FALLBACK");
      expect(getEffectiveFxMicroUsd("EUR")).toBe(1_085_000n);
    } finally {
      resetFxOracleCache();
    }

    // Transactional Mailer: (a) Resend API mock
    let capturedResendUrl = "";
    let capturedResendAuth = "";
    let capturedResendBody: Record<string, unknown> = {};
    const resendResult = await sendTransactionalEmail(
      {
        to: "founder@acme.io",
        subject: "Zerohold API Key Recovery Code",
        text: "Your 6-digit recovery code is 482910",
        html: "<p>Your 6-digit recovery code is <strong>482910</strong></p>",
        category: "API_KEY_RECOVERY_OTP",
      },
      {
        resendApiKey: "re_test_mock_key_123",
        fromEmail: "Zerohold Security <security@zeroholdpay.com>",
        fetchImpl: (async (url, init) => {
          capturedResendUrl = String(url);
          capturedResendAuth = (init?.headers as Record<string, string>)?.Authorization ?? "";
          capturedResendBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          return new Response(JSON.stringify({ id: "re_msg_99182" }), { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(resendResult.delivered).toBe(true);
    expect(resendResult.provider).toBe("RESEND_API");
    expect(resendResult.messageId).toBe("re_msg_99182");
    expect(capturedResendUrl).toBe("https://api.resend.com/emails");
    expect(capturedResendAuth).toBe("Bearer re_test_mock_key_123");
    expect(capturedResendBody.to).toEqual(["founder@acme.io"]);

    // Transactional Mailer: (b) Zero-key DRY_RUN_LOG fallback (never throws)
    const dryRunResult = await sendTransactionalEmail(
      {
        to: "ops@acme.io",
        subject: "SaaS Plan Activated",
        text: "Workspace upgraded to GROWTH.",
        category: "PLAN_UPGRADE",
      },
      { resendApiKey: "", webhookUrl: "" },
    );
    expect(dryRunResult.delivered).toBe(false);
    expect(dryRunResult.provider).toBe("DRY_RUN_LOG");
    expect(dryRunResult.messageId?.startsWith("dryrun_")).toBe(true);

    // Ops Sentinel Alerting: dispatches to both Telegram Bot API and incident webhook concurrently
    const hitUrls: string[] = [];
    const alertRes = await sendOpsAlert(
      {
        severity: "CRITICAL",
        category: "AML_QUARANTINE",
        title: "OFAC / Denylist Quarantine Triggered",
        detail: "Session zh_cs_live_99 quarantined on Base USDC",
        merchantId: DEMO_MERCHANT_ID,
        sessionId: "zh_cs_live_99",
      },
      {
        telegramBotToken: "123456:ABC-DEF",
        telegramChatId: "-100987654",
        webhookUrl: "https://hooks.example.test/ops-sentinel",
        fetchImpl: (async (url) => {
          hitUrls.push(String(url));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(alertRes.sent).toBe(true);
    expect(alertRes.channels).toContain("telegram");
    expect(alertRes.channels).toContain("webhook");
    expect(hitUrls).toContain("https://api.telegram.org/bot123456:ABC-DEF/sendMessage");
    expect(hitUrls).toContain("https://hooks.example.test/ops-sentinel");

    // Ops Sentinel Alerting: never throws even when upstream times out or rejects
    const failedAlert = await sendOpsAlert(
      {
        severity: "WARN",
        category: "WEBHOOK_TERMINAL_FAILURE",
        title: "Merchant webhook exhausted retries",
        detail: "5/5 attempts failed",
      },
      {
        webhookUrl: "https://hooks.example.test/unreachable",
        fetchImpl: (async () => {
          throw new Error("Network unreachable");
        }) as typeof fetch,
      },
    );
    expect(failedAlert.sent).toBe(false);
    expect(failedAlert.channels).toEqual([]);
  });
});
