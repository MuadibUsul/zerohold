import Link from "next/link";
import { LeadWebGLBackdrop } from "@/components/LeadWebGLBackdrop";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { HomeFaq } from "@/components/HomeFaq";
import {
  DeveloperCodeTabs,
  EconomicsCalculator,
  GlobalClearingLiveTerminal,
  HomeNavbar,
} from "@/components/HomeInteractiveIslands";
import { API_URL, CHECKOUT_URL } from "@/lib/api";
import { SITE } from "@/lib/site";

const ARCHITECTURE_LAYERS = [
  {
    layer: "Layer 01 · Sovereign Settlement Kernel",
    metric: "0% Custody · ERC-7683",
    title: "Immutable Routers & Cross-Chain Intent Solvers",
    body: "Funds settle 100% directly from buyer to your EOA, Ledger, or Safe Multisig in one hop across USDC, USDT, and Circle EURC. Supports EIP-2612 permits, ERC-1271 Smart Accounts, ERC-7683 Cross-Chain Intent Solvers (Across / Relay → Single Safe Treasury), Solana 1-Leg SPL, and .0001 CEX withdrawals.",
  },
  {
    layer: "Layer 02 · Pre-Settlement Compliance Shield",
    metric: "3-Checkpoint KYT",
    title: "Tainted-Fund Quarantine & Webhook Circuit-Breaker",
    body: "Enforces HTTP 451 regional Geo-IP boundaries plus deterministic OFAC SDN, Chainalysis on-chain oracles, and KYT ransomware/mixer cluster scoring. High-risk passive transfers automatically enter COMPLIANCE_QUARANTINED with fulfillment webhooks suppressed.",
  },
  {
    layer: "Layer 03 · Agentic Commerce & M2M Cloud",
    metric: "< 2ms · 0 Gas/Call",
    title: "HTTP 402 (x402) Pre-Funded Agent Session Passes",
    body: "Legacy $0.30 card rails cannot clear $0.005 AI tool calls. Autonomous agents fund a non-custodial Session Pass (zh_x402_pass_) in one direct USDC transfer and stream thousands of sub-2ms MCP/inference requests with zero per-call block latency.",
  },
  {
    layer: "Layer 04 · Global Enterprise Financial OS",
    metric: "EURC 1:1 · 10 Currencies",
    title: "Native EURC 1:1 Parity, FX & Crypto Receipts",
    body: "Clear EUR natively 1:1 in official Circle EURC on Base & Solana (0.00% FX spread) or price across 10 currencies (USD, EUR, GBP, SGD, JPY, HKD, CAD, AUD, CHF, AED) with locked integer FX, Idempotency-Key safety, and SHA-256 Cryptographic Tax Receipts (zh_rcpt_).",
  },
] as const;

const USE_CASES = [
  {
    tag: "Global Commerce · No-Code & Links",
    title: "Reusable Multi-Currency Payment Links",
    body: "Create permanent shareable product and invoice links (zh_pl_live_...) priced in 10 global currencies. Every buyer gets an isolated non-custodial session and a signed Cryptographic Settlement Receipt.",
    highlights: [
      "Native EURC 1:1 Euro zero-FX (Base & Solana) + USDC/USDT across 10 currencies",
      "ERC-7683 Cross-Chain Intent Solvers (Across / Relay → Single Safe Treasury)",
      "Download SHA-256 attested receipts & CSV ERP statements anytime",
    ],
    ctaLabel: "Launch Reusable Payment Link →",
    ctaHref: "/dashboard?onboarding=1",
  },
  {
    tag: "Enterprise SaaS · Idempotent API",
    title: "Programmable Checkout & Smart Mandates",
    body: "Integrate global stablecoin clearing and ERC-1271 Smart Account recurring subscriptions into any backend with Stripe-grade Idempotency-Key guarantees and reorg-safe finality webhooks.",
    highlights: [
      "Native ERC-1271 support for Enterprise Safe Multisigs & Passkeys",
      "Batch open-keeper recurring billing with on-chain subscriber revoke",
      "Distributed skip-locked 8-tier exponential webhook delivery",
    ],
    ctaLabel: "Explore v3 API & SDK →",
    ctaHref: "/docs#api-quickstart",
  },
  {
    tag: "Silicon Economy · HTTP 402 (x402)",
    title: "Sub-2ms AI Agent & MCP Monetization",
    body: "Turn every API route, RAG knowledge base, or MCP server into an autonomous profit center. Accept per-call proofs or issue pre-funded x402 Session Passes for high-frequency agent swarms.",
    highlights: [
      "1 direct USDC settlement unlocks 1,000+ sub-2ms zero-gas calls",
      "Built-in Link ToS attestation & pre-proof OFAC/KYT agent screening",
      "Drop-in withZerohold402({ priceUsd: 0.005 }) TypeScript middleware",
    ],
    ctaLabel: "Monetize AI Agents →",
    ctaHref: "/docs#x402-agents",
  },
] as const;

const COMMERCIAL_TIERS = [
  {
    tier: "Starter · PLG Direct",
    price: "0 bps",
    sub: "SAAS_DIRECT default · Free forever",
    desc: "Instant self-serve non-custodial clearing for indie SaaS, solo founders, and open-source MCP developers.",
    features: [
      "0.00% on-chain protocol routing fee (100% Payer → Wallet)",
      "Unlimited Checkout Sessions & Reusable Payment Links (zh_pl_)",
      "5 mainnets (Base, Solana, Arbitrum, Polygon, BNB) + CEX .0001 rail",
      "OFAC SDN + Chainalysis On-Chain Sanctions Oracle shield",
    ],
    cta: "Start Free (0 bps) →",
    href: "/dashboard?onboarding=1",
    featured: false,
  },
  {
    tier: "Growth · Global Clearing",
    price: "15–35 bps",
    sub: "Or flat SaaS plan · Capped <= 100 bps",
    desc: "Multi-currency FX presentment, high-frequency x402 Agent Session Cloud, and automated invoice receipts.",
    features: [
      "10-currency presentment (EUR, GBP, JPY, SGD, HKD, AED & more)",
      "Sub-2ms x402 Agent Session Pass metering & budget orchestration",
      "Tamper-evident Cryptographic Tax Receipts (zh_rcpt_) & ERP CSV",
      "ERC-1271 Smart Account & Safe Multisig recurring mandates",
    ],
    cta: "Open Growth Workspace →",
    href: "/dashboard?onboarding=1",
    featured: true,
  },
  {
    tier: "Enterprise · Sovereign OS",
    price: "Custom Cap",
    sub: "Volume-capped clearing + SLA",
    desc: "Mission-critical clearing infrastructure for global platforms, AI hyperscalers, and cross-border marketplaces.",
    features: [
      "0% custody direct settlement into institutional Safe / Fireblocks vaults",
      "Real-time async KYT cluster scoring & compliance quarantine workflows",
      "Dedicated multi-region RPC indexers & custom webhook circuit-breakers",
      "GAAP / IFRS double-entry sub-ledger & priority engineering SLA",
    ],
    cta: "View Architecture Spec →",
    href: "/docs",
    featured: false,
  },
] as const;

const NETWORKS = [
  {
    chain: "Base · 8453",
    badge: "USDC & EURC 1:1 · ~6s",
    title: "Native EURC, x402 & ERC-7683 Hub",
    desc: "3-block finality for USDC and Circle EURC (1:1 Euro zero-FX with EIP-2612 permits), ERC-7683 Across/Relay cross-chain intent fills into a single Safe treasury, and ERC-1271 mandates.",
  },
  {
    chain: "Solana · Mainnet",
    badge: "USDC · USDT · EURC",
    title: "Zero-Contract 1-Leg Native SPL",
    desc: "Zero custom smart-contract attack surface. Ephemeral reference keys index finalized 100% direct USDC, USDT, and 1:1 Circle EURC Euro transfers in O(1).",
  },
  {
    chain: "Arbitrum One · 42161",
    badge: "ERC-7683 · < $0.005 gas",
    title: "Institutional DeFi & Intent L2",
    desc: "5-block rollup confirmation with Across SpokePool v3 ERC-7683 cross-chain intent routing, dual-RPC failover, and concurrency-locked exchange micro-fingerprints.",
  },
  {
    chain: "Polygon · BNB Chain",
    badge: "18-dec BigInt precision",
    title: "Emerging Market Stablecoin Reach",
    desc: "Pure BigInt NUMERIC(78,0) accounting eliminates floating-point rounding drift across 6-decimal and 18-decimal global USDC & USDT retail corridors.",
  },
] as const;

const STATS = [
  { value: "$0.00", label: "Protocol custody exposure" },
  { value: "10 Fiat", label: "Multi-currency FX presentment" },
  { value: "< 2ms", label: "x402 Agent Session Pass clearing" },
  { value: "5 Chains", label: "Base · Solana · Arbitrum · Polygon · BNB" },
] as const;

const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "How to clear global multi-currency and AI agent stablecoin payments with Zerohold",
  description:
    "Deploy non-custodial multi-currency checkout links, Idempotency-Key REST sessions, and sub-2ms x402 AI agent streams directly to your cold wallet or Safe multisig.",
  totalTime: "PT3M",
  step: ARCHITECTURE_LAYERS.map((s, idx) => ({
    "@type": "HowToStep",
    position: idx + 1,
    name: s.title,
    text: s.body,
    url: `${SITE.url}/#architecture`,
  })),
};

export default function ZeroholdHomePage() {
  const container = "max-w-[1340px] mx-auto px-6 sm:px-10 lg:px-14";
  const sectionTitle =
    "text-[34px] sm:text-[48px] font-normal tracking-[-0.034em] leading-[1.08]";

  return (
    <div className="relative min-h-screen text-zh-obsidian selection:bg-zh-emerald selection:text-white">
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />

      <LeadWebGLBackdrop />
      <HomeNavbar />

      <main className="relative z-10">
        {/* HERO — Global Sovereign Clearing Network Positioning + Interactive 3-Mode Terminal */}
        <section className={`${container} pt-[140px] sm:pt-[176px] pb-[76px]`}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full bg-white/85 border border-zh-border px-3.5 py-1.5 font-mono text-[11.5px] text-zh-emeraldDark shadow-sm">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>Global Non-Custodial Clearing &amp; Agentic Payment Network</span>
              </div>

              <h1 className="text-[42px] sm:text-[62px] xl:text-[68px] font-normal tracking-[-0.038em] leading-[1.04]">
                <span className="block text-zh-obsidian">Sovereign clearing for</span>
                <span className="block zh-gradient-text">internet &amp; AI commerce</span>
              </h1>

              <p className="text-[16.5px] sm:text-[18.5px] text-zh-slate leading-[1.6] max-w-[600px]">
                Price in <strong className="font-medium text-zh-obsidian">10 global currencies</strong> with{" "}
                <strong className="font-medium text-zh-emeraldDark">native Circle EURC 1:1 Euro clearing</strong> alongside USDC &amp; USDT,
                route any chain via <strong className="font-medium text-zh-obsidian">ERC-7683 intent solvers directly into a single Safe treasury</strong>,
                and monetize AI agents in <strong className="font-medium text-zh-emeraldDark">under 2ms</strong> via HTTP 402 session passes.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  href="/dashboard?onboarding=1"
                  className="zh-cta-pill rounded-full px-7 py-3.5 text-[14.5px] font-medium text-white transition active:scale-[0.99]"
                >
                  Start Clearing Free (0 bps) →
                </Link>
                <Link
                  href="/docs"
                  className="rounded-full bg-white/85 hover:bg-white backdrop-blur-lg border border-zh-border px-6 py-3.5 text-[14.5px] font-medium text-zh-obsidian transition"
                >
                  Explore v3 Architecture &amp; API
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-mono text-zh-slate pt-1">
                <span className="rounded-full bg-white/80 border border-zh-border px-3 py-1">
                  ✓ Native EURC 1:1 (Base &amp; Solana)
                </span>
                <span className="rounded-full bg-white/80 border border-zh-border px-3 py-1">
                  ✓ ERC-7683 Intents → Single Safe
                </span>
                <span className="rounded-full bg-white/80 border border-zh-border px-3 py-1">
                  ✓ USDC · USDT · Binance (.0001)
                </span>
              </div>
            </div>

            <div className="lg:col-span-6 min-w-0">
              <GlobalClearingLiveTerminal />
            </div>
          </div>
        </section>

        {/* STATS BAR */}
        <section aria-label="Key protocol metrics" className={`${container} pb-16`}>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-8 py-8 px-7 sm:px-10 rounded-[28px] zh-frosted-glass">
            {STATS.map((st) => (
              <div key={st.label}>
                <dt className="sr-only">{st.label}</dt>
                <dd className="font-mono text-[32px] sm:text-[40px] font-normal tabular-nums tracking-[-0.035em] text-zh-obsidian leading-none">
                  {st.value}
                </dd>
                <dd className="mt-2 text-[13.5px] text-zh-muted">{st.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* 4-LAYER SOVEREIGN CLEARING ARCHITECTURE */}
        <section id="architecture" aria-labelledby="arch-heading" className={`${container} py-20`}>
          <div className="max-w-[760px] mb-12">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              4-Layer Clearing Stack
            </p>
            <h2 id="arch-heading" className={sectionTitle}>
              Engineered like a bank ledger, <span className="zh-gradient-text">without ever holding your money</span>
            </h2>
            <p className="mt-4 text-[15.5px] text-zh-slate leading-[1.65]">
              Custodial processors freeze balances and attract honeypot risk; raw wallet scripts fail enterprise CFO audits and sanctions compliance. Zerohold unifies non-custodial settlement with a full financial operating system.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {ARCHITECTURE_LAYERS.map((item) => (
              <article
                key={item.layer}
                className="rounded-[28px] zh-frosted-glass-strong p-7 sm:p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                    <span className="font-mono text-[11.5px] font-semibold text-zh-obsidian">
                      {item.layer}
                    </span>
                    <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-semibold text-zh-emeraldDark">
                      {item.metric}
                    </span>
                  </div>
                  <h3 className="text-[22px] font-normal tracking-[-0.02em] text-zh-obsidian leading-snug">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-[14.5px] leading-[1.65] text-zh-slate">{item.body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* THREE PRODUCT PILLARS */}
        <section id="use-cases" aria-labelledby="use-cases-heading" className={`${container} py-20`}>
          <div className="max-w-[720px] mb-12">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              Unified Commerce Suite
            </p>
            <h2 id="use-cases-heading" className={sectionTitle}>
              One clearing network for <span className="zh-gradient-text">humans, enterprises &amp; AI agents</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {USE_CASES.map((uc) => (
              <article
                key={uc.title}
                className="rounded-[28px] zh-frosted-glass hover:bg-white/85 transition p-7 sm:p-8 flex flex-col justify-between"
              >
                <div>
                  <span className="inline-block rounded-full bg-white/90 border border-zh-border px-3 py-1 font-mono text-[11px] font-medium text-zh-emeraldDark">
                    {uc.tag}
                  </span>
                  <h3 className="mt-5 text-[23px] font-normal tracking-[-0.02em] text-zh-obsidian">
                    {uc.title}
                  </h3>
                  <p className="mt-3 text-[14.5px] leading-[1.62] text-zh-slate">{uc.body}</p>

                  <ul className="mt-5 space-y-2 text-[13.5px] text-zh-obsidian/90">
                    {uc.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <span className="text-zh-emeraldDark font-bold mt-0.5">✓</span>
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 pt-5 border-t border-zh-obsidian/10">
                  <Link
                    href={uc.ctaHref}
                    className="inline-flex items-center font-medium text-[14.5px] text-zh-obsidian hover:text-zh-emeraldDark transition"
                  >
                    {uc.ctaLabel}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* DEVELOPER INTEGRATION & COPYABLE v3 CODE */}
        <section
          id="developers"
          aria-labelledby="dev-heading"
          className={`${container} py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center`}
        >
          <div className="lg:col-span-5 space-y-5">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark">
              Mission-Critical Developer Ergonomics
            </p>
            <h2 id="dev-heading" className="text-[34px] sm:text-[46px] font-normal tracking-[-0.034em] leading-[1.08] text-zh-obsidian">
              Stripe-grade ergonomics, zero custodial lock-in
            </h2>
            <p className="text-[15px] text-zh-slate leading-[1.65]">
              Every mutating endpoint supports <code className="font-mono text-[13px] text-zh-obsidian">Idempotency-Key</code> replay protection.
              Webhooks claim events via distributed <code className="font-mono text-[13px] text-zh-obsidian">FOR UPDATE SKIP LOCKED</code> leases,
              and finalized orders emit verifiable <code className="font-mono text-[13px] text-zh-obsidian">zh_rcpt_</code> cryptographic invoices.
            </p>

            <ul className="space-y-2.5 text-[13.5px] text-zh-slate pt-1">
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>Typed prefixes: <code className="font-mono text-zh-obsidian">zh_mk_</code>, <code className="font-mono text-zh-obsidian">zh_cs_</code>, <code className="font-mono text-zh-obsidian">zh_pl_</code>, <code className="font-mono text-zh-obsidian">zh_rcpt_</code>, <code className="font-mono text-zh-obsidian">zh_x402_pass_</code></span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>Dual-RPC parentHash reorg rollback before webhook dispatch</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>RFC 6238 single-step TOTP 2FA lock on all bound payout wallets</span>
              </li>
            </ul>

            <div className="pt-3 flex flex-wrap gap-3">
              <Link
                href="/docs"
                className="zh-cta-pill rounded-full px-6 py-3 text-[14px] font-medium text-white transition"
              >
                Read Full API Reference →
              </Link>
              <Link
                href="/dashboard"
                className="rounded-full bg-white/85 hover:bg-white border border-zh-border px-6 py-3 text-[14px] font-medium text-zh-obsidian transition"
              >
                Open Merchant Console
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0">
            <DeveloperCodeTabs />
          </div>
        </section>

        {/* COMMERCIAL FLYWHEEL & SCALE ECONOMICS */}
        <section id="economics" aria-labelledby="econ-heading" className={`${container} py-20 space-y-12`}>
          <div className="max-w-[760px]">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              Transparent Commercial Architecture
            </p>
            <h2 id="econ-heading" className={sectionTitle}>
              Start at <span className="zh-gradient-text">0.00% on-chain fee</span>, scale to global enterprise RevOps
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {COMMERCIAL_TIERS.map((t) => (
              <article
                key={t.tier}
                className={`rounded-[28px] p-7 sm:p-8 flex flex-col justify-between ${
                  t.featured
                    ? "bg-zh-obsidian text-white shadow-zh-elevated ring-2 ring-zh-emerald/50"
                    : "zh-frosted-glass-strong text-zh-obsidian"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-xs font-semibold ${t.featured ? "text-emerald-300" : "text-zh-emeraldDark"}`}>
                      {t.tier}
                    </span>
                    {t.featured && (
                      <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        Global Scale
                      </span>
                    )}
                  </div>
                  <div className="mt-4 font-mono text-[36px] font-normal tabular-nums tracking-tight leading-none">
                    {t.price}
                  </div>
                  <div className={`mt-1.5 font-mono text-xs ${t.featured ? "text-slate-400" : "text-zh-muted"}`}>
                    {t.sub}
                  </div>
                  <p className={`mt-4 text-[14px] leading-relaxed ${t.featured ? "text-slate-300" : "text-zh-slate"}`}>
                    {t.desc}
                  </p>
                  <ul className="mt-5 space-y-2.5 text-[13px]">
                    {t.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className={t.featured ? "text-emerald-400 font-bold" : "text-zh-emeraldDark font-bold"}>✓</span>
                        <span className={t.featured ? "text-slate-200" : "text-zh-obsidian/90"}>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 pt-5 border-t border-current/10">
                  <Link
                    href={t.href}
                    className={`w-full inline-flex items-center justify-center rounded-full py-3 px-5 text-[13.5px] font-medium transition ${
                      t.featured
                        ? "bg-zh-emerald hover:bg-zh-emeraldDark text-zh-obsidian hover:text-white font-semibold"
                        : "bg-zh-obsidian hover:bg-zh-emeraldDark text-white"
                    }`}
                  >
                    {t.cta}
                  </Link>
                </div>
              </article>
            ))}
          </div>

          {/* SUPPORTED NETWORKS & ROI CALCULATOR */}
          <div id="networks" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pt-4">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {NETWORKS.map((n) => (
                <article
                  key={n.chain}
                  className="rounded-[26px] zh-frosted-glass p-7 hover:bg-white/85 transition"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12.5px] font-semibold text-zh-obsidian">{n.chain}</span>
                    <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-medium text-zh-emeraldDark">
                      {n.badge}
                    </span>
                  </div>
                  <h3 className="mt-5 text-[20px] font-normal tracking-[-0.02em] text-zh-obsidian">
                    {n.title}
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-[1.6] text-zh-slate">{n.desc}</p>
                </article>
              ))}
            </div>

            <div className="lg:col-span-4">
              <EconomicsCalculator />
            </div>
          </div>
        </section>

        <HomeFaq />

        {/* FOOTER */}
        <footer className="mt-8">
          <div className="px-4 sm:px-8 pb-10">
            <div className="max-w-[1380px] mx-auto rounded-[34px] zh-frosted-glass p-10 sm:p-14 relative overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 relative z-10 lg:pr-[220px]">
                {[
                  {
                    title: "Clearing Suite",
                    links: [
                      { label: "3-Minute Quickstart", href: "/docs" },
                      { label: "Create Workspace", href: "/dashboard?onboarding=1" },
                      { label: "Reusable Payment Links", href: "/docs#payment-links" },
                      { label: "Session & Link Lookup", href: CHECKOUT_URL },
                    ],
                  },
                  {
                    title: "Developers",
                    links: [
                      { label: "Multi-Currency & Idempotency", href: "/docs#api-quickstart" },
                      { label: "Webhook & Crypto Receipts", href: "/docs#webhooks" },
                      { label: "x402 Agent Session Passes", href: "/docs#x402-agents" },
                      { label: "LLM Specification (llms.txt)", href: "/llms.txt" },
                      { label: "Live Gateway Health (v3)", href: `${API_URL}/health` },
                    ],
                  },
                  {
                    title: "Treasury Console",
                    links: [
                      { label: "Overview & Multi-Currency", href: "/dashboard" },
                      { label: "Wallets, Safe & TOTP 2FA", href: "/dashboard/wallets" },
                      { label: "API Keys & Webhooks", href: "/dashboard/developers" },
                      { label: "Receipts & CSV Reconciliation", href: "/dashboard/payments" },
                      { label: "ERC-1271 & x402 Passes", href: "/dashboard/x402" },
                    ],
                  },
                  {
                    title: "Legal & Compliance",
                    links: [
                      { label: "Legal Overview", href: "/legal" },
                      { label: "Terms of Service", href: "/legal/terms" },
                      { label: "Privacy Policy", href: "/legal/privacy" },
                      { label: "Cookie Policy", href: "/legal/cookies" },
                      { label: "Acceptable Use Policy", href: "/legal/acceptable-use" },
                    ],
                  },
                ].map((col) => (
                  <div key={col.title}>
                    <div className="text-[13px] font-medium text-zh-muted mb-4">{col.title}</div>
                    <ul className="space-y-2.5 text-[14px] text-zh-obsidian">
                      {col.links.map((l) => (
                        <li key={l.label}>
                          {l.href.startsWith("/") ? (
                            <Link href={l.href} className="hover:text-zh-emeraldDark transition">
                              {l.label}
                            </Link>
                          ) : (
                            <a
                              href={l.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-zh-emeraldDark transition"
                            >
                              {l.label}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="hidden lg:block absolute right-12 top-1/2 -translate-y-1/2" aria-hidden="true">
                <ZeroholdRibbonLogo size={190} watermark />
              </div>
            </div>
          </div>

          <div className="bg-white/95 backdrop-blur-md border-t border-zh-border px-6 sm:px-12 lg:px-20 py-8">
            <div className="max-w-[1380px] mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-zh-muted">
                <span className="flex items-center gap-2">
                  <ZeroholdRibbonLogo size={20} />
                  <span className="font-semibold text-zh-obsidian">Zerohold v3</span>
                </span>
                <span>·</span>
                <span>0% custody · 10-currency FX · ERC-1271 &amp; x402 clearing · HTTP 451 compliance</span>
                <span>·</span>
                <span>
                  © 2026{" "}
                  <a
                    href="https://mosiken.org"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-zh-obsidian"
                  >
                    Mosiken LLC
                  </a>
                </span>
              </div>
              <MosikenBadge />
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
