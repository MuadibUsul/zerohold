import Link from "next/link";
import { LeadWebGLBackdrop } from "@/components/LeadWebGLBackdrop";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { HomeFaq } from "@/components/HomeFaq";
import {
  DeveloperCodeTabs,
  EconomicsCalculator,
  HomeNavbar,
} from "@/components/HomeInteractiveIslands";
import { API_URL, CHECKOUT_URL } from "@/lib/api";
import { SITE } from "@/lib/site";

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    time: "30 seconds",
    title: "Bind your public payout wallet",
    body: "Enter your public EVM or Solana receiving address (EOA, Ledger cold wallet, or Safe multisig — never a private key). Receive your zh_mk_live_ API key immediately.",
    badge: "0% custody · TOTP 2FA wallet lock",
  },
  {
    step: "02",
    time: "Zero code or 1 API call",
    title: "Share a Payment Link or call POST /sessions",
    body: "Generate a hosted checkout link directly inside the Console for invoices and plans, or create sessions programmatically with 5 lines of REST or @zerohold/sdk.",
    badge: "zh_cs_live_ hosted checkout URL",
  },
  {
    step: "03",
    time: "2–12s finality",
    title: "Settle 100% direct + verify webhook",
    body: "Buyers pay via 1-click browser wallet or direct Binance / OKX withdrawal straight into your wallet. Zerohold confirms chain finality and delivers a signed HMAC webhook.",
    badge: "Zerohold-Signature HMAC-SHA256",
  },
] as const;

const USE_CASES = [
  {
    tag: "No-Code · Instant",
    title: "Hosted Payment Links & Invoices",
    body: "Accept USDC and USDT without writing backend code. Create a shareable checkout URL in the Console — buyers choose MetaMask, Rabby, Phantom, or direct Binance/OKX QR transfer.",
    highlights: [
      "Works immediately on Base, Solana, Arbitrum, Polygon & BNB",
      "4-decimal micro-fingerprint (.0001) matches CEX withdrawals automatically",
      "Export clean CSV reconciliation statements anytime",
    ],
    ctaLabel: "Create a Payment Link →",
    ctaHref: "/dashboard?onboarding=1",
  },
  {
    tag: "SaaS & E-Commerce · REST / SDK",
    title: "Automated Checkout & Signed Webhooks",
    body: "Embed deterministic stablecoin billing into any Next.js, Node.js, Python, or Go backend. Fulfill subscriptions and orders automatically upon reorg-safe block confirmation.",
    highlights: [
      "100% of funds route Payer → Merchant (0 bps SAAS_DIRECT default)",
      "Dual-RPC reorg scanner prevents premature unconfirmed fulfillment",
      "Built-in OFAC SDN, on-chain oracle & KYT quarantine screening",
    ],
    ctaLabel: "Read 5-Line API Guide →",
    ctaHref: "/docs#api-quickstart",
  },
  {
    tag: "AI Agents & Recurring · x402",
    title: "HTTP 402 Agent Gate & Open Mandates",
    body: "Monetize MCP tool servers and AI inference APIs per request with HTTP 402 challenges, or run recurring billing via permissionless EIP-712 mandates with zero admin lock-in.",
    highlights: [
      "withZerohold402({ priceUsd: 0.005 }) drop-in middleware",
      "Pre-proof payer screening & replay-guarded nonces",
      "Subscribers can revoke recurring mandates directly on-chain anytime",
    ],
    ctaLabel: "Explore x402 & Mandates →",
    ctaHref: "/docs#x402-agents",
  },
] as const;

const NETWORKS = [
  {
    chain: "Base · 8453",
    badge: "< $0.003 gas · ~6s",
    title: "USDC & Direct Wallet / CEX",
    desc: "3-block finality threshold with EIP-2612 single-signature wallet support, direct ERC-20 settlement, and Chainalysis oracle screening.",
  },
  {
    chain: "Solana · Mainnet",
    badge: "< $0.001 gas · ~12s",
    title: "1-Leg Native SPL Transfer",
    desc: "Zero custom smart-contract attack surface. Ephemeral reference keys index finalized 100% direct USDC & USDT transfers in O(1).",
  },
  {
    chain: "Arbitrum One · 42161",
    badge: "< $0.005 gas · ~2s",
    title: "USDC & USDT0 L2 Clearing",
    desc: "5-block rollup confirmation check with dual-RPC automatic failover and concurrency-locked exchange micro-fingerprints.",
  },
  {
    chain: "Polygon · BNB Chain",
    badge: "18-dec BigInt precision",
    title: "Global Retail Stablecoin Reach",
    desc: "Pure BigInt NUMERIC(78,0) accounting eliminates floating-point rounding drift across 6-decimal and 18-decimal stablecoins.",
  },
] as const;

const STATS = [
  { value: "$0.00", label: "Protocol custody balance" },
  { value: "0 bps", label: "Default SAAS_DIRECT routing fee" },
  { value: "5 Chains", label: "Base, Solana, Arbitrum, Polygon, BNB" },
  { value: "60 sec", label: "Self-serve wallet to live checkout" },
] as const;

const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "How to accept non-custodial USDC and USDT payments with Zerohold",
  description:
    "Set up direct-to-wallet stablecoin checkout links or REST API webhooks in under three minutes without giving up custody.",
  totalTime: "PT3M",
  step: HOW_IT_WORKS_STEPS.map((s, idx) => ({
    "@type": "HowToStep",
    position: idx + 1,
    name: s.title,
    text: s.body,
    url: `${SITE.url}/#how-it-works`,
  })),
};

export default function ZeroholdHomePage() {
  const container = "max-w-[1320px] mx-auto px-6 sm:px-12 lg:px-16";
  const sectionTitle =
    "text-[36px] sm:text-[52px] font-normal tracking-[-0.034em] leading-[1.08]";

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
        {/* HERO — Immediate clarity on what Zerohold does and how to start */}
        <section
          className={`${container} pt-[168px] sm:pt-[206px] pb-[96px] min-h-[86vh] flex flex-col justify-center`}
        >
          <div className="max-w-[820px]">
            <p className="font-mono text-[12px] sm:text-[12.5px] uppercase tracking-[0.08em] text-zh-emeraldDark mb-5">
              Non-Custodial Stablecoin Checkout &amp; Routing Infrastructure
            </p>
            <h1 className="text-[46px] sm:text-[72px] lg:text-[84px] font-normal tracking-[-0.038em] leading-[1.04]">
              <span className="block text-zh-obsidian">Accept USDC &amp; USDT</span>
              <span className="block zh-gradient-text">directly in your wallet</span>
            </h1>

            <p className="mt-6 text-[17.5px] sm:text-[20px] text-zh-slate leading-[1.55] max-w-[640px]">
              Generate a no-code payment link in 30 seconds or integrate our 5-line API. Customer funds settle{" "}
              <strong className="font-medium text-zh-obsidian">100% directly from payer to your cold wallet</strong> —
              zero custody pools, zero private keys shared, and 0.00% on-chain protocol fee in default{" "}
              <code className="font-mono text-[15px] text-zh-emeraldDark">SAAS_DIRECT</code> mode.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Link
                href="/dashboard?onboarding=1"
                className="zh-cta-pill rounded-full px-7 py-3.5 text-[15px] font-medium text-white transition active:scale-[0.99]"
              >
                Create Free Workspace &amp; Payment Link →
              </Link>
              <Link
                href="/docs"
                className="rounded-full bg-white/80 hover:bg-white backdrop-blur-lg border border-zh-border px-7 py-3.5 text-[15px] font-medium text-zh-obsidian transition"
              >
                Read 3-Minute Quickstart
              </Link>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-2.5 text-[12.5px] font-mono text-zh-slate">
              <span className="rounded-full bg-white/75 border border-zh-border px-3.5 py-1.5">
                ✓ Browser Wallets (MetaMask · Rabby · Phantom)
              </span>
              <span className="rounded-full bg-white/75 border border-zh-border px-3.5 py-1.5">
                ✓ Direct Binance &amp; OKX Transfers
              </span>
              <span className="rounded-full bg-white/75 border border-zh-border px-3.5 py-1.5">
                ✓ Signed HMAC Webhooks
              </span>
            </div>
          </div>
        </section>

        {/* STATS BAR */}
        <section aria-label="Key protocol metrics" className={`${container} pb-16`}>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-8 py-8 px-7 sm:px-10 rounded-[28px] zh-frosted-glass">
            {STATS.map((st) => (
              <div key={st.label}>
                <dt className="sr-only">{st.label}</dt>
                <dd className="font-mono text-[32px] sm:text-[42px] font-normal tabular-nums tracking-[-0.035em] text-zh-obsidian leading-none">
                  {st.value}
                </dd>
                <dd className="mt-2 text-[13.5px] text-zh-muted">{st.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* HOW IT WORKS IN 3 STEPS — Zero cognitive friction */}
        <section id="how-it-works" aria-labelledby="how-heading" className={`${container} py-20`}>
          <div className="max-w-[680px] mb-12">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              How It Works
            </p>
            <h2 id="how-heading" className={sectionTitle}>
              From public wallet address to <span className="zh-gradient-text">live checkout in 3 steps</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <article
                key={item.step}
                className="rounded-[28px] zh-frosted-glass-strong p-7 sm:p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 mb-6">
                    <span className="h-10 w-10 rounded-full bg-zh-obsidian text-white font-mono text-[13px] font-medium flex items-center justify-center">
                      {item.step}
                    </span>
                    <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-medium text-zh-emeraldDark">
                      {item.time}
                    </span>
                  </div>
                  <h3 className="text-[22px] font-normal tracking-[-0.02em] text-zh-obsidian leading-snug">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-[14.5px] leading-[1.65] text-zh-slate">{item.body}</p>
                </div>

                <div className="mt-6 pt-4 border-t border-zh-obsidian/10 font-mono text-[11.5px] text-zh-muted">
                  {item.badge}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* THREE CLEAR USE-CASE TRACKS */}
        <section id="use-cases" aria-labelledby="use-cases-heading" className={`${container} py-20`}>
          <div className="max-w-[680px] mb-12">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              Choose Your Integration Track
            </p>
            <h2 id="use-cases-heading" className={sectionTitle}>
              Start with a link today, <span className="zh-gradient-text">automate via API anytime</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {USE_CASES.map((uc) => (
              <article
                key={uc.title}
                className="rounded-[28px] zh-frosted-glass hover:bg-white/80 transition p-7 sm:p-8 flex flex-col justify-between"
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

        {/* DEVELOPER INTEGRATION & COPYABLE CODE */}
        <section
          id="developers"
          aria-labelledby="dev-heading"
          className={`${container} py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center`}
        >
          <div className="lg:col-span-5 space-y-5">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark">
              Developer Experience
            </p>
            <h2 id="dev-heading" className="text-[36px] sm:text-[48px] font-normal tracking-[-0.034em] leading-[1.08] text-zh-obsidian">
              Integrate in 3 copy-paste blocks
            </h2>
            <p className="text-[15.5px] text-zh-slate leading-[1.65]">
              Create a session, redirect your customer to Hosted Checkout, and verify the{" "}
              <code className="font-mono text-[13.5px] text-zh-obsidian">Zerohold-Signature</code> webhook header.
              No Web3 wallet RPC plumbing, reorg state machines, or ABI encoding needed in your app.
            </p>

            <ul className="space-y-2.5 text-[14px] text-zh-slate pt-1">
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>Native <code className="font-mono text-zh-obsidian">zh_mk_</code>, <code className="font-mono text-zh-obsidian">zh_cs_</code>, and <code className="font-mono text-zh-obsidian">zh_whsec_</code> resource IDs</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>Automatic compliance quarantine suppresses tainted webhooks</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-zh-emerald" />
                <span>8-tier exponential webhook retry + 1-click replay in Console</span>
              </li>
            </ul>

            <div className="pt-3 flex flex-wrap gap-3">
              <Link
                href="/docs"
                className="zh-cta-pill rounded-full px-6 py-3 text-[14.5px] font-medium text-white transition"
              >
                Full Quickstart &amp; API Docs →
              </Link>
              <Link
                href="/dashboard"
                className="rounded-full bg-white/80 hover:bg-white border border-zh-border px-6 py-3 text-[14.5px] font-medium text-zh-obsidian transition"
              >
                Open Console
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0">
            <DeveloperCodeTabs />
          </div>
        </section>

        {/* SUPPORTED NETWORKS & ECONOMICS */}
        <section id="networks" aria-labelledby="networks-heading" className={`${container} py-20`}>
          <div className="max-w-[700px] mb-12">
            <p className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-2.5">
              Supported Networks &amp; Economics
            </p>
            <h2 id="networks-heading" className={sectionTitle}>
              Whitelisted stablecoins across <span className="zh-gradient-text">five high-speed mainnets</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {NETWORKS.map((n) => (
                <article
                  key={n.chain}
                  className="rounded-[26px] zh-frosted-glass p-7 hover:bg-white/80 transition"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12.5px] font-medium text-zh-obsidian">{n.chain}</span>
                    <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-medium text-zh-emeraldDark">
                      {n.badge}
                    </span>
                  </div>
                  <h3 className="mt-5 text-[21px] font-normal tracking-[-0.02em] text-zh-obsidian">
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
                    title: "Getting Started",
                    links: [
                      { label: "3-Minute Quickstart", href: "/docs" },
                      { label: "Create Workspace", href: "/dashboard?onboarding=1" },
                      { label: "No-Code Payment Links", href: "/docs#payment-links" },
                      { label: "Session Lookup", href: CHECKOUT_URL },
                    ],
                  },
                  {
                    title: "Developers",
                    links: [
                      { label: "REST API & Node SDK", href: "/docs#api-quickstart" },
                      { label: "Webhook Verification", href: "/docs#webhooks" },
                      { label: "HTTP 402 (x402) Agents", href: "/docs#x402-agents" },
                      { label: "LLM Specification (llms.txt)", href: "/llms.txt" },
                      { label: "Live Gateway Health", href: `${API_URL}/health` },
                    ],
                  },
                  {
                    title: "Security & Console",
                    links: [
                      { label: "Merchant Console", href: "/dashboard" },
                      { label: "Wallets & TOTP 2FA", href: "/dashboard/wallets" },
                      { label: "API Keys & Webhooks", href: "/dashboard/developers" },
                      { label: "Payments & CSV Export", href: "/dashboard/payments" },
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
                  <span className="font-semibold text-zh-obsidian">Zerohold</span>
                </span>
                <span>·</span>
                <span>0% custody · SAAS_DIRECT 0 bps default · HTTP 451 geo-compliance</span>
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
