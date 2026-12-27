import { describe, expect, it } from "vitest";
import { computeTotpCode, resetFxOracleCache } from "@zerohold/core-ledger";
import {
  createDbPool,
  DEMO_MERCHANT_ID,
  DEMO_MERCHANT_SECRET_KEY,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import Zerohold, {
  buildAgent402RequestHeaders,
  buildAgent402SessionHeaders,
  encodeAgent402PaymentHeader,
} from "@zerohold/sdk";
import { createApiApp } from "./index.js";

describe("@zerohold/api-gateway v2 compliance, dual fee routing & security flows", () => {
  it("enforces HTTP 451 Geo-IP boundary, ToS attestation gate, zh_ prefixes, SAAS_DIRECT 0-fee quotes, x402 ToS+403 screening, and COMPLIANCE_QUARANTINED webhook suppression", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const DYNAMIC_ORACLE_SANCTIONED = "0x2222222222222222222222222222222222222222";
      const KYT_RANSOMWARE_CLUSTER = "0x3333333333333333333333333333333333333333";
      let simulateOracleDown = false;

      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async (addr) => {
          if (simulateOracleDown) {
            throw new Error("Simulated RPC upstream outage");
          }
          return addr.toLowerCase() === DYNAMIC_ORACLE_SANCTIONED.toLowerCase();
        },
        kytAdapter: async ({ address }) => {
          if (address.toLowerCase() === KYT_RANSOMWARE_CLUSTER.toLowerCase()) {
            return {
              riskScore: 95,
              highRisk: true,
              categories: ["ransomware", "darknet_market"],
            };
          }
          return { riskScore: 0, highRisk: false, categories: [] };
        },
      });

      // 0. Geo-IP HTTP 451 Enforcement (CN, US-NY, KP -> 451; SG -> 200)
      const cnBlocked = await app.request("/v1/merchants", {
        headers: { "CF-IPCountry": "CN" },
      });
      expect(cnBlocked.status).toBe(451);

      const nyBlocked = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "CF-IPCountry": "US",
          "CF-Region-Code": "NY",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });
      expect(nyBlocked.status).toBe(451);

      const x402GeoBlocked = await app.request("/v1/x402/demo-inference", {
        headers: { "CF-IPCountry": "KP" },
      });
      expect(x402GeoBlocked.status).toBe(451);

      const sgHealth = await app.request("/health", {
        headers: { "CF-IPCountry": "SG" },
      });
      expect(sgHealth.status).toBe(200);
      const healthBody = (await sgHealth.json()) as {
        feeRoutingMode: string;
        maxProtocolFeeBps: number;
        defaultRoutingFeeBps: number;
      };
      expect(healthBody.feeRoutingMode).toBe("SAAS_DIRECT");
      expect(healthBody.maxProtocolFeeBps).toBe(100);
      expect(healthBody.defaultRoutingFeeBps).toBe(0);

      // 1. Mandatory ToS & Prohibited Use Attestation Gate + zh_ Resource Prefixes
      const missingTosRes = await app.request("/v1/merchants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "founder@cursor-plugin.dev",
          name: "Cursor MCP Cloud",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        }),
      });
      expect(missingTosRes.status).toBe(400);

      const regRes = await app.request("/v1/merchants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "founder@cursor-plugin.dev",
          name: "Cursor MCP Cloud",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
          tosAccepted: true,
          prohibitedUseAttested: true,
          tosVersion: "2026-04-v2",
        }),
      });
      expect(regRes.status).toBe(201);
      const regBody = (await regRes.json()) as {
        merchant: { id: string; fee_bps: number; fee_routing_mode: string };
        credentials: { secret_key: string; publishable_key: string; webhook_secret: string };
      };
      expect(regBody.merchant.id.startsWith("zh_mch_")).toBe(true);
      expect(regBody.merchant.fee_routing_mode).toBe("SAAS_DIRECT");
      expect(regBody.merchant.fee_bps).toBe(0);
      expect(regBody.credentials.secret_key.startsWith("zh_mk_live_")).toBe(true);
      expect(regBody.credentials.publishable_key.startsWith("zh_pk_live_")).toBe(true);
      expect(regBody.credentials.webhook_secret.startsWith("zh_whsec_")).toBe(true);

      // 2. Iron Law #1: Submitting a 64-hex private key MUST be rejected!
      const pkAttempt = await app.request("/v1/merchants/wallets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({
          chain: "base",
          address: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
        }),
      });
      expect(pkAttempt.status).toBe(400);

      // 3. TOTP 2FA setup & single-use wallet tamper lock
      const setupTotp = await app.request("/v1/merchants/totp/setup", {
        method: "POST",
        headers: { authorization: `Bearer ${regBody.credentials.secret_key}` },
      });
      expect(setupTotp.status).toBe(200);
      const totpData = (await setupTotp.json()) as {
        secret_base32: string;
        current_code_for_testing?: string;
      };
      expect(totpData.current_code_for_testing).toBeUndefined();

      const nowSec = Math.floor(Date.now() / 1000);
      const stepMinus1Code = computeTotpCode(totpData.secret_base32, nowSec - 30);
      const stepCurrentCode = computeTotpCode(totpData.secret_base32, nowSec);

      const verifyTotp = await app.request("/v1/merchants/totp/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({ code: stepMinus1Code }),
      });
      expect(verifyTotp.status).toBe(200);

      const blockedWalletUpdate = await app.request("/v1/merchants/wallets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({
          chain: "base",
          address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
        }),
      });
      expect(blockedWalletUpdate.status).toBe(403);

      const replayedTotpAttempt = await app.request("/v1/merchants/wallets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({
          chain: "base",
          address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          totp_code: stepMinus1Code,
        }),
      });
      expect(replayedTotpAttempt.status).toBe(403);

      const allowedWalletUpdate = await app.request("/v1/merchants/wallets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({
          chain: "base",
          address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          totp_code: stepCurrentCode,
        }),
      });
      expect(allowedWalletUpdate.status).toBe(200);

      const hijackedTotpReset = await app.request("/v1/merchants/totp/setup", {
        method: "POST",
        headers: { authorization: `Bearer ${regBody.credentials.secret_key}` },
      });
      expect(hijackedTotpReset.status).toBe(403);

      // 4. Create Acme Cloud Scale ($599) session via @zerohold/sdk (zh_cs_test_ prefix + SAAS_DIRECT 0-fee)
      const sdk = new Zerohold(DEMO_MERCHANT_SECRET_KEY, {
        apiBaseUrl: "http://local.api",
        fetchImpl: ((input, init) => {
          const u = new URL(typeof input === "string" ? input : input.toString());
          return app.request(u.pathname + u.search, init);
        }) as typeof fetch,
      });

      // Checkpoint 2: High-risk KYT payer_address supplied at session creation is blocked (403)
      const kytBlockedSessionCreate = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
        },
        body: JSON.stringify({
          amount_usd: "149.00",
          payer_address: KYT_RANSOMWARE_CLUSTER,
          success_url: "http://localhost:3000/ok",
          cancel_url: "http://localhost:3000/cancel",
        }),
      });
      expect(kytBlockedSessionCreate.status).toBe(403);

      const session = await sdk.checkout.sessions.create({
        amount_usd: "599.00",
        client_reference_id: "sandbox_user_007",
        description: "Acme Cloud Scale Plan",
        metadata: { plan: "scale" },
        success_url: "http://localhost:3000/demo/saas-billing?paid=1",
        cancel_url: "http://localhost:3000/demo/saas-billing",
      });
      expect(session.id.startsWith("zh_cs_test_")).toBe(true);
      expect(session.url).toBe(`http://localhost:3001/c/${session.id}`);
      expect(session.status).toBe("OPEN");

      // Sanctioned OFAC address (static SDN) MUST be rejected on quote-router (403)
      const ofacBlocked = await app.request(`/v1/checkout/sessions/${session.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: "0x8589427373D6D84E98730D7795D8f6f8731FDA16",
        }),
      });
      expect(ofacBlocked.status).toBe(403);

      // Dynamically oracle-flagged address MUST ALSO be rejected (403)
      const dynamicBlocked = await app.request(`/v1/checkout/sessions/${session.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: DYNAMIC_ORACLE_SANCTIONED,
        }),
      });
      expect(dynamicBlocked.status).toBe(403);

      // Fail-closed: When oracle RPC is unavailable, quote signing MUST pause with 503
      simulateOracleDown = true;
      const oracleDownBlocked = await app.request(`/v1/checkout/sessions/${session.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      expect(oracleDownBlocked.status).toBe(503);
      simulateOracleDown = false;

      // Clean address gets SAAS_DIRECT 0-fee EIP-712 quote (100% direct Payer -> Merchant)
      const quoteRes = await app.request(`/v1/checkout/sessions/${session.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      expect(quoteRes.status).toBe(200);
      const quoteJson = (await quoteRes.json()) as {
        fee_routing_mode: string;
        fee_bps: number;
        fee_recipient: string | null;
        quote: { feeAmount: string; merchantNetAmount: string; totalAmount: string };
      };
      expect(quoteJson.fee_routing_mode).toBe("SAAS_DIRECT");
      expect(quoteJson.fee_bps).toBe(0);
      expect(quoteJson.fee_recipient).toBeNull();
      expect(quoteJson.quote.feeAmount).toBe("0");
      expect(quoteJson.quote.merchantNetAmount).toBe(quoteJson.quote.totalAmount);

      // Simulate on-chain settlement -> PAID -> Webhook signed & delivered -> Acme Cloud plan = "scale"!
      const simRes = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: session.id, scenario: "INSTANT_FINALIZE" }),
      });
      expect(simRes.status).toBe(200);

      // HIGH-04: Attempting to mutate / re-quote an already PAID session MUST fail with 409!
      const mutatePaidRes = await app.request(`/v1/checkout/sessions/${session.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "arbitrum", token_symbol: "USDC" }),
      });
      expect(mutatePaidRes.status).toBe(409);

      const apStateRes = await app.request("/v1/demo/saas-state");
      const apState = (await apStateRes.json()) as { planId: string; webhookVerified: boolean };
      expect(apState.planId).toBe("scale");
      expect(apState.webhookVerified).toBe(true);

      // 5. Workstream 5 AI Agent x402 MCP endpoint compliance guardrails
      const c402 = await app.request("/v1/demo/mcp-ai-inference");
      expect(c402.status).toBe(402);
      expect(c402.headers.get("link")).toContain('rel="terms-of-service"');
      const challengeJson = (await c402.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };

      const paymentProofPayload = {
        protocol: "x402-zerohold-v1" as const,
        nonce: challengeJson.error.challenge.nonce,
        chain: "base" as const,
        payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        priceMicroUsd: challengeJson.error.challenge.priceMicroUsd,
        txHashOrSignature: "0x402settledtx",
        timestampUnix: Math.floor(Date.now() / 1000),
      };

      // Missing X-Zerohold-Terms-Accept: v1 -> 403 Forbidden
      const missingTerms402 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: { "x-zerohold-402-payment": encodeAgent402PaymentHeader(paymentProofPayload) },
      });
      expect(missingTerms402.status).toBe(403);

      // Compliant request with X-Zerohold-Terms-Accept: v1 -> 200 OK
      const c200 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: buildAgent402RequestHeaders(paymentProofPayload),
      });
      expect(c200.status).toBe(200);

      // CRIT-04: Replaying the exact same txHashOrSignature across a new challenge nonce -> 402
      const c402ReplayChal = await app.request("/v1/demo/mcp-ai-inference");
      const replayChalJson = (await c402ReplayChal.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };
      const cReplayedTx = await app.request("/v1/demo/mcp-ai-inference", {
        headers: buildAgent402RequestHeaders({
          protocol: "x402-zerohold-v1",
          nonce: replayChalJson.error.challenge.nonce,
          chain: "base",
          payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          priceMicroUsd: replayChalJson.error.challenge.priceMicroUsd,
          txHashOrSignature: "0x402settledtx",
          timestampUnix: Math.floor(Date.now() / 1000),
        }),
      });
      expect(cReplayedTx.status).toBe(402);

      // Workstream 5.3: Sanctioned / KYT-flagged AI Agent wallet screened BEFORE proof verification -> 403 Forbidden!
      const c402b = await app.request("/v1/demo/mcp-ai-inference");
      const chalB = (await c402b.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };
      const cBlocked402 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: buildAgent402RequestHeaders({
          protocol: "x402-zerohold-v1",
          nonce: chalB.error.challenge.nonce,
          chain: "base",
          payerAddress: DYNAMIC_ORACLE_SANCTIONED,
          priceMicroUsd: chalB.error.challenge.priceMicroUsd,
          txHashOrSignature: "0x402taintedtx",
          timestampUnix: Math.floor(Date.now() / 1000),
        }),
      });
      expect(cBlocked402.status).toBe(403);

      // 6. Solana 1-Leg SAAS_DIRECT transaction & COMPLIANCE_QUARANTINED webhook suppression
      const solSession = await sdk.checkout.sessions.create({
        amount_usd: "149.00",
        client_reference_id: "sol_quarantine_test",
        description: "Solana Quarantine Test",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });
      const solQuote = await app.request(`/v1/checkout/sessions/${solSession.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "solana", token_symbol: "USDC" }),
      });
      expect(solQuote.status).toBe(200);
      const solQuoteBody = (await solQuote.json()) as {
        transfer_legs: number;
        platform_fee_wallet: string | null;
        fee_raw_amount: string;
      };
      expect(solQuoteBody.transfer_legs).toBe(1);
      expect(solQuoteBody.platform_fee_wallet).toBeNull();
      expect(solQuoteBody.fee_raw_amount).toBe("0");

      const solTaintedSim = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: solSession.id,
          scenario: "INSTANT_FINALIZE",
          payer_address: "5C4hrfjw9DjXZTzV3MwzrrAr9P1MJhSrvWGWqi1eSuyP",
        }),
      });
      expect(solTaintedSim.status).toBe(200);
      const solSimBody = (await solTaintedSim.json()) as {
        status: string;
        webhook_suppressed: boolean;
      };
      expect(solSimBody.status).toBe("COMPLIANCE_QUARANTINED");
      expect(solSimBody.webhook_suppressed).toBe(true);

      // Verify zero checkout.session.completed webhooks were enqueued for the quarantined session
      const whCheck = await db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM webhook_events WHERE session_id = $1`,
        [solSession.id],
      );
      expect(whCheck.rows[0]?.count).toBe("0");

      // 7. Compliance screening audit trail endpoint returns persisted screening logs
      const auditRes = await app.request("/v1/merchants/compliance/screenings", {
        headers: { authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}` },
      });
      expect(auditRes.status).toBe(200);
      const auditBody = (await auditRes.json()) as { screenings: Array<{ decision: string }> };
      expect(auditBody.screenings.length).toBeGreaterThanOrEqual(4);
    } finally {
      await db.end();
    }
  }, 30_000);

  it("enforces PROTOCOL_SPLIT 100 bps cap, CRIT-01..04, HIGH-01..05, and MED-03 security invariants", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const VALID_TOPUP_TX = `0x${"a1".repeat(32)}`;
      const app = createApiApp(db, {
        oracleReader: async () => false,
        onchainTransferVerifier: async ({ txHash, minRawAmount }) => ({
          verified: txHash.toLowerCase() === VALID_TOPUP_TX,
          actualRawAmount: txHash.toLowerCase() === VALID_TOPUP_TX ? minRawAmount : 0n,
          payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });

      // Register Tenant A with mandatory ToS attestation
      const regARes = await app.request("/v1/merchants/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "sec@tenant-a.io",
          name: "Tenant A Corp",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
          tosAccepted: true,
          prohibitedUseAttested: true,
        }),
      });
      expect(regARes.status).toBe(201);
      const tenantA = (await regARes.json()) as {
        merchant: { id: string };
        credentials: { secret_key: string };
      };

      // PROTOCOL_SPLIT hard cap enforcement (150 bps rejected -> 400; 40 bps accepted -> 200)
      const overCapFeeMode = await app.request("/v1/merchants/fee-mode", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ fee_routing_mode: "PROTOCOL_SPLIT", fee_bps: 150 }),
      });
      expect(overCapFeeMode.status).toBe(400);

      const validSplitMode = await app.request("/v1/merchants/fee-mode", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ fee_routing_mode: "PROTOCOL_SPLIT", fee_bps: 40 }),
      });
      expect(validSplitMode.status).toBe(200);

      // CRIT-01: Unauthenticated X-Zerohold-Merchant-Id header spoofing MUST be rejected (401)!
      const spoofMe = await app.request("/v1/merchants/me", {
        headers: { "x-zerohold-merchant-id": tenantA.merchant.id },
      });
      expect(spoofMe.status).toBe(401);

      const spoofCsv = await app.request(
        `/v1/checkout/sessions/export.csv?merchant_id=${tenantA.merchant.id}`,
      );
      expect(spoofCsv.status).toBe(401);

      const spoofRoll = await app.request("/v1/merchants/api-keys/roll", {
        method: "POST",
        headers: { "x-zerohold-merchant-id": tenantA.merchant.id },
      });
      expect(spoofRoll.status).toBe(401);

      // MED-04: /v1/merchants/me MUST NOT leak plaintext webhook_secret or demo_secret_key
      const meRes = await app.request("/v1/merchants/me", {
        headers: { authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}` },
      });
      expect(meRes.status).toBe(200);
      const meBody = (await meRes.json()) as {
        merchant: Record<string, unknown>;
      };
      expect(meBody.merchant.webhook_secret).toBeUndefined();
      expect(meBody.merchant.demo_secret_key).toBeUndefined();
      expect(typeof meBody.merchant.webhook_secret_preview).toBe("string");

      // Tenant isolation on /v1/merchants/list
      const listRes = await app.request("/v1/merchants/list");
      const listBody = (await listRes.json()) as { merchants: Array<{ id: string }> };
      expect(listBody.merchants.some((m) => m.id === tenantA.merchant.id)).toBe(false);

      // HIGH-05: javascript: and data: XSS redirect URLs MUST be blocked on session creation!
      const xssSession = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({
          amount_usd: "49.00",
          success_url: "javascript:alert(document.domain)",
          cancel_url: "https://tenant-a.io/cancel",
        }),
      });
      expect(xssSession.status).toBe(400);

      const dataUrlSession = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({
          amount_usd: "49.00",
          success_url: "https://tenant-a.io/ok",
          cancel_url: "data:text/html,<script>alert(1)</script>",
        }),
      });
      expect(dataUrlSession.status).toBe(400);

      // CRIT-03: Create real Tenant A session (in PROTOCOL_SPLIT mode), quote it, then attempt /v1/demo/simulate-onchain -> MUST FAIL 403!
      const realSessionRes = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({
          amount_usd: "100.00",
          success_url: "https://tenant-a.io/success",
          cancel_url: "https://tenant-a.io/cancel",
        }),
      });
      expect(realSessionRes.status).toBe(201);
      const realSession = (await realSessionRes.json()) as { id: string };
      expect(realSession.id.startsWith("zh_cs_live_")).toBe(true);

      const qRes = await app.request(`/v1/checkout/sessions/${realSession.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", token_symbol: "USDC" }),
      });
      expect(qRes.status).toBe(200);
      const qBody = (await qRes.json()) as {
        fee_routing_mode: string;
        fee_bps: number;
        fee_recipient: string | null;
        quote: { feeAmount: string };
      };
      expect(qBody.fee_routing_mode).toBe("PROTOCOL_SPLIT");
      expect(qBody.fee_bps).toBe(40);
      expect(qBody.fee_recipient).toBeTruthy();
      expect(qBody.quote.feeAmount).toBe("400000");

      const fakeSimAttempt = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: realSession.id, scenario: "INSTANT_FINALIZE" }),
      });
      expect(fakeSimAttempt.status).toBe(403);

      // Production mode (enableDemoSandbox: false) disables /v1/demo/simulate-onchain completely (404)
      const prodApp = createApiApp(db, { enableDemoSandbox: false, oracleReader: async () => false });
      const prodSimAttempt = await prodApp.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: realSession.id }),
      });
      expect(prodSimAttempt.status).toBe(404);

      // CRIT-04: /v1/credits/topup rejects missing tx_hash, unverified tx_hash, and replayed tx_hash
      const noTxTopup = await app.request("/v1/credits/topup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ amount_usd: "50.00" }),
      });
      expect(noTxTopup.status).toBe(400);

      const bogusTxTopup = await app.request("/v1/credits/topup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ amount_usd: "50.00", tx_hash: `0x${"b2".repeat(32)}` }),
      });
      expect(bogusTxTopup.status).toBe(400);

      const validTopup = await app.request("/v1/credits/topup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ amount_usd: "50.00", tx_hash: VALID_TOPUP_TX }),
      });
      expect(validTopup.status).toBe(200);

      const replayTopup = await app.request("/v1/credits/topup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({ amount_usd: "50.00", tx_hash: VALID_TOPUP_TX }),
      });
      expect(replayTopup.status).toBe(400);

      // HIGH-01: SSRF guard blocks cloud metadata, loopback, IPv4-mapped IPv6, and internal Docker hostnames
      for (const badUrl of [
        "http://169.254.169.254/latest/meta-data/iam/security-credentials/",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://127.0.0.1:6379/",
        "http://postgres:5432/",
        "file:///etc/passwd",
      ]) {
        const ssrfRes = await app.request("/v1/webhooks/endpoint", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${tenantA.credentials.secret_key}`,
          },
          body: JSON.stringify({ webhook_url: badUrl }),
        });
        expect(ssrfRes.status).toBe(400);
      }

      // HIGH-04: Cross-tenant IDOR blocked on subscription revocation & zh_sub_live_ prefix check
      const subRes = await app.request("/v1/subscriptions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tenantA.credentials.secret_key}`,
        },
        body: JSON.stringify({
          plan_name: "Enterprise Agent Plan",
          amount_usd: "199.00",
          subscriber_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      expect(subRes.status).toBe(201);
      const subBody = (await subRes.json()) as { id: string };
      expect(subBody.id.startsWith("zh_sub_live_")).toBe(true);

      const unauthRevoke = await app.request(`/v1/subscriptions/${subBody.id}/revoke`, {
        method: "POST",
      });
      expect(unauthRevoke.status).toBe(401);

      const crossTenantRevoke = await app.request(`/v1/subscriptions/${subBody.id}/revoke`, {
        method: "POST",
        headers: { authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}` },
      });
      expect(crossTenantRevoke.status).toBe(404);

      // MED-03: 5 failed TOTP attempts trigger 15-minute lockout (429)
      const setupRes = await app.request("/v1/merchants/totp/setup", {
        method: "POST",
        headers: { authorization: `Bearer ${tenantA.credentials.secret_key}` },
      });
      expect(setupRes.status).toBe(200);
      let lastFailureStatus = 0;
      for (let i = 0; i < 5; i++) {
        const badVerify = await app.request("/v1/merchants/totp/verify", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${tenantA.credentials.secret_key}`,
          },
          body: JSON.stringify({ code: "000000" }),
        });
        lastFailureStatus = badVerify.status;
      }
      expect(lastFailureStatus).toBe(429);
      expect(DEMO_MERCHANT_ID).toBe("merch_sandbox_01");
    } finally {
      await db.end();
    }
  }, 30_000);

  it("supports v3 Global Clearing: Idempotency-Key safety, Multi-Currency (EUR/JPY), Cryptographic Receipts, Reusable Payment Links, and sub-2ms x402 Agent Session Passes", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const AGENT_FUNDING_TX = `0x${"c3".repeat(32)}`;
      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async () => false,
        onchainTransferVerifier: async ({ txHash, minRawAmount }) => ({
          verified: txHash.toLowerCase() === AGENT_FUNDING_TX,
          actualRawAmount: txHash.toLowerCase() === AGENT_FUNDING_TX ? minRawAmount : 0n,
          payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });

      // 1. Multi-Currency EUR checkout session + Stripe-grade Idempotency-Key replay & 409 mismatch guard
      const eurPayload = {
        amount: "100.00",
        currency: "EUR",
        invoice_number: "INV-EU-2046",
        description: "European Enterprise AI Seat",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      };
      const idemRes1 = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          "idempotency-key": "idem_eur_order_001",
        },
        body: JSON.stringify(eurPayload),
      });
      expect(idemRes1.status).toBe(201);
      const eurSession1 = (await idemRes1.json()) as {
        id: string;
        presentment_currency: string;
        presentment_display: string;
        amount_usd: string;
        invoice_number: string;
      };
      expect(eurSession1.presentment_currency).toBe("EUR");
      expect(eurSession1.presentment_display).toBe("€100.00 EUR");
      expect(eurSession1.amount_usd).toBe("108.50");
      expect(eurSession1.invoice_number).toBe("INV-EU-2046");

      // Exact retry with same Idempotency-Key returns identical session ID without creating duplicate
      const idemRes2 = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          "idempotency-key": "idem_eur_order_001",
        },
        body: JSON.stringify(eurPayload),
      });
      expect(idemRes2.status).toBe(201);
      expect(idemRes2.headers.get("x-zerohold-idempotent-replayed")).toBe("true");
      const eurSession2 = (await idemRes2.json()) as { id: string };
      expect(eurSession2.id).toBe(eurSession1.id);

      // Reusing same Idempotency-Key with different amount MUST fail with 409 Conflict
      const idemMismatch = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          "idempotency-key": "idem_eur_order_001",
        },
        body: JSON.stringify({ ...eurPayload, amount: "250.00" }),
      });
      expect(idemMismatch.status).toBe(409);

      // 2. Cryptographic Receipt returns 409 before finality, then verified zh_rcpt_ after finality
      const preReceipt = await app.request(`/v1/checkout/sessions/${eurSession1.id}/receipt`);
      expect(preReceipt.status).toBe(409);

      await app.request(`/v1/checkout/sessions/${eurSession1.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: eurSession1.id, scenario: "INSTANT_FINALIZE" }),
      });

      const finalReceiptRes = await app.request(`/v1/checkout/sessions/${eurSession1.id}/receipt`);
      expect(finalReceiptRes.status).toBe(200);
      const finalReceiptBody = (await finalReceiptRes.json()) as {
        verified: boolean;
        receipt: {
          id: string;
          invoice_number: string;
          presentment: { formatted_amount: string };
          cryptographic_proof: { attestation_signature: string };
        };
      };
      expect(finalReceiptBody.verified).toBe(true);
      expect(finalReceiptBody.receipt.id.startsWith("zh_rcpt_")).toBe(true);
      expect(finalReceiptBody.receipt.invoice_number).toBe("INV-EU-2046");
      expect(finalReceiptBody.receipt.presentment.formatted_amount).toBe("€100.00 EUR");
      expect(
        finalReceiptBody.receipt.cryptographic_proof.attestation_signature.startsWith("zh_att_v1_"),
      ).toBe(true);

      // 3. Reusable Multi-Buyer Global Payment Link (JPY zero-decimal currency)
      const plCreate = await app.request("/v1/payment-links", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
        },
        body: JSON.stringify({
          title: "Tokyo Cloud Annual",
          amount: "15000",
          currency: "JPY",
          success_url: "http://localhost:3000/ok",
          cancel_url: "http://localhost:3000/cancel",
        }),
      });
      expect(plCreate.status).toBe(201);
      const plBody = (await plCreate.json()) as { id: string; presentment_display: string };
      expect(plBody.id.startsWith("zh_pl_")).toBe(true);
      expect(plBody.presentment_display).toBe("¥15,000 JPY");

      const spawn1 = await app.request(`/v1/payment-links/${plBody.id}/sessions`, { method: "POST" });
      const spawn2 = await app.request(`/v1/payment-links/${plBody.id}/sessions`, { method: "POST" });
      expect(spawn1.status).toBe(201);
      expect(spawn2.status).toBe(201);
      const sp1 = (await spawn1.json()) as { session_id: string };
      const sp2 = (await spawn2.json()) as { session_id: string };
      expect(sp1.session_id).not.toBe(sp2.session_id);

      // 4. High-frequency non-custodial x402 Agent Session Pass ($0.010 funded -> 2 sub-2ms calls @ $0.005, 3rd call -> 402 depleted)
      const createPassRes = await app.request("/v1/x402/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          "x-zerohold-terms-accept": "v1",
        },
        body: JSON.stringify({
          chain: "base",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          funding_tx_hash: AGENT_FUNDING_TX,
          amount_usd: "0.01",
          merchant_wallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        }),
      });
      expect(createPassRes.status).toBe(201);
      const passBody = (await createPassRes.json()) as {
        id: string;
        session_pass_token: string;
        remaining_micro_usd: string;
      };
      expect(passBody.id.startsWith("zh_x402_sess_")).toBe(true);
      expect(passBody.session_pass_token.startsWith("zh_x402_pass_")).toBe(true);
      expect(passBody.remaining_micro_usd).toBe("10000");

      const passHeaders = buildAgent402SessionHeaders(passBody.session_pass_token);
      const fastCall1 = await app.request("/v1/demo/mcp-ai-inference", { headers: passHeaders });
      expect(fastCall1.status).toBe(200);
      expect(fastCall1.headers.get("x-zerohold-402-remaining-micro-usd")).toBe("5000");

      const fastCall2 = await app.request("/v1/demo/mcp-ai-inference", { headers: passHeaders });
      expect(fastCall2.status).toBe(200);
      expect(fastCall2.headers.get("x-zerohold-402-remaining-micro-usd")).toBe("0");

      const depletedCall3 = await app.request("/v1/demo/mcp-ai-inference", { headers: passHeaders });
      expect(depletedCall3.status).toBe(402);
    } finally {
      await db.end();
    }
  }, 30_000);

  it("supports v4 Native EURC 1:1 Zero-FX Parity (Base & Solana) and ERC-7683 Non-Custodial Cross-Chain Intent Settlement", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const VERIFIED_INTENT_FILL_TX = `0x${"d4".repeat(32)}`;
      const ORIGIN_OPTIMISM_TX = `0x${"e5".repeat(32)}`;

      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async () => false,
        onchainTransferVerifier: async ({
          chain,
          txHash,
          expectedTokenAddress,
          expectedRecipient,
          minRawAmount,
        }) => {
          const isMatch =
            chain === "base" &&
            txHash.toLowerCase() === VERIFIED_INTENT_FILL_TX &&
            expectedTokenAddress.toLowerCase() === "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" &&
            expectedRecipient.toLowerCase() === "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
          return {
            verified: isMatch,
            actualRawAmount: isMatch ? minRawAmount : 0n,
            payerAddress: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          };
        },
      });

      const sdk = new Zerohold(DEMO_MERCHANT_SECRET_KEY, {
        apiBaseUrl: "http://local.api",
        fetchImpl: ((input, init) => {
          const u = new URL(typeof input === "string" ? input : input.toString());
          return app.request(u.pathname + u.search, init);
        }) as typeof fetch,
      });

      // 0. Health capabilities & supported EURC contracts on Base + Solana
      const healthRes = await app.request("/health");
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as {
        capabilities: string[];
        supportedTokens: Array<{ chain: string; symbol: string; token_address: string }>;
      };
      expect(healthJson.capabilities).toContain("NATIVE_EURC_PARITY");
      expect(healthJson.capabilities).toContain("ERC7683_CROSS_CHAIN_INTENTS");
      expect(
        healthJson.supportedTokens.some(
          (t) =>
            t.chain === "base" &&
            t.symbol === "EURC" &&
            t.token_address.toLowerCase() === "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42",
        ),
      ).toBe(true);
      expect(
        healthJson.supportedTokens.some(
          (t) =>
            t.chain === "solana" &&
            t.symbol === "EURC" &&
            t.token_address === "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
        ),
      ).toBe(true);

      // 1. 100.00 EUR checkout session quoted in EURC on Base AND Solana -> exact 100.00 EURC (100000000 raw, zero FX spread!)
      const eurSession = await sdk.checkout.sessions.create({
        amount: "100.00",
        currency: "EUR",
        preferred_chain: "base",
        preferred_token: "EURC",
        description: "Berlin AI Enterprise Annual Seat",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });
      expect(eurSession.presentment_currency).toBe("EUR");
      expect(eurSession.presentment_amount_minor).toBe("10000");

      // Base EURC quote -> 100000000 raw (100.00 EURC), native_fx_parity: true
      const baseEurcRes = await app.request(
        `/v1/checkout/sessions/${eurSession.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "EURC",
            payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          }),
        },
      );
      expect(baseEurcRes.status).toBe(200);
      const baseEurcBody = (await baseEurcRes.json()) as {
        native_fx_parity: boolean;
        display_amount: string;
        supports_eip2612_permit: boolean;
        quote: { totalAmount: string; merchantNetAmount: string; feeAmount: string };
      };
      expect(baseEurcBody.native_fx_parity).toBe(true);
      expect(baseEurcBody.display_amount).toBe("100.00");
      expect(baseEurcBody.supports_eip2612_permit).toBe(true);
      expect(baseEurcBody.quote.totalAmount).toBe("100000000");
      expect(baseEurcBody.quote.merchantNetAmount).toBe("100000000");
      expect(baseEurcBody.quote.feeAmount).toBe("0");

      // Solana EURC quote -> 100000000 raw (100.00 EURC), 1-leg SPL, native_fx_parity: true
      const solEurcRes = await app.request(
        `/v1/checkout/sessions/${eurSession.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "solana",
            token_symbol: "EURC",
          }),
        },
      );
      expect(solEurcRes.status).toBe(200);
      const solEurcBody = (await solEurcRes.json()) as {
        native_fx_parity: boolean;
        display_amount: string;
        total_raw_amount: string;
        merchant_net_raw_amount: string;
        transfer_legs: number;
      };
      expect(solEurcBody.native_fx_parity).toBe(true);
      expect(solEurcBody.display_amount).toBe("100.00");
      expect(solEurcBody.total_raw_amount).toBe("100000000");
      expect(solEurcBody.merchant_net_raw_amount).toBe("100000000");
      expect(solEurcBody.transfer_legs).toBe(1);

      // Rail B Direct Transfer lock on 100.00 EUR in EURC -> 100.0001 EURC (100000100 raw), native_fx_parity: true
      const directEurcRes = await app.request(
        `/v1/checkout/sessions/${eurSession.id}/lock-direct`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "EURC",
          }),
        },
      );
      expect(directEurcRes.status).toBe(200);
      const directEurcBody = (await directEurcRes.json()) as {
        native_fx_parity: boolean;
        display_amount: string;
        expected_raw_amount: string;
      };
      expect(directEurcBody.native_fx_parity).toBe(true);
      expect(directEurcBody.display_amount).toBe("100.0001");
      expect(directEurcBody.expected_raw_amount).toBe("100000100");

      // 2. ERC-7683 Cross-Chain Intent Quote (optimism-usdc -> Base USDC), persistence, & confirm-fill settlement
      const intentSession = await sdk.checkout.sessions.create({
        amount_usd: "250.00",
        description: "Cross-Chain ERC-7683 Enterprise Order",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });

      const intentQuoteRes = await app.request(
        `/v1/checkout/sessions/${intentSession.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "USDC",
            source_chain: "optimism-usdc",
            payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          }),
        },
      );
      expect(intentQuoteRes.status).toBe(200);
      const intentQuoteBody = (await intentQuoteRes.json()) as {
        native_fx_parity: boolean;
        cross_chain_relay: {
          enabled: boolean;
          intent_id: string;
          standard: string;
          spoke_pool_address: string;
          erc7683_order_hash: string;
          target_router_calldata: string;
          destination_output_raw: string;
        } | null;
      };
      expect(intentQuoteBody.native_fx_parity).toBe(false);
      expect(intentQuoteBody.cross_chain_relay).not.toBeNull();
      const relay = intentQuoteBody.cross_chain_relay!;
      expect(relay.enabled).toBe(true);
      expect(relay.standard).toBe("ERC-7683");
      expect(relay.intent_id.startsWith("zh_intent_")).toBe(true);
      expect(/^0x[0-9a-fA-F]{64}$/.test(relay.erc7683_order_hash)).toBe(true);
      expect(/^0x[0-9a-fA-F]{40}$/.test(relay.spoke_pool_address)).toBe(true);
      expect(relay.target_router_calldata.startsWith("0x")).toBe(true);
      expect(relay.target_router_calldata.length).toBeGreaterThan(200);

      // Public checkout session intent lookup returns the persisted QUOTED intent
      const pubIntentRes = await app.request(
        `/v1/checkout/sessions/${intentSession.id}/intent`,
      );
      expect(pubIntentRes.status).toBe(200);
      const pubIntentBody = (await pubIntentRes.json()) as {
        intent: { id: string; status: string; erc7683_order_hash: string } | null;
      };
      expect(pubIntentBody.intent?.id).toBe(relay.intent_id);
      expect(pubIntentBody.intent?.status).toBe("QUOTED");
      expect(pubIntentBody.intent?.erc7683_order_hash).toBe(relay.erc7683_order_hash);

      // Authenticated SDK intents.list() contains the QUOTED intent
      const listBefore = await sdk.intents.list();
      expect(listBefore.intents.some((i) => i.id === relay.intent_id && i.status === "QUOTED")).toBe(
        true,
      );

      // Sanctioned solver_address MUST be rejected with 403
      const sanctionedSolverRes = await app.request(
        `/v1/intents/${relay.intent_id}/confirm-fill`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fill_tx_hash: VERIFIED_INTENT_FILL_TX,
            solver_address: "0x8589427373D6D84E98730D7795D8f6f8731FDA16",
          }),
        },
      );
      expect(sanctionedSolverRes.status).toBe(403);

      // Unverified fill_tx_hash MUST be rejected with 400
      const bogusFillRes = await app.request(`/v1/intents/${relay.intent_id}/confirm-fill`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fill_tx_hash: `0x${"f6".repeat(32)}`,
        }),
      });
      expect(bogusFillRes.status).toBe(400);

      // Confirm fill with verified on-chain transfer -> promotes intent to FILLED and session to PAID!
      const confirmed = await sdk.intents.confirmFill(relay.intent_id, {
        origin_tx_hash: ORIGIN_OPTIMISM_TX,
        fill_tx_hash: VERIFIED_INTENT_FILL_TX,
        solver_address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      });
      expect(confirmed.status).toBe("FILLED");
      expect(confirmed.session_status).toBe("PAID");
      expect(confirmed.fill_tx_hash).toBe(VERIFIED_INTENT_FILL_TX);

      const paidSession = await sdk.checkout.sessions.retrieve(intentSession.id);
      expect(paidSession.status).toBe("PAID");

      const listAfter = await sdk.intents.list();
      expect(
        listAfter.intents.some(
          (i) =>
            i.id === relay.intent_id &&
            i.status === "FILLED" &&
            i.fill_tx_hash === VERIFIED_INTENT_FILL_TX,
        ),
      ).toBe(true);

      // Non-demo live merchant attempting sandbox_simulate: true MUST receive 403!
      const liveRegRes = await app.request("/v1/merchants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "treasury@eu-merchant.io",
          name: "EU Non-Custodial GmbH",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
          tosAccepted: true,
          prohibitedUseAttested: true,
        }),
      });
      expect(liveRegRes.status).toBe(201);
      const liveMerchant = (await liveRegRes.json()) as {
        credentials: { secret_key: string };
      };
      const liveSessRes = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${liveMerchant.credentials.secret_key}`,
        },
        body: JSON.stringify({
          amount: "50.00",
          currency: "EUR",
          success_url: "https://eu-merchant.io/ok",
          cancel_url: "https://eu-merchant.io/cancel",
        }),
      });
      const liveSess = (await liveSessRes.json()) as { id: string };
      const liveIntentQuoteRes = await app.request(
        `/v1/checkout/sessions/${liveSess.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "EURC",
            source_chain: "arbitrum-usdc",
          }),
        },
      );
      expect(liveIntentQuoteRes.status).toBe(200);
      const liveIntentBody = (await liveIntentQuoteRes.json()) as {
        native_fx_parity: boolean;
        cross_chain_relay: { intent_id: string };
      };
      expect(liveIntentBody.native_fx_parity).toBe(true);

      const liveSandboxAttempt = await app.request(
        `/v1/intents/${liveIntentBody.cross_chain_relay.intent_id}/confirm-fill`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fill_tx_hash: `0x${"aa".repeat(32)}`,
            sandbox_simulate: true,
          }),
        },
      );
      expect(liveSandboxAttempt.status).toBe(403);
    } finally {
      await db.end();
    }
  }, 30_000);

  it("enforces v5 AML Radar: zero-restart dynamic denylist, self-dealing wash-trade guard, velocity COMPLIANCE_HOLD + alert webhooks + review release, and SAR JSON export", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async () => false,
      });

      const sdk = new Zerohold(DEMO_MERCHANT_SECRET_KEY, {
        apiBaseUrl: "http://local.api",
        fetchImpl: ((input, init) => {
          const u = new URL(typeof input === "string" ? input : input.toString());
          return app.request(u.pathname + u.search, init);
        }) as typeof fetch,
      });

      // 0. Health advertises DYNAMIC_AML_DENYLIST & ANTI_STRUCTURING_RADAR
      const healthRes = await app.request("/health");
      const healthJson = (await healthRes.json()) as { capabilities: string[] };
      expect(healthJson.capabilities).toContain("DYNAMIC_AML_DENYLIST");
      expect(healthJson.capabilities).toContain("ANTI_STRUCTURING_RADAR");

      // 1. Zero-restart dynamic address blacklisting immediately blocks /quote-router & x402 (403),
      //    and DELETE /v1/compliance/denylist/:id immediately restores access!
      const DYNAMIC_SUSPECT = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
      const addedEntry = await sdk.compliance.denylist.add({
        address: DYNAMIC_SUSPECT,
        chain: "ANY",
        category: "RANSOMWARE",
        reason: "Zero-day exploit drainer cluster",
      });
      expect(addedEntry.id.startsWith("zh_dny_")).toBe(true);
      expect(addedEntry.scope).toBe("MERCHANT");

      const listDeny = await sdk.compliance.denylist.list();
      expect(listDeny.entries.some((e) => e.id === addedEntry.id)).toBe(true);

      const sess1 = await sdk.checkout.sessions.create({
        amount_usd: "120.00",
        description: "Dynamic Denylist Test",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });

      // Blocked on /quote-router (403, dynamic_denylist)
      const blockedQuote = await app.request(
        `/v1/checkout/sessions/${sess1.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "USDC",
            payer_address: DYNAMIC_SUSPECT,
          }),
        },
      );
      expect(blockedQuote.status).toBe(403);
      const blockedQuoteBody = (await blockedQuote.json()) as {
        error: { code: string };
      };
      expect(blockedQuoteBody.error.code).toBe("dynamic_denylist");

      // Blocked on x402 MCP endpoint (403) AND /v1/x402/verify (403)
      const chalRes = await app.request("/v1/demo/mcp-ai-inference");
      const chalBody = (await chalRes.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };
      const blockedX402 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: buildAgent402RequestHeaders({
          protocol: "x402-zerohold-v1",
          nonce: chalBody.error.challenge.nonce,
          chain: "base",
          payerAddress: DYNAMIC_SUSPECT,
          priceMicroUsd: chalBody.error.challenge.priceMicroUsd,
          txHashOrSignature: `0x${"11".repeat(32)}`,
          timestampUnix: Math.floor(Date.now() / 1000),
        }),
      });
      expect(blockedX402.status).toBe(403);

      const blockedX402Verify = await app.request("/v1/x402/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          "x-zerohold-terms-accept": "v1",
        },
        body: JSON.stringify({
          nonce: chalBody.error.challenge.nonce,
          chain: "base",
          payerAddress: DYNAMIC_SUSPECT,
          requiredMicroUsd: "5000",
          txHashOrSignature: `0x${"11".repeat(32)}`,
          merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        }),
      });
      expect(blockedX402Verify.status).toBe(403);

      // Remove dynamic denylist entry -> access is immediately restored without restart!
      const delRes = await sdk.compliance.denylist.remove(addedEntry.id);
      expect(delRes.ok).toBe(true);

      const restoredQuote = await app.request(
        `/v1/checkout/sessions/${sess1.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "USDC",
            payer_address: DYNAMIC_SUSPECT,
          }),
        },
      );
      expect(restoredQuote.status).toBe(200);

      const restoredX402 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: buildAgent402RequestHeaders({
          protocol: "x402-zerohold-v1",
          nonce: chalBody.error.challenge.nonce,
          chain: "base",
          payerAddress: DYNAMIC_SUSPECT,
          priceMicroUsd: chalBody.error.challenge.priceMicroUsd,
          txHashOrSignature: `0x${"12".repeat(32)}`,
          timestampUnix: Math.floor(Date.now() / 1000),
        }),
      });
      expect(restoredX402.status).toBe(200);

      // 2. Self-dealing wash-trade guard blocks merchant's own bound treasury wallet from paying its own checkout session!
      const OWN_MERCHANT_TREASURY = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
      const washCreateRes = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
        },
        body: JSON.stringify({
          amount_usd: "200.00",
          payer_address: OWN_MERCHANT_TREASURY,
          success_url: "http://localhost:3000/ok",
          cancel_url: "http://localhost:3000/cancel",
        }),
      });
      expect(washCreateRes.status).toBe(403);
      const washCreateBody = (await washCreateRes.json()) as {
        error: { code: string };
      };
      expect(washCreateBody.error.code).toBe("self_dealing_wash_trade");

      const sess2 = await sdk.checkout.sessions.create({
        amount_usd: "200.00",
        description: "Self-Dealing Quote Guard Test",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });
      const washQuoteRes = await app.request(
        `/v1/checkout/sessions/${sess2.id}/quote-router`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: "base",
            token_symbol: "USDC",
            payer_address: OWN_MERCHANT_TREASURY,
          }),
        },
      );
      expect(washQuoteRes.status).toBe(403);
      const washQuoteBody = (await washQuoteRes.json()) as {
        error: { code: string };
      };
      expect(washQuoteBody.error.code).toBe("self_dealing_wash_trade");

      // 3. Anti-structuring / velocity policy: max_single_tx_usd = $500.00 + alert_webhooks_enabled = true
      //    places a $600.00 passive Rail B transfer into COMPLIANCE_HOLD, emits checkout.session.compliance_hold
      //    while suppressing checkout.session.completed, then releases via APPROVE_RELEASE -> PAID,
      //    while confirming APPROVE_RELEASE on a sanctioned COMPLIANCE_QUARANTINED session is refused with 403!
      const updatedPolicy = await sdk.compliance.updatePolicy({
        max_single_tx_usd: "500.00",
        alert_webhooks_enabled: true,
      });
      expect(updatedPolicy.max_single_tx_usd).toBe("500.00");
      expect(updatedPolicy.alert_webhooks_enabled).toBe(true);

      const holdSession = await sdk.checkout.sessions.create({
        amount_usd: "600.00",
        description: "High-Value Rail B Transfer Pending Review",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });

      const lockDirectRes = await app.request(
        `/v1/checkout/sessions/${holdSession.id}/lock-direct`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chain: "base", token_symbol: "USDC" }),
        },
      );
      expect(lockDirectRes.status).toBe(200);

      const simHoldRes = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: holdSession.id,
          scenario: "INSTANT_FINALIZE",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      expect(simHoldRes.status).toBe(200);
      const simHoldBody = (await simHoldRes.json()) as { status: string };
      expect(simHoldBody.status).toBe("COMPLIANCE_HOLD");

      const holdWebhooks = await db.query<{ event_type: string; status: string }>(
        `SELECT event_type, status FROM webhook_events WHERE session_id = $1`,
        [holdSession.id],
      );
      expect(holdWebhooks.rows.map((r) => r.event_type)).toEqual([
        "checkout.session.compliance_hold",
      ]);

      // Verify risk-events endpoint surfaces both the risk events and the held session
      const riskFeed = await sdk.compliance.listRiskEvents();
      expect(
        riskFeed.risk_events.some(
          (e) =>
            e.session_id === holdSession.id &&
            e.rule_triggered === "SINGLE_TX_THRESHOLD" &&
            e.action_taken === "COMPLIANCE_HOLD",
        ),
      ).toBe(true);
      expect(
        riskFeed.held_sessions.some(
          (s) => s.id === holdSession.id && s.status === "COMPLIANCE_HOLD",
        ),
      ).toBe(true);

      // Sanctioned passive transfer -> COMPLIANCE_QUARANTINED -> CANNOT be force-released (403)!
      const sanctionedSess = await sdk.checkout.sessions.create({
        amount_usd: "100.00",
        description: "Sanctioned Rail B Transfer",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });
      await app.request(`/v1/checkout/sessions/${sanctionedSess.id}/lock-direct`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", token_symbol: "USDC" }),
      });
      const simSanctioned = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: sanctionedSess.id,
          scenario: "INSTANT_FINALIZE",
          payer_address: "0x098b716b8aaf21512996dc57eb0615e2383e2f96",
        }),
      });
      const simSanctionedBody = (await simSanctioned.json()) as { status: string };
      expect(simSanctionedBody.status).toBe("COMPLIANCE_QUARANTINED");

      const forbiddenRelease = await app.request(
        `/v1/compliance/sessions/${sanctionedSess.id}/review`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
          },
          body: JSON.stringify({
            action: "APPROVE_RELEASE",
            note: "Attempt to bypass sanctions",
          }),
        },
      );
      expect(forbiddenRelease.status).toBe(403);
      const forbiddenReleaseBody = (await forbiddenRelease.json()) as {
        error: { code: string };
      };
      expect(forbiddenReleaseBody.error.code).toBe("cannot_release_sanctioned_quarantine");

      // Approve & release the legitimate $600 COMPLIANCE_HOLD session -> transitions to PAID & dispatches checkout.session.completed!
      const approved = await sdk.compliance.reviewHeldSession(holdSession.id, {
        action: "APPROVE_RELEASE",
        note: "Verified enterprise invoice KYB",
      });
      expect(approved.ok).toBe(true);
      expect(approved.status).toBe("PAID");

      const postReleaseWebhooks = await db.query<{ event_type: string }>(
        `SELECT event_type FROM webhook_events WHERE session_id = $1 ORDER BY created_at ASC`,
        [holdSession.id],
      );
      expect(postReleaseWebhooks.rows.map((r) => r.event_type)).toEqual([
        "checkout.session.compliance_hold",
        "checkout.session.completed",
      ]);

      // 4. GET /v1/compliance/sar-export.json returns structured v5 SAR report
      const sarRes = await app.request("/v1/compliance/sar-export.json", {
        headers: { authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}` },
      });
      expect(sarRes.status).toBe(200);
      expect(sarRes.headers.get("content-disposition")).toContain("zerohold-sar-audit-");
      const sarJson = (await sarRes.json()) as {
        schema: string;
        generated_at: string;
        merchant: { id: string };
        policy: { max_single_tx_usd: string; alert_webhooks_enabled: boolean };
        quarantined_and_held_sessions: Array<{ id: string; status: string }>;
        risk_events: Array<{ rule_triggered: string }>;
        active_denylist: unknown[];
      };
      expect(sarJson.schema).toBe("zerohold.aml.sar.v5");
      expect(sarJson.merchant.id).toBe(DEMO_MERCHANT_ID);
      expect(sarJson.policy.max_single_tx_usd).toBe("500.00");
      expect(sarJson.policy.alert_webhooks_enabled).toBe(true);
      expect(
        sarJson.quarantined_and_held_sessions.some(
          (s) => s.id === sanctionedSess.id && s.status === "COMPLIANCE_QUARANTINED",
        ),
      ).toBe(true);
      expect(sarJson.risk_events.length).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(sarJson.active_denylist)).toBe(true);
    } finally {
      await db.end();
    }
  }, 30_000);

  it("supports v6 Commercial Production Suite: Email OTP + mandatory TOTP 2FA API Key Recovery, Self-Dogfooded SaaS Plan Upgrade & White-Label Checkout, Live FX Oracle, and Email Cryptographic Receipts", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    const issuedOtpByEmail = new Map<string, string>();
    const GROWTH_UPGRADE_TX = `0x${"99".repeat(32)}`;

    try {
      resetFxOracleCache();
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async () => false,
        onRecoveryCodeIssued: (email, code) => {
          issuedOtpByEmail.set(email.toLowerCase(), code);
        },
        fxFetchImpl: (async () =>
          new Response(
            JSON.stringify({
              rates: {
                USD: 1,
                EUR: 0.9090909, // ~1.100000 USD per EUR
                GBP: 0.78125,   // 1.280000 USD per GBP
                JPY: 150,
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          )) as typeof fetch,
        onchainTransferVerifier: async ({ txHash, minRawAmount }) => {
          const match =
            txHash.toLowerCase() === GROWTH_UPGRADE_TX && minRawAmount === 99_000_000n;
          return {
            verified: match,
            actualRawAmount: match ? 99_000_000n : 0n,
            payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
          };
        },
      });

      // 0. Health advertises all four v6 commercial capabilities
      const healthRes = await app.request("/health");
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as { capabilities: string[] };
      expect(healthBody.capabilities).toContain("LIVE_FX_ORACLE");
      expect(healthBody.capabilities).toContain("SAAS_PLAN_BILLING");
      expect(healthBody.capabilities).toContain("EMAIL_2FA_KEY_RECOVERY");
      expect(healthBody.capabilities).toContain("OPS_SENTINEL_ALERTS");

      // 1. Register a live merchant (STARTER plan) & activate TOTP 2FA
      const regRes = await app.request("/v1/merchants/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ops@whitelabel-saas.io",
          name: "WhiteLabel SaaS Inc",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
          tosAccepted: true,
          prohibitedUseAttested: true,
        }),
      });
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as {
        merchant: { id: string; email: string };
        credentials: { secret_key: string; publishable_key: string };
      };
      const originalSecretKey = regJson.credentials.secret_key;

      const setupTotpRes = await app.request("/v1/merchants/totp/setup", {
        method: "POST",
        headers: { authorization: `Bearer ${originalSecretKey}` },
      });
      expect(setupTotpRes.status).toBe(200);
      const { secret_base32 } = (await setupTotpRes.json()) as { secret_base32: string };
      const nowSec = Math.floor(Date.now() / 1000);
      const setupCode = computeTotpCode(secret_base32, nowSec - 30);
      const recoveryTotpCode = computeTotpCode(secret_base32, nowSec);

      const verifyTotpRes = await app.request("/v1/merchants/totp/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${originalSecretKey}`,
        },
        body: JSON.stringify({ code: setupCode }),
      });
      expect(verifyTotpRes.status).toBe(200);

      // 2. Email OTP + Mandatory TOTP 2FA Self-Serve API Key Recovery
      // Unknown email returns generic { ok: true } without leaking user existence
      const unknownRecRes = await app.request("/v1/merchants/recovery/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "nobody@nonexistent.example" }),
      });
      expect(unknownRecRes.status).toBe(200);
      const unknownRecBody = (await unknownRecRes.json()) as Record<string, unknown>;
      expect(unknownRecBody.ok).toBe(true);
      expect(unknownRecBody.totp_required).toBeUndefined();

      // Known merchant email issues 6-digit OTP via mailer/hook without leaking OTP in HTTP JSON
      const reqRecRes = await app.request("/v1/merchants/recovery/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "ops@whitelabel-saas.io" }),
      });
      expect(reqRecRes.status).toBe(200);
      const reqRecBody = (await reqRecRes.json()) as {
        ok: boolean;
        totp_required: boolean;
        delivery_provider: string;
        otp?: string;
        code?: string;
      };
      expect(reqRecBody.ok).toBe(true);
      expect(reqRecBody.totp_required).toBe(true);
      expect(reqRecBody.otp).toBeUndefined();
      expect(reqRecBody.code).toBeUndefined();

      const issuedOtp = issuedOtpByEmail.get("ops@whitelabel-saas.io");
      expect(issuedOtp).toMatch(/^\d{6}$/);

      // Wrong OTP increments attempts & fails with 401
      const wrongOtpValue = issuedOtp === "000000" ? "999999" : "000000";
      const wrongOtpRes = await app.request("/v1/merchants/recovery/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ops@whitelabel-saas.io",
          email_otp: wrongOtpValue,
        }),
      });
      expect(wrongOtpRes.status).toBe(401);

      // Valid Email OTP WITHOUT TOTP MUST fail with 403 when 2FA is active!
      const missingTotpRecRes = await app.request("/v1/merchants/recovery/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ops@whitelabel-saas.io",
          email_otp: issuedOtp,
        }),
      });
      expect(missingTotpRecRes.status).toBe(403);
      const missingTotpBody = (await missingTotpRecRes.json()) as { error: { code: string } };
      expect(missingTotpBody.error.code).toBe("totp_required");

      // Valid Email OTP + Valid TOTP rotates API keys & issues fresh HttpOnly session cookie!
      const confirmRecRes = await app.request("/v1/merchants/recovery/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ops@whitelabel-saas.io",
          email_otp: issuedOtp,
          totp_code: recoveryTotpCode,
        }),
      });
      expect(confirmRecRes.status).toBe(200);
      expect(confirmRecRes.headers.get("set-cookie")).toContain("zerohold_session=");
      const confirmRecBody = (await confirmRecRes.json()) as {
        merchant: { id: string; email: string };
        credentials: { publishable_key: string; secret_key: string };
      };
      expect(confirmRecBody.merchant.id).toBe(regJson.merchant.id);
      expect(confirmRecBody.credentials.secret_key.startsWith("zh_mk_live_")).toBe(true);
      expect(confirmRecBody.credentials.secret_key).not.toBe(originalSecretKey);

      const recoveredSecretKey = confirmRecBody.credentials.secret_key;

      // Old secret key is revoked (401); newly recovered secret key works immediately (200)!
      const oldKeyCheck = await app.request("/v1/merchants/me", {
        headers: { authorization: `Bearer ${originalSecretKey}` },
      });
      expect(oldKeyCheck.status).toBe(401);

      const newKeyCheck = await app.request("/v1/merchants/me", {
        headers: { authorization: `Bearer ${recoveredSecretKey}` },
      });
      expect(newKeyCheck.status).toBe(200);
      const meBeforeUpgrade = (await newKeyCheck.json()) as {
        merchant: { plan_tier: string; whitelabel_enabled: boolean };
      };
      expect(meBeforeUpgrade.merchant.plan_tier).toBe("STARTER");
      expect(meBeforeUpgrade.merchant.whitelabel_enabled).toBe(false);

      // Replaying consumed recovery OTP fails (401)
      const replayOtpRes = await app.request("/v1/merchants/recovery/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ops@whitelabel-saas.io",
          email_otp: issuedOtp,
          totp_code: recoveryTotpCode,
        }),
      });
      expect(replayOtpRes.status).toBe(401);

      // 3. Self-Dogfooded SaaS Plan Billing & White-Label Checkout Studio
      const plansRes = await app.request("/v1/billing/plans", {
        headers: { authorization: `Bearer ${recoveredSecretKey}` },
      });
      expect(plansRes.status).toBe(200);
      const plansBody = (await plansRes.json()) as {
        plan_tier: string;
        whitelabel_enabled: boolean;
        treasury_wallet: string;
        plans: Array<{ tier: string; price_usd: string }>;
      };
      expect(plansBody.plan_tier).toBe("STARTER");
      expect(plansBody.whitelabel_enabled).toBe(false);
      expect(plansBody.treasury_wallet.startsWith("0x")).toBe(true);
      expect(plansBody.plans.map((p) => p.tier)).toEqual(["STARTER", "GROWTH", "ENTERPRISE"]);

      // STARTER merchant attempting White-Label Checkout branding MUST be rejected with 402!
      const starterBrandingRes = await app.request("/v1/merchants/branding", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          whitelabel_enabled: true,
          brand_accent_color: "#059669",
        }),
      });
      expect(starterBrandingRes.status).toBe(402);
      const starterBrandingErr = (await starterBrandingRes.json()) as { error: { code: string } };
      expect(starterBrandingErr.error.code).toBe("growth_plan_required");

      // Real live merchant attempting sandbox_simulate: true on /v1/billing/upgrade MUST be rejected with 403!
      const liveSandboxUpgradeAttempt = await app.request("/v1/billing/upgrade", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          target_plan: "GROWTH",
          sandbox_simulate: true,
        }),
      });
      expect(liveSandboxUpgradeAttempt.status).toBe(403);

      // Upgrade to GROWTH via verified $99.00 USDC on-chain transaction
      const upgradeRes = await app.request("/v1/billing/upgrade", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          target_plan: "GROWTH",
          chain: "base",
          tx_hash: GROWTH_UPGRADE_TX,
        }),
      });
      expect(upgradeRes.status).toBe(200);
      const upgradeBody = (await upgradeRes.json()) as {
        ok: boolean;
        plan_tier: string;
        plan_expires_at: string;
        whitelabel_enabled: boolean;
      };
      expect(upgradeBody.ok).toBe(true);
      expect(upgradeBody.plan_tier).toBe("GROWTH");
      expect(upgradeBody.whitelabel_enabled).toBe(true);
      expect(Boolean(upgradeBody.plan_expires_at)).toBe(true);

      // Replaying the exact same upgrade tx_hash MUST fail with 409!
      const replayUpgradeRes = await app.request("/v1/billing/upgrade", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          target_plan: "GROWTH",
          chain: "base",
          tx_hash: GROWTH_UPGRADE_TX,
        }),
      });
      expect(replayUpgradeRes.status).toBe(409);

      // Invalid hex color or non-https logo URL rejected (400)
      const badLogoRes = await app.request("/v1/merchants/branding", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          whitelabel_enabled: true,
          brand_accent_color: "#059669",
          brand_logo_url: "http://insecure.example/logo.png",
        }),
      });
      expect(badLogoRes.status).toBe(400);

      // Save custom White-Label Checkout branding (#059669 + https logo)
      const brandingRes = await app.request("/v1/merchants/branding", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          whitelabel_enabled: true,
          brand_accent_color: "#059669",
          brand_logo_url: "https://whitelabel-saas.io/logo.svg",
        }),
      });
      expect(brandingRes.status).toBe(200);
      const brandingBody = (await brandingRes.json()) as {
        whitelabel_enabled: boolean;
        brand_accent_color: string;
        brand_logo_url: string;
      };
      expect(brandingBody.whitelabel_enabled).toBe(true);
      expect(brandingBody.brand_accent_color).toBe("#059669");
      expect(brandingBody.brand_logo_url).toBe("https://whitelabel-saas.io/logo.svg");

      // Create checkout session for upgraded GROWTH merchant & verify white-label metadata on GET /v1/checkout/sessions/:id
      const wlSessRes = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${recoveredSecretKey}`,
        },
        body: JSON.stringify({
          amount_usd: "249.00",
          description: "White-Label Pro Annual",
          success_url: "https://whitelabel-saas.io/paid",
          cancel_url: "https://whitelabel-saas.io/cancel",
        }),
      });
      expect(wlSessRes.status).toBe(201);
      const wlSess = (await wlSessRes.json()) as { id: string };

      const wlDetailRes = await app.request(`/v1/checkout/sessions/${wlSess.id}`);
      expect(wlDetailRes.status).toBe(200);
      const wlDetail = (await wlDetailRes.json()) as {
        merchant: {
          whitelabel_enabled: boolean;
          brand_accent_color: string | null;
          brand_logo_url: string | null;
        };
      };
      expect(wlDetail.merchant.whitelabel_enabled).toBe(true);
      expect(wlDetail.merchant.brand_accent_color).toBe("#059669");
      expect(wlDetail.merchant.brand_logo_url).toBe("https://whitelabel-saas.io/logo.svg");

      // 4. Live Commercial FX Oracle Refresh & Live EUR Presentment Quote
      const fxRefreshRes = await app.request("/v1/fx/refresh", {
        method: "POST",
        headers: { authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}` },
      });
      expect(fxRefreshRes.status).toBe(200);
      const fxRefreshBody = (await fxRefreshRes.json()) as { fx_source: string };
      expect(fxRefreshBody.fx_source).toBe("LIVE_FEED");

      const currRes = await app.request("/v1/currencies");
      expect(currRes.status).toBe(200);
      const currBody = (await currRes.json()) as {
        fx_source: string;
        currencies: Array<{ code: string; reference_fx_micro_usd: string }>;
      };
      expect(currBody.fx_source).toBe("LIVE_FEED");
      const liveEur = currBody.currencies.find((c) => c.code === "EUR");
      expect(liveEur?.reference_fx_micro_usd).toBe("1100000");

      // 5. Email Cryptographic Settlement Receipt (409 before finality -> 200 after finality)
      const liveEurSessRes = await app.request("/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${DEMO_MERCHANT_SECRET_KEY}`,
        },
        body: JSON.stringify({
          amount: "100.00",
          currency: "EUR",
          customer_email: "buyer@enterprise.eu",
          invoice_number: "INV-V6-8801",
          description: "Live FX Enterprise Seat",
          success_url: "http://localhost:3000/ok",
          cancel_url: "http://localhost:3000/cancel",
        }),
      });
      expect(liveEurSessRes.status).toBe(201);
      const liveEurSess = (await liveEurSessRes.json()) as { id: string; amount_usd: string };
      expect(liveEurSess.amount_usd).toBe("110.00");

      const sendBeforePaid = await app.request(
        `/v1/checkout/sessions/${liveEurSess.id}/send-receipt`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "cfo@enterprise.eu" }),
        },
      );
      expect(sendBeforePaid.status).toBe(409);

      await app.request(`/v1/checkout/sessions/${liveEurSess.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: "base",
          token_symbol: "USDC",
          payer_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        }),
      });
      const simFinalizeRes = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: liveEurSess.id, scenario: "INSTANT_FINALIZE" }),
      });
      expect(simFinalizeRes.status).toBe(200);

      const sendReceiptRes = await app.request(
        `/v1/checkout/sessions/${liveEurSess.id}/send-receipt`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "cfo@enterprise.eu" }),
        },
      );
      expect(sendReceiptRes.status).toBe(200);
      const sendReceiptBody = (await sendReceiptRes.json()) as {
        ok: boolean;
        email: string;
        receipt_id: string;
        verified: boolean;
        delivery_provider: string;
      };
      expect(sendReceiptBody.ok).toBe(true);
      expect(sendReceiptBody.email).toBe("cfo@enterprise.eu");
      expect(sendReceiptBody.receipt_id.startsWith("zh_rcpt_")).toBe(true);
      expect(sendReceiptBody.verified).toBe(true);
      expect(sendReceiptBody.delivery_provider).toBe("DRY_RUN_LOG");
    } finally {
      resetFxOracleCache();
      await db.end();
    }
  }, 30_000);
});
