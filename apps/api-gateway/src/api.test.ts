import { describe, expect, it } from "vitest";
import {
  createDbPool,
  DEMO_MERCHANT_SECRET_KEY,
  runMigrations,
  seedDemoMerchant,
  seedSupportedTokens,
} from "@zerohold/db";
import Zerohold, { encodeAgent402PaymentHeader } from "@zerohold/sdk";
import { createApiApp } from "./index.js";

describe("@zerohold/api-gateway end-to-end financial & security flows", () => {
  it("completes 60s zero-KYB onboarding, blocks private keys & OFAC wallets, enforces 2FA wallet lock, settles sessions & activates Acme Cloud plan", async () => {
    const db = createDbPool({ databaseUrl: "memory://" });
    try {
      await runMigrations(db);
      await seedSupportedTokens(db);
      await seedDemoMerchant(db);

      const DYNAMIC_ORACLE_SANCTIONED = "0x2222222222222222222222222222222222222222";
      let simulateOracleDown = false;

      const app = createApiApp(db, {
        checkoutBaseUrl: "http://localhost:3001",
        oracleReader: async (addr) => {
          if (simulateOracleDown) {
            throw new Error("Simulated RPC upstream outage");
          }
          return addr.toLowerCase() === DYNAMIC_ORACLE_SANCTIONED.toLowerCase();
        },
      });

      // 1. 60s zero-KYB registration
      const regRes = await app.request("/v1/merchants/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "founder@cursor-plugin.dev",
          name: "Cursor MCP Cloud",
          evmWalletAddress: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        }),
      });
      expect(regRes.status).toBe(201);
      const regBody = (await regRes.json()) as {
        credentials: { secret_key: string; publishable_key: string };
      };
      expect(regBody.credentials.secret_key.startsWith("sk_live_")).toBe(true);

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

      // 3. TOTP 2FA setup & wallet address tamper lock
      const setupTotp = await app.request("/v1/merchants/totp/setup", {
        method: "POST",
        headers: { authorization: `Bearer ${regBody.credentials.secret_key}` },
      });
      const totpData = (await setupTotp.json()) as { current_code_for_testing: string };

      const verifyTotp = await app.request("/v1/merchants/totp/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({ code: totpData.current_code_for_testing }),
      });
      expect(verifyTotp.status).toBe(200);

      // Wallet update WITHOUT totp_code MUST fail with 403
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

      // Wallet update WITH valid totp_code succeeds
      const allowedWalletUpdate = await app.request("/v1/merchants/wallets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regBody.credentials.secret_key}`,
        },
        body: JSON.stringify({
          chain: "base",
          address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          totp_code: totpData.current_code_for_testing,
        }),
      });
      expect(allowedWalletUpdate.status).toBe(200);

      // 4. Create Acme Cloud Scale ($599) session via @zerohold/sdk, screen OFAC, settle, & verify webhook plan activation!
      const sdk = new Zerohold(DEMO_MERCHANT_SECRET_KEY, {
        apiBaseUrl: "http://local.api",
        fetchImpl: ((input, init) => {
          const u = new URL(typeof input === "string" ? input : input.toString());
          return app.request(u.pathname + u.search, init);
        }) as typeof fetch,
      });

      const session = await sdk.checkout.sessions.create({
        amount_usd: "599.00",
        client_reference_id: "sandbox_user_007",
        description: "Acme Cloud Scale Plan",
        metadata: { plan: "scale" },
        success_url: "http://localhost:3000/demo/saas-billing?paid=1",
        cancel_url: "http://localhost:3000/demo/saas-billing",
      });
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

      // Dynamically oracle-flagged address (not in static cache) MUST ALSO be rejected (403)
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

      // Fail-closed: When oracle RPC is unavailable, quote signing MUST pause with 503 (never fail-open!)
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

      // Clean address gets EIP-712 quote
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

      // Simulate on-chain settlement -> PAID -> Webhook signed & delivered -> Acme Cloud plan = "scale"!
      const simRes = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: session.id, scenario: "INSTANT_FINALIZE" }),
      });
      expect(simRes.status).toBe(200);

      const apStateRes = await app.request("/v1/demo/saas-state");
      const apState = (await apStateRes.json()) as { planId: string; webhookVerified: boolean };
      expect(apState.planId).toBe("scale");
      expect(apState.webhookVerified).toBe(true);

      // 5. Phase 4 AI Agent x402 MCP endpoint roundtrip
      const c402 = await app.request("/v1/demo/mcp-ai-inference");
      expect(c402.status).toBe(402);
      const challengeJson = (await c402.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };

      const paymentProof = encodeAgent402PaymentHeader({
        protocol: "x402-zerohold-v1",
        nonce: challengeJson.error.challenge.nonce,
        chain: "base",
        payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        priceMicroUsd: challengeJson.error.challenge.priceMicroUsd,
        txHashOrSignature: "0x402settledtx",
        timestampUnix: Math.floor(Date.now() / 1000),
      });
      const c200 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: { "x-zerohold-402-payment": paymentProof },
      });
      expect(c200.status).toBe(200);

      // Sanctioned x402 AI agent wallet MUST be rejected!
      const c402b = await app.request("/v1/demo/mcp-ai-inference");
      const chalB = (await c402b.json()) as {
        error: { challenge: { nonce: string; priceMicroUsd: string } };
      };
      const taintedProof = encodeAgent402PaymentHeader({
        protocol: "x402-zerohold-v1",
        nonce: chalB.error.challenge.nonce,
        chain: "base",
        payerAddress: DYNAMIC_ORACLE_SANCTIONED,
        priceMicroUsd: chalB.error.challenge.priceMicroUsd,
        txHashOrSignature: "0x402taintedtx",
        timestampUnix: Math.floor(Date.now() / 1000),
      });
      const cBlocked402 = await app.request("/v1/demo/mcp-ai-inference", {
        headers: { "x-zerohold-402-payment": taintedProof },
      });
      expect(cBlocked402.status).toBe(402);

      // 6. Passive rail (Solana / Direct CEX Transfer) from sanctioned payer lands in COMPLIANCE_HOLD
      const solSession = await sdk.checkout.sessions.create({
        amount_usd: "149.00",
        client_reference_id: "sol_hold_test",
        description: "Solana Compliance Hold Test",
        success_url: "http://localhost:3000/ok",
        cancel_url: "http://localhost:3000/cancel",
      });
      const solQuote = await app.request(`/v1/checkout/sessions/${solSession.id}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "solana", token_symbol: "USDC" }),
      });
      expect(solQuote.status).toBe(200);

      const solTaintedSim = await app.request("/v1/demo/simulate-onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: solSession.id,
          scenario: "INSTANT_FINALIZE",
          payer_address: "5C4hrfjw9DjXZTzV3MwzrrAr9P1MJhSrvWGWqi1eSuyP", // Sanctioned Solana address
        }),
      });
      expect(solTaintedSim.status).toBe(200);
      const solSimBody = (await solTaintedSim.json()) as { status: string };
      expect(solSimBody.status).toBe("COMPLIANCE_HOLD");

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
  });
});
