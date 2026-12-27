# `@zerohold/sdk` — Official Node.js & Edge SDK

Official zero-dependency TypeScript/ESM SDK for **Zerohold** — the Global Non-Custodial Stablecoin Clearing Network (`USDC`, `USDT`, `USDT0`, and 1:1 native `EURC` across Base, Solana, Arbitrum, Polygon, and BNB Chain).

- **0% Protocol Custody**: Settlements route directly from payer wallets into your bound self-custody cold wallet or Safe multisig (`SAAS_DIRECT` 0 bps on-chain fee default).
- **10-Currency Presentment & 1:1 `EURC` Parity**: Price in `USD`, `EUR`, `GBP`, `SGD`, `JPY`, `HKD`, `CAD`, `AUD`, `CHF`, or `AED` with zero-float `BigInt` FX locking.
- **Enterprise Reliability & Security**: Native `Idempotency-Key` replay safety, timing-safe HMAC-SHA256 webhooks (`zh_whsec_`), 5-layer Radar AML APIs, `ERC-7683` cross-chain intent confirmation, and sub-2ms `x402` AI Agent Session Passes.

## Installation

```bash
npm install @zerohold/sdk
# or
pnpm add @zerohold/sdk
```

Requires **Node.js >= 18.0.0** (or any Web Fetch-compatible Edge runtime such as Cloudflare Workers, Vercel Edge, or Deno).

---

## 1. Multi-Currency Checkout + `Idempotency-Key`

```ts
import Zerohold from "@zerohold/sdk";

const zerohold = new Zerohold(process.env.ZEROHOLD_SECRET_KEY!, {
  apiBaseUrl: "https://api.zeroholdpay.com",
});

// Create an idempotent EUR checkout session (settles 1:1 in official Circle EURC on Base or Solana with 0.00% FX spread)
const session = await zerohold.checkout.sessions.create(
  {
    amount: "100.00",
    currency: "EUR",
    preferred_chain: "base",
    preferred_token: "EURC",
    invoice_number: "INV-2026-0042",
    client_reference_id: "order_98412",
    customer_email: "treasury@customer.example",
    description: "Acme Cloud Growth Annual Seat",
    success_url: "https://app.example.com/billing?status=paid",
    cancel_url: "https://app.example.com/billing",
    metadata: { workspace_id: "ws_42" },
  },
  {
    idempotencyKey: "order_98412_attempt_1",
  },
);

console.log(session.id, session.url);
// => zh_cs_live_... https://checkout.zeroholdpay.com/c/zh_cs_live_...
```

> **Migrating from legacy `line_items` structures?** Use the isolated compatibility helper:
> ```ts
> import { fromLegacyLineItems } from "@zerohold/sdk/compat";
> ```

---

## 2. Webhook HMAC-SHA256 Verification (`zh_whsec_`)

Always pass the **raw unparsed request body** to `zerohold.webhooks.constructEvent` (or standalone `constructZeroholdWebhookEvent` / `verifyZeroholdWebhook`) to enforce constant-time HMAC-SHA256 verification and 300-second replay protection:

```ts
import { constructZeroholdWebhookEvent } from "@zerohold/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("zerohold-signature") ?? "";

  const event = constructZeroholdWebhookEvent(
    rawBody,
    signature,
    process.env.ZEROHOLD_WEBHOOK_SECRET!, // zh_whsec_...
  );

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // Fulfill order after finalized on-chain confirmation & AML clearance
  }

  return new Response(JSON.stringify({ received: true }), { status: 200 });
}
```

---

## 3. Sub-2ms `withZerohold402` AI Agent & MCP Micropayments

Gate any Web `Request -> Response` handler (Next.js App Router, Hono, Cloudflare Workers, MCP HTTP servers) behind non-custodial HTTP `402 Payment Required` challenges and zero-gas `zh_x402_pass_` Session Passes:

```ts
import { withZerohold402, buildAgent402SessionHeaders } from "@zerohold/sdk";

// Server: protect an AI/MCP endpoint at $0.005 per call
export const POST = withZerohold402({
  priceUsd: 0.005,
  chain: "base",
  merchantWallet: "0xYourSelfCustodySafeAddress",
  apiKey: process.env.ZEROHOLD_SECRET_KEY!,
  apiBaseUrl: "https://api.zeroholdpay.com",
})(async (req, payment) => {
  return Response.json({
    ok: true,
    payer: payment.payerAddress,
    data: "Metered MCP tool output",
  });
});

// AI Agent Client: attach pre-funded Session Pass (clears in < 2ms with zero per-call L2 gas)
const res = await fetch("https://mcp.example.com/api/search", {
  method: "POST",
  headers: buildAgent402SessionHeaders("zh_x402_pass_..."),
});
```

---

## 4. `ERC-7683` Cross-Chain Intents (`/v1/intents`)

Track and confirm non-custodial solver fills (Across SpokePool v3 / Relay Depository) settling external-chain liquidity directly into your destination wallet:

```ts
const { intents } = await zerohold.intents.list();

const filled = await zerohold.intents.confirmFill("zh_intent_01ab23cd45ef6789", {
  fill_tx_hash: "0x...",
  origin_tx_hash: "0x...",
  solver_address: "0x...",
});
```

---

## 5. 5-Layer Radar AML & Zero-Restart Denylist APIs

Manage instant merchant-scoped wallet blacklists, velocity/anti-structuring thresholds, and `COMPLIANCE_HOLD` officer reviews programmatically:

```ts
// 1. Add a high-risk EVM or Solana address to the zero-restart dynamic denylist
await zerohold.compliance.denylist.add({
  address: "0x1111111111111111111111111111111111111111",
  chain: "ANY",
  category: "RANSOMWARE",
  reason: "Threat intel feed IOC #409",
});

// 2. Configure 1h anti-structuring & 24h payer velocity thresholds
await zerohold.compliance.updatePolicy({
  max_single_tx_usd: "25000.00",
  max_payer_24h_usd: "50000.00",
  max_structuring_tx_1h: 6,
  block_self_dealing: true,
  alert_webhooks_enabled: true,
});

// 3. Review & release or permanently quarantine a held session
const { held_sessions } = await zerohold.compliance.listRiskEvents();
await zerohold.compliance.reviewHeldSession("zh_cs_live_...", {
  action: "APPROVE_RELEASE",
  note: "Verified institutional invoice settlement",
});
```

## License

MIT © Zerohold
