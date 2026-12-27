import type { Metadata } from "next";
import Link from "next/link";
import { CopyCodeBlock } from "@/components/CopyCodeBlock";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Quickstart & API Documentation",
  description:
    "Accept non-custodial USDC, USDT, and 1:1 native Circle EURC payments in 3 minutes. Integrate POST /v1/checkout/sessions, ERC-7683 Cross-Chain Intents (/v1/intents), HMAC-SHA256 webhooks, and HTTP 402 AI agent passes.",
  alternates: { canonical: "/docs" },
  openGraph: {
    title: "Zerohold Quickstart & API Documentation",
    description:
      "3-minute integration guide for non-custodial USDC/USDT/EURC payment links, ERC-7683 cross-chain intents, REST API sessions, HMAC webhooks, and HTTP 402 AI agent micropayments.",
    url: "/docs",
    type: "article",
  },
};

const CREATE_SESSION_CURL = `curl --request POST \\
  --url https://api.zeroholdpay.com/v1/checkout/sessions \\
  --header 'Authorization: Bearer zh_mk_live_your_secret_key' \\
  --header 'Idempotency-Key: idem_ord_2048' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "amount": "149.00",
    "currency": "EUR",
    "invoice_number": "INV-2026-2048",
    "client_reference_id": "ord_2048",
    "customer_email": "buyer@company.com",
    "description": "Pro Annual Subscription",
    "success_url": "https://yourapp.com/billing?status=success",
    "cancel_url": "https://yourapp.com/billing?status=cancelled"
  }'`;

const CREATE_SESSION_RESPONSE = `{
  "id": "zh_cs_live_9f82c1d4b0e7...",
  "url": "https://checkout.zeroholdpay.com/c/zh_cs_live_9f82c1d4b0e7...",
  "status": "OPEN",
  "presentment_currency": "EUR",
  "presentment_display": "€149.00 EUR",
  "amount_usd": "161.67",
  "invoice_number": "INV-2026-2048",
  "fee_routing_mode": "SAAS_DIRECT",
  "fee_bps": 0,
  "expires_at": "2026-12-27T08:30:00.000Z"
}`;

const WEBHOOK_SDK_CODE = `import { verifyZeroholdWebhook } from "@zerohold/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signatureHeader = req.headers.get("zerohold-signature") ?? "";

  // Verifies HMAC-SHA256 ("t=<unix>,v1=<hex>") and 300-second replay window
  const event = verifyZeroholdWebhook({
    payload: rawBody,
    header: signatureHeader,
    secret: process.env.ZEROHOLD_WEBHOOK_SECRET!, // zh_whsec_...
  });

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // Fulfill order idempotently using session.id or session.client_reference_id
    await markOrderPaid(session.client_reference_id, session.tx_hash);
  }

  return Response.json({ received: true });
}`;

const WEBHOOK_STANDARD_CRYPTO = `import crypto from "node:crypto";

// Language-agnostic canonical verification (works identically in Python, Go, Rust, PHP)
export function verifySignatureManual(rawBody: string, header: string, webhookSecret: string): boolean {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=")));
  const timestamp = Number(parts.t);
  const signatureHex = parts.v1;
  if (!timestamp || !signatureHex) return false;

  // 1. Reject replays older than 300 seconds
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false;

  // 2. Compute HMAC-SHA256 over "<timestamp>.<rawBody>" using full zh_whsec_... secret string
  const expectedHex = crypto
    .createHmac("sha256", webhookSecret)
    .update(\`\${timestamp}.\${rawBody}\`, "utf8")
    .digest("hex");

  return crypto.timingSafeEqual(Buffer.from(signatureHex, "hex"), Buffer.from(expectedHex, "hex"));
}`;

const ERC7683_INTENT_FLOW_CODE = `// 1. Quote an ERC-7683 Cross-Chain Intent (e.g. Optimism USDC -> Base USDC/EURC into Merchant Safe)
const quoteRes = await fetch("https://api.zeroholdpay.com/v1/checkout/sessions/zh_cs_live_.../quote-router", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    chain: "base",
    token_symbol: "EURC",          // Official Circle EURC (1:1 zero-FX when session currency === "EUR")
    source_chain: "optimism-usdc", // Triggers ERC-7683 Across / Relay non-custodial intent quote
    payer_address: "0xBuyerAddress"
  }),
});
const { native_fx_parity, cross_chain_relay } = await quoteRes.json();
// cross_chain_relay -> { intent_id: "zh_intent_...", standard: "ERC-7683", spoke_pool_address, erc7683_order_hash, target_router_calldata }

// 2. List workspace intents or confirm solver fill via @zerohold/sdk (/v1/intents)
const { intents } = await zerohold.intents.list();
await zerohold.intents.confirmFill(cross_chain_relay.intent_id, {
  origin_tx_hash: "0xOriginDepositTxHash...",
  fill_tx_hash: "0xDestinationRouterFillTxHash...",
  solver_address: "0xSolverRelayerAddress..." // Screened against OFAC/KYT before marking PAID
});`;

const X402_MIDDLEWARE_CODE = `import { withZerohold402 } from "@zerohold/sdk";

// Supports single-tx proofs (X-Zerohold-402-Payment) AND sub-2ms Agent Session Passes (X-Zerohold-402-Session)
export const POST = withZerohold402({
  priceUsd: 0.005,
  chain: "base",
  merchantWallet: "0xYourColdOrSafeMultisigAddress",
  apiBaseUrl: "https://api.zeroholdpay.com",
  apiKey: process.env.ZEROHOLD_API_KEY!,
})(async (req, paymentReceipt) => {
  const prompt = await req.json();
  return Response.json({
    settledBy: paymentReceipt.payerAddress,
    chain: paymentReceipt.chain,
    result: await runInference(prompt),
  });
});`;

const docsJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE.url}/` },
        { "@type": "ListItem", position: 2, name: "Documentation", item: `${SITE.url}/docs` },
      ],
    },
    {
      "@type": "TechArticle",
      headline: "Zerohold 3-Minute Quickstart & Non-Custodial Payment API Reference",
      description:
        "Step-by-step guide to creating zero-code USDC/USDT payment links, integrating POST /v1/checkout/sessions, verifying HMAC-SHA256 webhooks, and gating AI agent endpoints via HTTP 402.",
      author: { "@id": `${SITE.url}/#organization` },
      publisher: { "@id": `${SITE.url}/#organization` },
      mainEntityOfPage: `${SITE.url}/docs`,
      proficiencyLevel: "Beginner",
    },
  ],
};

export default function DocsQuickstartPage() {
  return (
    <div className="min-h-screen zh-atmosphere-bg text-zh-obsidian">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(docsJsonLd) }}
      />

      {/* TOP BAR */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-xl border-b border-zh-border">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <ZeroholdRibbonLogo size={26} />
              <span className="font-medium tracking-[-0.03em] text-[20px] text-zh-obsidian">Zerohold</span>
            </Link>
            <span className="text-zh-border">/</span>
            <span className="font-mono text-xs font-medium text-zh-emeraldDark">Docs &amp; Quickstart</span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="hidden sm:inline-block rounded-full border border-zh-border bg-white px-4 py-1.5 text-xs font-medium text-zh-slate hover:text-zh-obsidian transition"
            >
              ← Home
            </Link>
            <Link
              href="/dashboard?onboarding=1"
              className="zh-cta-pill rounded-full px-5 py-2 text-xs font-medium text-white transition"
            >
              Get API Key / Create Link →
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* STICKY SIDEBAR TOC */}
        <aside className="lg:col-span-3 lg:sticky lg:top-24 rounded-2xl bg-white/80 backdrop-blur-xl border border-zh-border p-5 space-y-4">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zh-muted">
            On This Page
          </div>
          <nav aria-label="Documentation sections" className="space-y-2 text-[13.5px]">
            <a href="#overview" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Overview &amp; Mental Model
            </a>
            <a href="#payment-links" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Track A · No-Code Payment Links
            </a>
            <a href="#api-quickstart" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Track B · REST API &amp; SDK
            </a>
            <a href="#eurc-intents" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              EURC 1:1 &amp; ERC-7683 Intents
            </a>
            <a href="#webhooks" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Webhook HMAC Verification
            </a>
            <a href="#x402-agents" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Track C · HTTP 402 (x402) Agents
            </a>
            <a href="#networks-security" className="block text-zh-slate hover:text-zh-emeraldDark transition">
              Networks &amp; Security Checklist
            </a>
          </nav>

          <div className="pt-4 border-t border-zh-border space-y-2 text-xs">
            <div className="text-zh-muted">Production API Base URL</div>
            <code className="block rounded-lg bg-zh-canvas border border-zh-border px-2.5 py-1.5 font-mono text-[11px] text-zh-obsidian break-all">
              https://api.zeroholdpay.com
            </code>
          </div>
        </aside>

        {/* DOCUMENTATION ARTICLE */}
        <main className="lg:col-span-9 space-y-14 min-w-0">
          {/* INTRO */}
          <section id="overview" className="space-y-4">
            <p className="font-mono text-xs uppercase tracking-wider text-zh-emeraldDark">
              3-Minute Integration Guide
            </p>
            <h1 className="text-[36px] sm:text-[46px] font-normal tracking-[-0.034em] leading-[1.08] text-zh-obsidian">
              Start accepting direct-to-wallet USDC, USDT &amp; 1:1 EURC
            </h1>
            <p className="text-[16.5px] text-zh-slate leading-[1.65]">
              Zerohold is non-custodial payment routing software. Unlike custodial processors that hold your balance and
              require manual withdrawals, <strong className="font-medium text-zh-obsidian">every buyer payment settles directly on-chain into your own public wallet address</strong>.
              Zerohold never holds private keys or customer funds, and charges <strong className="font-medium text-zh-emeraldDark">0.00% (0 bps)</strong> on-chain
              routing fee in default <code className="font-mono text-sm">SAAS_DIRECT</code> mode.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
              <div className="rounded-2xl bg-white border border-zh-border p-4">
                <div className="font-mono text-xs font-semibold text-zh-emeraldDark">1. Get Keys (30s)</div>
                <p className="text-xs text-zh-slate mt-1 leading-relaxed">
                  Bind your public EVM or Solana wallet in the Console to provision <code className="font-mono">zh_mk_live_</code> credentials.
                </p>
              </div>
              <div className="rounded-2xl bg-white border border-zh-border p-4">
                <div className="font-mono text-xs font-semibold text-zh-emeraldDark">2. Create Session</div>
                <p className="text-xs text-zh-slate mt-1 leading-relaxed">
                  Click <strong>+ Create Payment Link</strong> (zero code) or call <code className="font-mono">POST /v1/checkout/sessions</code>.
                </p>
              </div>
              <div className="rounded-2xl bg-white border border-zh-border p-4">
                <div className="font-mono text-xs font-semibold text-zh-emeraldDark">3. Direct Settlement</div>
                <p className="text-xs text-zh-slate mt-1 leading-relaxed">
                  Buyer pays via wallet or Binance/OKX transfer. Funds hit your wallet &amp; signed webhook fires.
                </p>
              </div>
            </div>
          </section>

          {/* TRACK A: NO-CODE PAYMENT LINKS */}
          <section id="payment-links" className="rounded-3xl bg-white border border-zh-border p-7 sm:p-9 space-y-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-semibold text-zh-emeraldDark">
                Track A · Zero Code Required
              </span>
              <span className="font-mono text-xs text-zh-muted">Best for Invoices, Agencies &amp; Solo Founders</span>
            </div>

            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              Generate a Hosted Payment Link in 60 seconds
            </h2>
            <p className="text-sm text-zh-slate leading-relaxed">
              You do not need a server or developer setup to start collecting stablecoins:
            </p>

            <ol className="space-y-3 text-sm text-zh-obsidian list-decimal list-inside leading-relaxed">
              <li>
                Open{" "}
                <Link href="/dashboard?onboarding=1" className="text-zh-emeraldDark font-medium underline">
                  Create Workspace in Merchant Console
                </Link>
                , enter your product name, email, and <strong>public EVM receiving address</strong> (or click{" "}
                <em>Auto-Fill from Browser Wallet</em>), and accept the Terms &amp; Prohibited Use attestation.
              </li>
              <li>
                Save your one-time <code className="font-mono bg-zh-canvas px-1.5 py-0.5 rounded">zh_mk_live_...</code>{" "}
                Merchant Secret Key in your password manager (used to sign back into your workspace anytime).
              </li>
              <li>
                Click <strong>+ Create Payment Link / Session</strong> in the top-right bar, type the USD amount (e.g.{" "}
                <code className="font-mono">149.00</code>) and description, and copy the generated{" "}
                <code className="font-mono bg-zh-canvas px-1.5 py-0.5 rounded">
                  https://checkout.zeroholdpay.com/c/zh_cs_live_...
                </code>{" "}
                link.
              </li>
              <li>
                Send that link to your customer. They can pay from <strong>MetaMask, Rabby, Coinbase Wallet, Phantom, Solflare</strong>, or withdraw directly from <strong>Binance / OKX</strong> using the automatically assigned 4-decimal micro-fingerprint (<code className="font-mono">.0001</code>).
              </li>
            </ol>
          </section>

          {/* TRACK B: REST API & SDK */}
          <section id="api-quickstart" className="space-y-5">
            <span className="inline-block rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-semibold text-zh-emeraldDark">
              Track B · Automated SaaS &amp; E-Commerce Billing
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              Create Checkout Sessions via REST API
            </h2>
            <p className="text-sm text-zh-slate leading-relaxed">
              Authenticate backend requests with your <code className="font-mono">zh_mk_live_...</code> key in the{" "}
              <code className="font-mono">Authorization: Bearer</code> header. Never expose your <code className="font-mono">zh_mk_</code> secret key in client-side browser bundles.
            </p>

            <CopyCodeBlock title="POST https://api.zeroholdpay.com/v1/checkout/sessions" code={CREATE_SESSION_CURL} />
            <CopyCodeBlock title="201 Created — JSON Response" code={CREATE_SESSION_RESPONSE} />

            <div className="rounded-2xl bg-white border border-zh-border p-5 text-xs space-y-2">
              <div className="font-semibold text-zh-obsidian">Checkout Session Lifecycle States</div>
              <p className="text-zh-slate leading-relaxed">
                <code className="font-mono text-zh-obsidian">OPEN</code> (awaiting payment) →{" "}
                <code className="font-mono text-zh-obsidian">DETECTED</code> /{" "}
                <code className="font-mono text-zh-obsidian">CONFIRMING</code> (on-chain tx seen, counting reorg-safe blocks) →{" "}
                <code className="font-mono text-zh-emeraldDark font-semibold">PAID</code> (finalized &amp; compliance cleared; webhook dispatched).
                Edge states: <code className="font-mono">UNDERPAID</code>, <code className="font-mono">EXPIRED</code>, or{" "}
                <code className="font-mono text-amber-700">COMPLIANCE_QUARANTINED</code> (sanctioned/high-risk payer flagged; completion webhook automatically suppressed).
              </p>
            </div>
          </section>

          {/* NATIVE EURC 1:1 PARITY & ERC-7683 CROSS-CHAIN INTENTS */}
          <section id="eurc-intents" className="space-y-5">
            <span className="inline-block rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-semibold text-zh-emeraldDark">
              Euro Clearing &amp; Cross-Chain Solvers · Zero Custody
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              Native Circle EURC (1:1 Zero-FX) &amp; ERC-7683 Cross-Chain Intents (<code className="font-mono text-lg">/v1/intents</code>)
            </h2>
            <p className="text-sm text-zh-slate leading-relaxed">
              When a checkout session is denominated in <code className="font-mono">EUR</code>, Zerohold automatically unlocks{" "}
              <strong className="text-zh-obsidian">1:1 native EURC zero-FX parity</strong> (<code className="font-mono">native_fx_parity: true</code>) on{" "}
              <strong>Base</strong> (<code className="font-mono">0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42</code>, EIP-2612 single-signature Permit) and{" "}
              <strong>Solana</strong> (<code className="font-mono">HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr</code>, 1-Leg native SPL atomic transfer) — so a{" "}
              <code className="font-mono">€149.00 EUR</code> invoice settles as exact <code className="font-mono">149.00 EURC</code> with 0.00% FX conversion spread.
            </p>
            <p className="text-sm text-zh-slate leading-relaxed">
              Buyers holding liquidity on external chains (Ethereum ETH, Optimism USDC, Solana USDT) can route directly into your single bound Safe multisig via{" "}
              <strong className="text-zh-obsidian">ERC-7683 Non-Custodial Cross-Chain Intent Orders</strong>. Passing <code className="font-mono">source_chain</code> to{" "}
              <code className="font-mono">POST /v1/checkout/sessions/:id/quote-router</code> generates a deterministic <code className="font-mono">erc7683_order_hash</code>, official Across SpokePool v3 / Relay Depository address, and ABI-encoded <code className="font-mono">ZeroholdRouter.payOrder</code> target calldata (<code className="font-mono">zh_intent_...</code>), queryable via{" "}
              <code className="font-mono">GET /v1/intents</code>, <code className="font-mono">GET /v1/checkout/sessions/:id/intent</code>, and verified on-chain via{" "}
              <code className="font-mono">POST /v1/intents/:intentId/confirm-fill</code>.
            </p>

            <CopyCodeBlock title="Native EURC 1:1 Parity & ERC-7683 Intent Settlement (/v1/intents)" code={ERC7683_INTENT_FLOW_CODE} />
          </section>

          {/* WEBHOOK VERIFICATION */}
          <section id="webhooks" className="space-y-5">
            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              Verify HMAC-SHA256 Webhooks
            </h2>
            <p className="text-sm text-zh-slate leading-relaxed">
              Configure your HTTPS destination URL in{" "}
              <Link href="/dashboard/developers" className="text-zh-emeraldDark font-medium underline">
                Console → Developers
              </Link>
              . Every delivery includes a <code className="font-mono">Zerohold-Signature: t=&lt;unix&gt;,v1=&lt;hmac_hex&gt;</code>{" "}
              header signed with your full <code className="font-mono">zh_whsec_...</code> secret. Failed deliveries retry
              automatically across 8 exponential backoff tiers (<code className="font-mono">10s → 24h</code>).
            </p>

            <CopyCodeBlock title="Next.js App Router — Using @zerohold/sdk" code={WEBHOOK_SDK_CODE} />
            <CopyCodeBlock title="Zero-Dependency HMAC Verification (Node.js / Portable Reference)" code={WEBHOOK_STANDARD_CRYPTO} />
          </section>

          {/* TRACK C: X402 AI AGENTS */}
          <section id="x402-agents" className="space-y-5">
            <span className="inline-block rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-semibold text-zh-emeraldDark">
              Track C · Machine-to-Machine &amp; Recurring
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              HTTP 402 (x402) AI Agent Pay-Per-Request Gate
            </h2>
            <p className="text-sm text-zh-slate leading-relaxed">
              Protect AI inference routes or MCP tool endpoints with sub-cent stablecoin challenges. Unpaid callers receive{" "}
              <code className="font-mono">HTTP 402 Payment Required</code> plus a <code className="font-mono">Link: &lt;.../legal/terms&gt;; rel=&quot;terms-of-service&quot;</code>{" "}
              header; autonomous agents attach <code className="font-mono">X-Zerohold-Terms-Accept: v1</code> and their signed payment proof, which is screened against OFAC/KYT lists before unlocking your handler.
            </p>

            <CopyCodeBlock title="HTTP 402 Route Protection with @zerohold/sdk" code={X402_MIDDLEWARE_CODE} />
          </section>

          {/* NETWORKS & SECURITY CHECKLIST */}
          <section id="networks-security" className="rounded-3xl bg-white border border-zh-border p-7 sm:p-9 space-y-6 shadow-sm">
            <h2 className="text-2xl font-semibold tracking-tight text-zh-obsidian">
              Supported Mainnets &amp; Production Security Checklist
            </h2>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-zh-border text-zh-muted">
                    <th className="py-2.5 pr-4 font-semibold">Network</th>
                    <th className="py-2.5 pr-4 font-semibold">Whitelisted Assets</th>
                    <th className="py-2.5 pr-4 font-semibold">Finality Threshold</th>
                    <th className="py-2.5 font-semibold">Supported Rails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zh-border/70 font-mono text-zh-obsidian">
                  <tr>
                    <td className="py-2.5 pr-4">Base (8453)</td>
                    <td className="py-2.5 pr-4">USDC, EURC (Permit)</td>
                    <td className="py-2.5 pr-4">3 blocks (~6s)</td>
                    <td className="py-2.5">Browser Wallet + ERC-7683 Intents + CEX Direct (.xxxx)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Solana Mainnet</td>
                    <td className="py-2.5 pr-4">USDC, USDT, EURC</td>
                    <td className="py-2.5 pr-4">Finalized (~12s)</td>
                    <td className="py-2.5">1-Leg SPL Wallet + CEX Direct (.xxxx)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Arbitrum One (42161)</td>
                    <td className="py-2.5 pr-4">USDC, USDT</td>
                    <td className="py-2.5 pr-4">5 blocks (~2s)</td>
                    <td className="py-2.5">Browser Wallet + ERC-7683 Intents + CEX Direct (.xxxx)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">BNB Chain (56)</td>
                    <td className="py-2.5 pr-4">USDC, USDT (18-dec)</td>
                    <td className="py-2.5 pr-4">15 blocks (~11s)</td>
                    <td className="py-2.5">Browser Wallet + CEX Direct (.xxxx)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Polygon PoS (137)</td>
                    <td className="py-2.5 pr-4">USDC, USDT</td>
                    <td className="py-2.5 pr-4">32 blocks (~64s)</td>
                    <td className="py-2.5">Browser Wallet + CEX Direct (.xxxx)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <ul className="space-y-2 text-xs text-zh-slate pt-2 border-t border-zh-border">
              <li>
                <strong className="text-zh-obsidian">1. Enable TOTP 2FA Wallet Lock &amp; AML Radar Policy:</strong> In{" "}
                <Link href="/dashboard/wallets" className="text-zh-emeraldDark underline">
                  Console → Wallets &amp; AML Radar
                </Link>
                , activate RFC 6238 authenticator protection, configure 1h anti-structuring / 24h velocity caps (<code className="font-mono">/v1/compliance/policy</code>), and manage zero-restart address blacklists (<code className="font-mono">/v1/compliance/denylist</code>).
              </li>
              <li>
                <strong className="text-zh-obsidian">2. Bind Both EVM &amp; Solana Public Addresses:</strong> Adding a Solana public key alongside your EVM address unlocks sub-millicent Solana USDC/USDT settlement on every checkout link.
              </li>
              <li>
                <strong className="text-zh-obsidian">3. Fulfill Only on Verified Webhooks:</strong> Always wait for a signed{" "}
                <code className="font-mono">checkout.session.completed</code> webhook (or <code className="font-mono">status === &quot;PAID&quot;</code> via{" "}
                <code className="font-mono">GET /v1/checkout/sessions/:id</code>) rather than trusting client-side query parameters.
              </li>
            </ul>
          </section>
        </main>
      </div>

      <footer className="border-t border-zh-border bg-white/90 px-6 py-8 mt-12">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zh-muted">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-semibold text-zh-obsidian hover:text-zh-emeraldDark">
              Zerohold
            </Link>
            <span>·</span>
            <Link href="/legal/terms" className="hover:text-zh-obsidian">Terms</Link>
            <Link href="/legal/privacy" className="hover:text-zh-obsidian">Privacy</Link>
            <Link href="/legal/acceptable-use" className="hover:text-zh-obsidian">Acceptable Use</Link>
            <a href="/llms.txt" className="hover:text-zh-obsidian">llms.txt</a>
          </div>
          <MosikenBadge compact />
        </div>
      </footer>
    </div>
  );
}
