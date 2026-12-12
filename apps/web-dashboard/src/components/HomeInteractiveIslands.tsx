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
            ? "max-w-[1300px] mt-3 mx-3 sm:mx-auto rounded-full zh-frosted-glass-strong shadow-zh-nav px-5 sm:px-7 h-[64px]"
            : "max-w-[1380px] px-6 sm:px-10 h-[82px] bg-transparent"
        }`}
      >
        <Link href="/" className="flex items-center gap-2.5">
          <ZeroholdRibbonLogo size={28} />
          <span className="text-[22px] font-medium tracking-[-0.03em] text-zh-obsidian">Zerohold</span>
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-8 text-[14.5px] text-zh-obsidian">
          <a href="#how-it-works" className="hover:text-zh-emeraldDark transition">How It Works</a>
          <a href="#use-cases" className="hover:text-zh-emeraldDark transition">Use Cases</a>
          <a href="#developers" className="hover:text-zh-emeraldDark transition">Integration</a>
          <a href="#networks" className="hover:text-zh-emeraldDark transition">Networks</a>
          <Link href="/docs" className="hover:text-zh-emeraldDark transition font-medium">Docs</Link>
          <a href="#faq" className="hover:text-zh-emeraldDark transition">FAQ</a>
        </nav>

        <div className="flex items-center gap-2.5">
          <Link
            href="/docs"
            className="md:hidden rounded-full bg-white/80 border border-zh-border px-4 py-2 text-[13px] font-medium text-zh-obsidian"
          >
            Docs
          </Link>
          <Link
            href="/dashboard?onboarding=1"
            className="zh-cta-pill rounded-full px-6 py-2.5 text-[14px] font-medium text-white transition active:scale-[0.98]"
          >
            Start Free →
          </Link>
        </div>
      </div>
    </header>
  );
}

const CODE_SNIPPETS = [
  {
    id: "curl",
    label: "1 · Create Session (cURL)",
    caption: "Create a hosted USDC/USDT checkout URL in one REST request — 0% custody, 0 bps default fee.",
    code: `curl --request POST \\
  --url https://api.zeroholdpay.com/v1/checkout/sessions \\
  --header 'Authorization: Bearer zh_mk_live_your_secret_key' \\
  --header 'Content-Type: application/json' \\
  --data '{
    "amount_usd": "149.00",
    "client_reference_id": "ord_2048",
    "description": "Pro Annual Workspace",
    "success_url": "https://yourapp.com/billing?paid=1",
    "cancel_url": "https://yourapp.com/billing"
  }'`,
  },
  {
    id: "sdk",
    label: "2 · Node / Next.js SDK",
    caption: "Redirect buyers to session.url — supports 1-click browser wallets and Binance/OKX transfers automatically.",
    code: `import Zerohold from "@zerohold/sdk";

const zerohold = new Zerohold(process.env.ZEROHOLD_API_KEY!); // zh_mk_live_...

export async function POST(req: Request) {
  const { orderId } = await req.json();
  const session = await zerohold.checkout.sessions.create({
    amount_usd: "149.00",
    client_reference_id: orderId,
    description: "Pro Plan Subscription",
    success_url: "https://yourapp.com/billing?paid=1",
    cancel_url: "https://yourapp.com/billing",
  });

  return Response.json({ checkoutUrl: session.url }); // https://checkout.zeroholdpay.com/c/zh_cs_live_...
}`,
  },
  {
    id: "webhook",
    label: "3 · Verify HMAC Webhook",
    caption: "Fulfill orders only after reorg-safe finality and OFAC/KYT screening pass.",
    code: `import { verifyZeroholdWebhook } from "@zerohold/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("zerohold-signature") ?? "";

  const event = verifyZeroholdWebhook({
    payload: rawBody,
    header: signature,
    secret: process.env.ZEROHOLD_WEBHOOK_SECRET!, // zh_whsec_...
  });

  if (event.type === "checkout.session.completed") {
    await activateOrder(event.data.object.client_reference_id);
  }
  return Response.json({ received: true });
}`,
  },
] as const;

export function DeveloperCodeTabs() {
  const [activeId, setActiveId] = useState<string>("curl");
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
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-full bg-white/80 border border-zh-border p-1" role="tablist" aria-label="Integration steps">
          {CODE_SNIPPETS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeId === tab.id}
              onClick={() => setActiveId(tab.id)}
              className={`rounded-full px-3.5 py-1.5 font-mono text-[11.5px] font-medium transition ${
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
  const [monthlyGmv, setMonthlyGmv] = useState<number>(100_000);
  const txCount = Math.max(1, Math.round(monthlyGmv / 149));
  const legacyCardMonthly = monthlyGmv * 0.029 + txCount * 0.3;
  const saasFlatMonthly = 0;
  const annualSaved = Math.max(0, Math.round((legacyCardMonthly - saasFlatMonthly) * 12));

  return (
    <div className="rounded-[30px] zh-frosted-glass-strong p-8 space-y-6">
      <div>
        <div className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-1">
          SAAS_DIRECT Economics
        </div>
        <h3 className="text-[25px] font-normal tracking-[-0.025em] text-zh-obsidian leading-tight">
          Keep 100% of every stablecoin dollar settled
        </h3>
      </div>

      <label className="block">
        <div className="flex justify-between text-[13.5px] text-zh-slate mb-2">
          <span>Monthly stablecoin volume</span>
          <span className="font-mono tabular-nums font-medium text-zh-obsidian">
            ${monthlyGmv.toLocaleString()}/mo
          </span>
        </div>
        <input
          type="range"
          min={10000}
          max={500000}
          step={10000}
          value={monthlyGmv}
          onChange={(e) => setMonthlyGmv(Number(e.target.value))}
          aria-label="Monthly stablecoin volume in USD"
          className="w-full accent-emerald-600 cursor-pointer"
        />
      </label>

      <dl className="text-[13.5px] divide-y divide-zh-obsidian/10 border-y border-zh-obsidian/10">
        <div className="flex justify-between py-2.5">
          <dt className="text-zh-muted">Legacy Cards · 2.9% + $0.30</dt>
          <dd className="font-mono tabular-nums text-zh-muted">
            ${Math.round(legacyCardMonthly).toLocaleString()}/mo
          </dd>
        </div>
        <div className="flex justify-between py-2.5">
          <dt className="text-zh-obsidian font-medium">Zerohold SAAS_DIRECT</dt>
          <dd className="font-mono tabular-nums font-medium text-zh-emeraldDark">
            0.00% on-chain fee
          </dd>
        </div>
      </dl>

      <div className="rounded-[22px] bg-white/85 border border-zh-border p-5">
        <div className="text-[12.5px] text-zh-muted">Estimated processing fees saved per year</div>
        <div className="font-mono text-[32px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-0.5">
          +${annualSaved.toLocaleString()}/yr
        </div>
      </div>
    </div>
  );
}
