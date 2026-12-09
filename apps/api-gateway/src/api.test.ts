import { describe, expect, it } from "vitest";
import { computeTotpCode } from "@zerohold/core-ledger";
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
});
