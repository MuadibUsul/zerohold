import { describe, expect, it } from "vitest";
import Zerohold, {
  buildAgent402RequestHeaders,
  signZeroholdWebhook,
  verifyZeroholdWebhook,
  withZerohold402,
} from "./index.js";
import { fromLegacyLineItems } from "./compat.js";

describe("@zerohold/sdk zh_ native client, compat adapter, HMAC webhooks & HTTP 402 guardrails", () => {
  it("signs and verifies full-key zh_whsec_ HMAC-SHA256 webhooks with replay protection", () => {
    const body = JSON.stringify({
      id: "zh_evt_live_001",
      object: "event",
      type: "checkout.session.completed",
      data: { object: { id: "zh_cs_live_001" } },
    });
    const secret = "zh_whsec_unit_test_secret_2026";
    const now = Math.floor(Date.now() / 1000);
    const sig = signZeroholdWebhook(body, secret, now);

    expect(verifyZeroholdWebhook(body, sig, secret, 300)).toBe(true);
    expect(verifyZeroholdWebhook(body + " ", sig, secret, 300)).toBe(false);

    const oldSig = signZeroholdWebhook(body, secret, now - 600);
    expect(verifyZeroholdWebhook(body, oldSig, secret, 300)).toBe(false);
  });

  it("enforces zh_mk_ key prefix on Zerohold client and isolates legacy line_items mapping in @zerohold/sdk/compat", async () => {
    expect(() => new Zerohold("invalid_key_123")).toThrow("zh_mk_");

    let capturedBody: Record<string, unknown> = {};
    let capturedTermsHeader = "";
    const zerohold = new Zerohold("zh_mk_live_test_12345", {
      apiBaseUrl: "http://mock.zerohold.local",
      fetchImpl: (async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        const h = init?.headers as Record<string, string>;
        capturedTermsHeader = h["x-zerohold-terms-accept"] ?? "";
        return new Response(
          JSON.stringify({
            id: "zh_cs_live_compat_01",
            object: "checkout.session",
            url: "http://localhost:3001/c/zh_cs_live_compat_01",
            status: "OPEN",
            amount_usd: "149.00",
            amount_usd_micro: "149000000",
          }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const mapped = fromLegacyLineItems({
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

    const session = await zerohold.checkout.sessions.create(mapped);
    expect(session.id).toBe("zh_cs_live_compat_01");
    expect(capturedBody.amount_usd).toBe("149.00");
    expect(capturedBody.description).toBe("Acme Cloud Pro Plan");
    expect(capturedTermsHeader).toBe("v1");
  });

  it("enforces HTTP 451 Geo-IP, ToS Link & X-Zerohold-Terms-Accept: v1, 403 pre-proof payer screening, and anti-replay in withZerohold402", async () => {
    expect(() =>
      withZerohold402({
        priceUsd: 0.005,
        chain: "base",
        merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      }),
    ).toThrow("Fail-closed");

    const SANCTIONED_AGENT = "0x098b716b8aaf21512996dc57eb0615e2383e2f96";
    const protectedEndpoint = withZerohold402({
      priceUsd: 0.005,
      chain: "base",
      merchantWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      screenPayer: async (payer) => ({
        allowed: payer.toLowerCase() !== SANCTIONED_AGENT,
        reason: "Sanctioned AI agent wallet",
      }),
      verifyReceipt: async (receipt) => receipt.txHashOrSignature === "0xdeadbeef01",
    })(async (_req, payment) => {
      return new Response(
        JSON.stringify({ result: "MCP Tool Output", paidBy: payment.payerAddress }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    // 1. Geo-restricted jurisdiction -> HTTP 451
    const res451 = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", {
        headers: { "CF-IPCountry": "CN" },
      }),
    );
    expect(res451.status).toBe(451);

    // 2. Unauthenticated AI Agent request -> HTTP 402 + Link rel="terms-of-service"
    const res402 = await protectedEndpoint(new Request("http://localhost/api/mcp/search"));
    expect(res402.status).toBe(402);
    expect(res402.headers.get("link")).toContain('rel="terms-of-service"');
    const body402 = (await res402.json()) as {
      error: { challenge: { nonce: string; priceMicroUsd: string } };
    };

    const validPayload = {
      protocol: "x402-zerohold-v1" as const,
      nonce: body402.error.challenge.nonce,
      chain: "base" as const,
      payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      priceMicroUsd: "5000",
      txHashOrSignature: "0xdeadbeef01",
      timestampUnix: Math.floor(Date.now() / 1000),
    };
    const headersWithTerms = buildAgent402RequestHeaders(validPayload);

    // 3. Missing X-Zerohold-Terms-Accept -> 403 Forbidden
    const resNoTerms = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", {
        headers: { "x-zerohold-402-payment": headersWithTerms["x-zerohold-402-payment"]! },
      }),
    );
    expect(resNoTerms.status).toBe(403);

    // 4. Sanctioned AI agent payer screened BEFORE proof validation -> 403 Forbidden
    const taintedHeaders = buildAgent402RequestHeaders({
      ...validPayload,
      payerAddress: SANCTIONED_AGENT,
    });
    const resSanctioned = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", { headers: taintedHeaders }),
    );
    expect(resSanctioned.status).toBe(403);

    // 5. Valid agent with Terms acceptance + clean wallet + verified tx -> 200 OK
    const res200 = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", { headers: headersWithTerms }),
    );
    expect(res200.status).toBe(200);

    // 6. Replaying same nonce -> 402
    const resReplay = await protectedEndpoint(
      new Request("http://localhost/api/mcp/search", { headers: headersWithTerms }),
    );
    expect(resReplay.status).toBe(402);
  });
});
