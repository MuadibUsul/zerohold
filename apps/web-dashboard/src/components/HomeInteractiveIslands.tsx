"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";

export function HomeNavbar() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed top-0 inset-x-0 z-50 pointer-events-none">
      <div
        className={`pointer-events-auto mx-auto transition-all duration-300 flex items-center justify-between ${
          scrolled
            ? "max-w-[1320px] mt-3 mx-3 sm:mx-auto rounded-full zh-frosted-glass-strong shadow-zh-nav px-5 sm:px-7 h-[64px]"
            : "max-w-[1380px] px-6 sm:px-10 h-[82px] bg-transparent"
        }`}
      >
        <Link href="/" className="flex items-center gap-2.5">
          <ZeroholdRibbonLogo size={28} />
          <span className="text-[22px] font-medium tracking-[-0.03em] text-zh-obsidian">Zerohold</span>
          <span className="hidden sm:inline-block rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2 py-0.5 font-mono text-[10px] font-semibold text-zh-emeraldDark">
            v3 Network
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden lg:flex items-center gap-7 text-[14px] text-zh-obsidian">
          <a href="#architecture" className="hover:text-zh-emeraldDark transition">Architecture</a>
          <a href="#use-cases" className="hover:text-zh-emeraldDark transition">Products</a>
          <a href="#developers" className="hover:text-zh-emeraldDark transition">Developers</a>
          <a href="#economics" className="hover:text-zh-emeraldDark transition">Pricing &amp; Scale</a>
          <Link href="/docs" className="hover:text-zh-emeraldDark transition font-medium">Docs</Link>
          <a href="#faq" className="hover:text-zh-emeraldDark transition">FAQ</a>
        </nav>

        <div className="flex items-center gap-2.5">
          <Link
            href="/dashboard"
            className="hidden sm:inline-block rounded-full bg-white/80 hover:bg-white border border-zh-border px-4 py-2 text-[13px] font-medium text-zh-obsidian transition"
          >
            Console
          </Link>
          <Link
            href="/dashboard?onboarding=1"
            className="zh-cta-pill rounded-full px-5 sm:px-6 py-2.5 text-[13.5px] font-medium text-white transition active:scale-[0.98]"
          >
            Start Clearing →
          </Link>
        </div>
      </div>
    </header>
  );
}

const LIVE_CLEARING_MODES = [
  {
    id: "fx",
    badge: "Global Commerce · Native EURC 1:1 & 10 Currencies",
    title: "Multi-Currency & Native EURC Checkout",
    presentment: "€149.00 EUR",
    settled: "149.00 EURC 1:1 Zero-FX OR 161.67 USDC",
    custody: "0.00 EURC/USDC held by Zerohold · 100% Direct → Safe Multisig",
    proofId: "zh_rcpt_9a41e08c7b2f4d19e83a10c4",
    rows: [
      { k: "Native EURC 1:1 Parity", v: "€149.00 EUR → 149.00 EURC 1:1 Zero-FX OR 161.67 USDC" },
      { k: "ERC-7683 Intent Solvers", v: "Across / Relay → Single Safe Treasury (~7s)" },
      { k: "Compliance Shield", v: "HTTP 451 + Chainalysis Oracle + KYT ALLOW (4ms)" },
      { k: "Cryptographic Receipt", v: "SHA-256 + zh_att_v1_ HMAC Tax Invoice ready" },
    ],
  },
  {
    id: "x402",
    badge: "Agentic Economy · Sub-2ms M2M",
    title: "x402 Pre-Funded Agent Session Stream",
    presentment: "$0.005 / MCP Call",
    settled: "1,000 Calls Pre-Funded ($5.00 Direct USDC)",
    custody: "1.4ms verification · 0 per-call gas · Auto-402 on depletion",
    proofId: "zh_x402_sess_7f21b9d4c08a31e5",
    rows: [
      { k: "Header Protocol", v: "X-Zerohold-402-Session + X-Zerohold-Terms-Accept: v1" },
      { k: "Funding Settlement", v: "100% Direct Agent → Merchant Cold Wallet" },
      { k: "Remaining Budget", v: "4,985,000 micro-USD (997 tool calls left)" },
      { k: "Card Rail Comparison", v: "Impossible on $0.30 fixed-fee card networks" },
    ],
  },
  {
    id: "erc1271",
    badge: "Smart Accounts · ERC-1271 & Passkeys",
    title: "Open-Keeper Enterprise Recurring Mandate",
    presentment: "$2,400.00 / mo",
    settled: "Safe 3-of-5 Treasury Multisig → Merchant Treasury",
    custody: "Zero admin roles · Unconditional on-chain revokeMandate()",
    proofId: "0x7d92e4c1...mandateHash (SignatureChecker)",
    rows: [
      { k: "Account Standard", v: "ERC-1271 Smart Account + EIP-7702 / Passkey Ready" },
      { k: "Spend Cap Invariant", v: "maxAmountPerPeriod <= 2,400 USDC · 30d timelock" },
      { k: "Execution Topology", v: "executeBatchSubscriptionCharges() open keeper" },
      { k: "Subscriber Sovereignty", v: "1-tx cancelAllMandates() monotonic nonce floor" },
    ],
  },
] as const;

export function GlobalClearingLiveTerminal() {
  const [modeId, setModeId] = useState<string>("fx");
  const active = LIVE_CLEARING_MODES.find((m) => m.id === modeId) ?? LIVE_CLEARING_MODES[0]!;

  return (
    <div className="rounded-[30px] zh-frosted-glass-strong p-5 sm:p-7 shadow-zh-elevated border border-zh-border/90 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-full bg-zh-canvas border border-zh-border p-1">
          {[
            { id: "fx", label: "Multi-Currency FX" },
            { id: "x402", label: "x402 Agent Stream" },
            { id: "erc1271", label: "ERC-1271 Mandate" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModeId(tab.id)}
              className={`rounded-full px-3 py-1.5 font-mono text-[11px] font-semibold transition ${
                modeId === tab.id
                  ? "bg-zh-obsidian text-white shadow-sm"
                  : "text-zh-muted hover:text-zh-obsidian"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zh-emeraldDark font-semibold">
          <span className="h-2 w-2 rounded-full bg-zh-emerald animate-pulse" />
          0% Custody Clearing
        </span>
      </div>

      <div className="rounded-2xl bg-zh-obsidian text-slate-100 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <div className="font-mono text-[11px] text-emerald-400 uppercase tracking-wider">
              {active.badge}
            </div>
            <div className="text-[18px] sm:text-[20px] font-medium tracking-tight text-white mt-0.5">
              {active.title}
            </div>
          </div>
          <div className="text-left sm:text-right">
            <div className="font-mono text-[22px] sm:text-[25px] font-semibold tabular-nums text-emerald-300 leading-none">
              {active.presentment}
            </div>
            <div className="font-mono text-[11px] text-slate-400 mt-1">{active.settled}</div>
          </div>
        </div>

        <dl className="space-y-2.5 text-xs font-mono">
          {active.rows.map((r) => (
            <div key={r.k} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-1 border-b border-white/5 last:border-0">
              <dt className="text-slate-400">{r.k}</dt>
              <dd className="text-slate-100 font-medium">{r.v}</dd>
            </div>
          ))}
        </dl>

        <div className="rounded-xl bg-white/[0.06] border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <span className="text-emerald-300">{active.custody}</span>
          <span className="text-slate-400 truncate max-w-[220px]">{active.proofId}</span>
        </div>
      </div>
    </div>
  );
}

const CODE_SNIPPETS = [
  {
    id: "fx-idem",
    label: "1 · Multi-Currency + Native EURC",
    caption: "Price in EUR (with automatic 1:1 native EURC zero-FX parity on Base & Solana), GBP, JPY, SGD, or USD with Idempotency-Key safety.",
    code: `import Zerohold from "@zerohold/sdk";

const zerohold = new Zerohold(process.env.ZEROHOLD_API_KEY!); // zh_mk_live_...

const session = await zerohold.checkout.sessions.create(
  {
    amount: "149.00",
    currency: "EUR", // 1:1 native EURC zero-FX on Base & Solana, or locked FX in USDC/USDT
    invoice_number: "INV-2026-8841",
    client_reference_id: "ord_eu_8841",
    description: "Enterprise AI Workspace (Annual)",
    success_url: "https://yourapp.com/billing?paid=1",
    cancel_url: "https://yourapp.com/billing",
  },
  { idempotencyKey: "idem_ord_eu_8841" } // Zero duplicate sessions on network retries
);`,
  },
  {
    id: "reusable-link",
    label: "2 · Reusable Payment Links",
    caption: "Create permanent multi-buyer product URLs (zh_pl_live_...) that mint isolated non-custodial sessions on demand.",
    code: `const link = await zerohold.paymentLinks.create({
  title: "Tokyo Cloud Pro Tier",
  amount: "22000",
  currency: "JPY", // Zero-decimal integer FX -> direct USDC/USDT settlement
  description: "Unlimited MCP tool throughput + dedicated KYT audit logs",
  success_url: "https://yourapp.com/welcome",
  cancel_url: "https://yourapp.com/pricing",
});

// Share permanent URL across web, invoices, or docs:
// -> https://checkout.zeroholdpay.com/p/zh_pl_live_...`,
  },
  {
    id: "x402-pass",
    label: "3 · Sub-2ms x402 Agent Gate",
    caption: "Gate AI & MCP endpoints with single-tx proofs OR sub-2ms zero-gas Agent Session Passes (X-Zerohold-402-Session).",
    code: `import { withZerohold402 } from "@zerohold/sdk";

export const POST = withZerohold402({
  priceUsd: 0.005,
  chain: "base",
  merchantWallet: "0xYourColdOrSafeMultisigAddress",
  apiBaseUrl: "https://api.zeroholdpay.com",
  apiKey: process.env.ZEROHOLD_API_KEY!,
})(async (req, payment) => {
  // Verified in <2ms via pre-funded Agent Session Pass or finalized Base/Solana tx
  const body = await req.json();
  return Response.json({ payer: payment.payerAddress, data: await runAgentTool(body) });
});`,
  },
  {
    id: "webhook",
    label: "4 · Webhook & Crypto Receipt",
    caption: "Fulfill after reorg-safe finality & KYT clearance, and pull tamper-evident SHA-256 receipts for ERP accounting.",
    code: `import Zerohold, { verifyZeroholdWebhook } from "@zerohold/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get("zerohold-signature") ?? "";

  if (!verifyZeroholdWebhook(rawBody, sig, process.env.ZEROHOLD_WEBHOOK_SECRET!)) {
    return new Response("Invalid signature", { status: 400 });
  }
  const event = JSON.parse(rawBody);
  if (event.type === "checkout.session.completed") {
    const receipt = await zerohold.checkout.sessions.retrieveReceipt(event.data.object.id);
    await syncErpInvoice(event.data.object.invoice_number, receipt);
  }
  return Response.json({ received: true });
}`,
  },
] as const;

export function DeveloperCodeTabs() {
  const [activeId, setActiveId] = useState<string>("fx-idem");
  const [copied, setCopied] = useState(false);

  const current = CODE_SNIPPETS.find((s) => s.id === activeId) ?? CODE_SNIPPETS[0]!;
  const lines = current.code.split("\n");

  async function handleCopy() {
    await navigator.clipboard.writeText(current.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="rounded-[28px] zh-frosted-glass-strong p-6 sm:p-8 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl bg-white/80 border border-zh-border p-1.5" role="tablist" aria-label="Integration steps">
          {CODE_SNIPPETS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeId === tab.id}
              onClick={() => setActiveId(tab.id)}
              className={`rounded-xl px-3 py-1.5 font-mono text-[11px] font-medium transition ${
                activeId === tab.id ? "bg-zh-obsidian text-white shadow-sm" : "text-zh-muted hover:text-zh-obsidian"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="rounded-full border border-zh-border bg-white/90 hover:bg-white px-3.5 py-1.5 font-mono text-[11.5px] font-medium text-zh-obsidian transition"
        >
          {copied ? "✓ Copied" : "Copy snippet"}
        </button>
      </div>

      <p className="text-[13.5px] text-zh-slate">{current.caption}</p>

      <div className="overflow-x-auto rounded-2xl bg-zh-obsidian text-slate-100 p-5">
        <div className="font-mono text-[12.5px] sm:text-[13px] leading-[1.7]">
          {lines.map((line, idx) => (
            <div key={idx} className="flex">
              <span className="w-7 shrink-0 select-none text-slate-500 text-right pr-4 tabular-nums">{idx + 1}</span>
              <span className="whitespace-pre text-emerald-50">{line || " "}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EconomicsCalculator() {
  const [monthlyGmv, setMonthlyGmv] = useState<number>(500_000);
  const txCount = Math.max(1, Math.round(monthlyGmv / 149));
  const legacyCardMonthly = monthlyGmv * 0.029 + txCount * 0.3 + monthlyGmv * 0.015; // 2.9% + $0.30 + 1.5% cross-border FX
  const zeroholdEnterpriseMonthly = monthlyGmv <= 100_000 ? 0 : 299;
  const annualSaved = Math.max(0, Math.round((legacyCardMonthly - zeroholdEnterpriseMonthly) * 12));

  return (
    <div className="rounded-[30px] zh-frosted-glass-strong p-7 sm:p-8 space-y-6">
      <div>
        <div className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-1">
          Sovereign Clearing ROI
        </div>
        <h3 className="text-[24px] font-normal tracking-[-0.025em] text-zh-obsidian leading-tight">
          Eliminate 4.4% card + cross-border FX drag
        </h3>
      </div>

      <label className="block">
        <div className="flex justify-between text-[13.5px] text-zh-slate mb-2">
          <span>Monthly global volume</span>
          <span className="font-mono tabular-nums font-semibold text-zh-obsidian">
            ${monthlyGmv.toLocaleString()}/mo
          </span>
        </div>
        <input
          type="range"
          min={25000}
          max={5000000}
          step={25000}
          value={monthlyGmv}
          onChange={(e) => setMonthlyGmv(Number(e.target.value))}
          aria-label="Monthly stablecoin volume in USD"
          className="w-full accent-emerald-600 cursor-pointer"
        />
      </label>

      <dl className="text-[13px] divide-y divide-zh-obsidian/10 border-y border-zh-obsidian/10">
        <div className="flex justify-between py-2.5">
          <dt className="text-zh-muted">Cards + Intl FX (2.9% + 1.5% + $0.30)</dt>
          <dd className="font-mono tabular-nums text-zh-muted">
            ${Math.round(legacyCardMonthly).toLocaleString()}/mo
          </dd>
        </div>
        <div className="flex justify-between py-2.5">
          <dt className="text-zh-obsidian font-medium">Zerohold SAAS_DIRECT On-Chain Fee</dt>
          <dd className="font-mono tabular-nums font-semibold text-zh-emeraldDark">
            0.00% (0 bps)
          </dd>
        </div>
      </dl>

      <div className="rounded-[22px] bg-white/90 border border-zh-border p-5">
        <div className="text-[12px] text-zh-muted">Net margin recaptured per year</div>
        <div className="font-mono text-[30px] sm:text-[34px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-0.5">
          +${annualSaved.toLocaleString()}/yr
        </div>
        <div className="text-[11.5px] text-zh-slate mt-1">
          Zero chargebacks · Instant cold-wallet / Safe multisig finality
        </div>
      </div>
    </div>
  );
}
