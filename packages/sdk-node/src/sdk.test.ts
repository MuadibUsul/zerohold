import { describe, expect, it } from "vitest";
import Zerohold, {
  encodeAgent402PaymentHeader,
  signZeroholdWebhook,
  verifyZeroholdWebhook,
  withZerohold402,
} from "./index.js";

describe("@zerohold/sdk Stripe-compatible client, HMAC webhooks & HTTP 402 AI middleware", () => {
  it("signs and verifies Stripe-compatible t=...,v1=... HMAC-SHA256 webhooks with replay protection", () => {
    const body = JSON.stringify({
      id: "evt_live_001",
      object: "event",
      type: "checkout.session.completed",
      data: { object: { id: "cs_live_001" } },
    });
    const secret = "whsec_unit_test_secret";
    const now = Math.floor(Date.now() / 1000);
    const sig = signZeroholdWebhook(body, secret, now);

    expect(verifyZeroholdWebhook(body, sig, secret, 300)).toBe(true);
    expect(verifyZeroholdWebhook(body + " ", sig, secret, 300)).toBe(false);

    // Expired timestamp (> 300s) MUST fail
    const oldSig = signZeroholdWebhook(body, secret, now - 600);
    expect(verifyZeroholdWebhook(body, oldSig, secret, 300)).toBe(false);
  });

  it("supports 1:1 stripe-node line_items migration in zerohold.checkout.sessions.create", async () => {
    let capturedBody: Record<string, unknown> = {};
    const zerohold = new Zerohold("sk_live_test_12345", {
      apiBaseUrl: "http://mock.zerohold.local",
      fetchImpl: (async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            id: "cs_live_stripe_compat",
            object: "checkout.session",
            url: "http://localhost:3001/c/cs_live_stripe_compat",
            status: "OPEN",
            amount_usd: "149.00",
            amount_usd_micro: "149000000",
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const session = await zerohold.checkout.sessions.create({
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: "Acme Cloud Pro Plan" },
            unit_amount: 14900,
          },
          quantity: 1,
        },
      ],
      success_url: "https://acme.example/billing?ok=1",
      cancel_url: "https://acme.example/billing",
    });

    expect(session.id).toBe("cs_live_stripe_compat");
    expect(capturedBody.amount_usd).toBe("149.00");
    expect(capturedBody.description).toBe("Acme Cloud Pro Plan");
  });

  it("enforces HTTP 402 Payment Required challenge, passes valid AI Agent proof, and blocks nonce replay", async () => {
    const protectedEndpoint = withZerohold402({
      priceUsd: 0.005,
      chain: "base",
      merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    })(async (_req, payment) => {
      return new Response(
        JSON.stringify({ result: "MCP Tool Output", paidBy: payment.payerAddress }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    // 1. Unauthenticated AI Agent request -> HTTP 402 + X-Zerohold-402-Challenge
    const res402 = await protectedEndpoint(new Request("http://localhost/api/mcp/search"));
    expect(res402.status).toBe(402);
    const body402 = (await res402.json()) as {
      error: { challenge: { nonce: string; priceMicroUsd: string } };
    };
    expect(body402.error.challenge.priceMicroUsd).toBe("5000");

    // 2. Agent settles $0.005 USDC on Base and retries with X-Zerohold-402-Payment header -> 200 OK
    const headerVal = encodeAgent402PaymentHeader({
      protocol: "x402-zerohold-v1",
      nonce: body402.error.challenge.nonce,
      chain: "base",
      payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      priceMicroUsd: "5000",
      txHashOrSignature: "0xdeadbeef01",
      timestampUnix: Math.floor(Date.now() / 1000),
    });

    const res200 = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", {
        headers: { "x-zerohold-402-payment": headerVal },
      }),
    );
    expect(res200.status).toBe(200);

    // 3. Replaying the exact same nonce MUST return HTTP 402
    const resReplay = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", {
        headers: { "x-zerohold-402-payment": headerVal },
      }),
    );
    expect(resReplay.status).toBe(402);
  });
});
