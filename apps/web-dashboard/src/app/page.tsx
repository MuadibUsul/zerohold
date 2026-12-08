"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LeadWebGLBackdrop } from "@/components/LeadWebGLBackdrop";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { HomeFaq } from "@/components/HomeFaq";
import { API_URL } from "@/lib/api";

const HERO_WORDS = ["Infrastructure", "Technology", "Settlement", "Agentic Rails"] as const;

interface ProductPillar {
  id: string;
  title: string;
  description: string;
  flyoutLinks: Array<{
    label: string;
    sublabel: string;
    action: " x402" | "checkout_pro" | "checkout_scale" | "console" | "sandbox" | "wallets";
  }>;
}

const PRODUCT_PILLARS: ProductPillar[] = [
  {
    id: "agentic",
    title: "Agentic x402 Finance",
    description:
      "Monetize AI inference endpoints and MCP tool servers at $0.005 per invocation. Autonomous agents receive standard HTTP 402 challenges and settle sub-cent Base or Solana USDC proofs in milliseconds.",
    flyoutLinks: [
      {
        label: "Execute Live $0.005 Agent Call",
        sublabel: "Test real HTTP 402 → Base USDC → 200 OK roundtrip",
        action: " x402",
      },
      {
        label: "Inspect x402 Receipt Stream",
        sublabel: "View replay-guarded agent nonces in Console",
        action: "console",
      },
    ],
  },
  {
    id: "router",
    title: "Zero-Balance Permit Router",
    description:
      "Single-signature EIP-2612 USDC checkout with try/catch mempool front-running immunity. Splits 99.6% directly into your cold wallet and 0.4% to protocol routing in one atomic block—0.00 contract balance.",
    flyoutLinks: [
      {
        label: "Launch $149 Permit Checkout",
        sublabel: "Interactive EIP-712 signed OrderQuote session",
        action: "checkout_pro",
      },
      {
        label: "SaaS Webhook Plan Sandbox",
        sublabel: "End-to-end HMAC callback activation demo",
        action: "sandbox",
      },
    ],
  },
  {
    id: "direct",
    title: "Exchange Micro-Fingerprint",
    description:
      "Accept direct withdrawals from Binance, OKX, and Coinbase straight into your main wallet. PostgreSQL partial unique indexes lock a unique 4-decimal tail (.0001–.4999) across 4,999 concurrent orders.",
    flyoutLinks: [
      {
        label: "Generate Live CEX QR Session",
        sublabel: "Lock a live .0001 concurrency slot & SVG QR",
        action: "checkout_pro",
      },
      {
        label: "Credit Tank Dual-Rail Ledger",
        sublabel: "$5 free starter quota ($1,250 zero-fee GMV)",
        action: "console",
      },
    ],
  },
  {
    id: "solana",
    title: "Solana O(1) Atomic Split",
    description:
      "Zero custom Rust contract risk. Packs two native SPL TransferChecked legs with an ephemeral read-only Reference Pubkey for O(1) finalized transaction lookup in seconds.",
    flyoutLinks: [
      {
        label: "Test Solana USDC Atomic Split",
        sublabel: "< $0.001 buyer gas · finalized commitment",
        action: "checkout_scale",
      },
      {
        label: "Bind Multi-Chain Cold Wallets",
        sublabel: "Protected by RFC 6238 TOTP 2FA tamper lock",
        action: "wallets",
      },
    ],
  },
  {
    id: "subscriptions",
    title: "Bounded SaaS Subscriptions",
    description:
      "Non-custodial recurring billing powered by ZeroholdSubscriptionRouter. Subscribers sign strict maxAmountPerPeriod caps with 30-day epoch locks and one-click on-chain revocation.",
    flyoutLinks: [
      {
        label: "Manage Recurring Mandates",
        sublabel: "Create & revoke bounded 30-day allowances",
        action: "console",
      },
      {
        label: "Launch Scale Plan ($599/mo)",
        sublabel: "Saves $15.28 per invoice vs. 2.9% card rails",
        action: "checkout_scale",
      },
    ],
  },
];

const API_SNIPPETS = [
  {
    id: "curl",
    label: "cURL REST",
    lines: [
      `curl --request POST \\`,
      `  --url https://api.zerohold.dev/v1/checkout/sessions \\`,
      `  --header 'Authorization: Bearer sk_live_zerohold_9f8a...' \\`,
      `  --header 'Content-Type: application/json' \\`,
      `  --data '{`,
      `    "amount_usd": "149.00",`,
      `    "client_reference_id": "ord_acme_42",`,
      `    "description": "Acme Cloud Pro Plan",`,
      `    "rail_preference": "DUAL_PERMIT_AND_DIRECT",`,
      `    "settlement": {`,
      `      "custody": "ZERO_BALANCE_ATOMIC",`,
      `      "merchant_share_bps": 9960,`,
      `      "routing_fee_bps": 40,`,
      `      "ofac_oracle_base": "0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B"`,
      `    },`,
      `    "success_url": "https://acme.example/billing?paid=1",`,
      `    "cancel_url": "https://acme.example/billing"`,
      `  }'`,
    ],
  },
  {
    id: "sdk",
    label: "@zerohold/sdk",
    lines: [
      `import Zerohold, { withZerohold402 } from "@zerohold/sdk";`,
      ``,
      `const zerohold = new Zerohold(process.env.ZEROHOLD_SECRET_KEY!);`,
      ``,
      `// 1:1 drop-in migration from stripe.checkout.sessions.create()`,
      `const session = await zerohold.checkout.sessions.create({`,
      `  amount_usd: "149.00",`,
      `  client_reference_id: "ord_acme_42",`,
      `  success_url: "https://acme.example/billing?paid=1",`,
      `  cancel_url: "https://acme.example/billing",`,
      `});`,
      ``,
      `// 3-line HTTP 402 AI Agent micropayment gatekeeper ($0.005/call)`,
      `export const POST = withZerohold402({ priceUsd: 0.005 })(`,
      `  async (_req, receipt) => Response.json({ paidBy: receipt.payerAddress })`,
      `);`,
    ],
  },
  {
    id: "solidity",
    label: "ZeroholdRouter.sol",
    lines: [
      `function payOrderWithPermit(`,
      `    OrderQuote calldata quote,`,
      `    bytes calldata quoteSignature,`,
      `    PermitInput calldata permitSig`,
      `) external nonReentrant {`,
      `    // Immune to mempool permit front-running DoS:`,
      `    try IERC20Permit(quote.token).permit(`,
      `        msg.sender, address(this), quote.totalAmount,`,
      `        permitSig.deadline, permitSig.v, permitSig.r, permitSig.s`,
      `    ) {} catch {}`,
      ``,
      `    // 99.6% -> Merchant Cold Wallet, 0.4% -> Fee Cold Wallet`,
      `    // Post-block contract balance invariant: 0 wei`,
      `    _settle(quote, quoteSignature);`,
      `}`,
    ],
  },
] as const;

export default function ZeroholdLeadHomePage() {
  const [scrolled, setScrolled] = useState(false);
  const [wordIndex, setWordIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setWordIndex((prev) => (prev + 1) % HERO_WORDS.length), 4200);
    return () => clearInterval(timer);
  }, []);
  const [expandedPillar, setExpandedPillar] = useState<string>("agentic");
  const [monthlyGmv, setMonthlyGmv] = useState<number>(150_000);
  const [activeSnippet, setActiveSnippet] = useState<string>("curl");
  const [launchingCheckout, setLaunchingCheckout] = useState(false);

  const [x402Running, setX402Running] = useState(false);
  const [x402Trace, setX402Trace] = useState<{
    step1Status: number;
    challengeNonce: string;
    priceUsd: string;
    step2Status: number;
    output: string;
    latencyMs: number;
  } | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const txCount = Math.max(1, Math.round(monthlyGmv / 149));
  const legacyCardMonthly = monthlyGmv * 0.029 + txCount * 0.3;
  const zeroholdMonthly = monthlyGmv * 0.004;
  const annualSaved = Math.round((legacyCardMonthly - zeroholdMonthly) * 12);

  async function launchLiveCheckout(amountUsd = "149.00", plan = "pro") {
    setLaunchingCheckout(true);
    try {
      const res = await fetch(`${API_URL}/v1/checkout/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount_usd: amountUsd,
          client_reference_id: `ord_${Date.now()}`,
          customer_email: "treasury@acme.example",
          description: `Acme Cloud ${plan.toUpperCase()} Plan`,
          metadata: { plan },
          success_url: "http://localhost:3000/demo/saas-billing?paid=1",
          cancel_url: "http://localhost:3000",
        }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } finally {
      setLaunchingCheckout(false);
    }
  }

  async function runLiveX402AgentDemo() {
    setX402Running(true);
    const t0 = performance.now();
    try {
      const res1 = await fetch(`${API_URL}/v1/demo/mcp-ai-inference`, { method: "POST" });
      const body1 = await res1.json();
      const challenge = body1.error?.challenge;

      const proofPayload = {
        protocol: "x402-zerohold-v1",
        nonce: challenge.nonce,
        chain: "base",
        payerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        priceMicroUsd: challenge.priceMicroUsd,
        txHashOrSignature: `0x402base_${Date.now().toString(16)}`,
        timestampUnix: Math.floor(Date.now() / 1000),
      };
      const base64UrlProof = btoa(JSON.stringify(proofPayload))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

      const res2 = await fetch(`${API_URL}/v1/demo/mcp-ai-inference`, {
        method: "POST",
        headers: { "x-zerohold-402-payment": base64UrlProof },
      });
      const body2 = await res2.json();

      setX402Trace({
        step1Status: res1.status,
        challengeNonce: challenge.nonce,
        priceUsd: challenge.priceUsd,
        step2Status: res2.status,
        output: body2.output,
        latencyMs: Math.round(performance.now() - t0),
      });
    } finally {
      setX402Running(false);
    }
  }

  function handleFlyoutAction(
    action: ProductPillar["flyoutLinks"][number]["action"],
  ) {
    if (action === " x402") {
      runLiveX402AgentDemo();
    } else if (action === "checkout_pro") {
      launchLiveCheckout("149.00", "pro");
    } else if (action === "checkout_scale") {
      launchLiveCheckout("599.00", "scale");
    } else if (action === "sandbox") {
      window.location.href = "/demo/saas-billing";
    } else if (action === "wallets") {
      window.location.href = "/dashboard/wallets";
    } else {
      window.location.href = "/dashboard";
    }
  }

  const currentPillar =
    PRODUCT_PILLARS.find((p) => p.id === expandedPillar) ?? PRODUCT_PILLARS[0]!;
  const currentSnippet =
    API_SNIPPETS.find((s) => s.id === activeSnippet) ?? API_SNIPPETS[0]!;


  const PLATFORM_POINTS = [
    {
      label: "Zero-balance invariant",
      body: "Every payment splits in one atomic transaction — 99.6% straight into your own wallet, 0.4% to protocol routing. The router ends every block holding nothing.",
      detail: "ZeroholdRouter.sol · 0.00 balance per block · no withdraw() · no Ownable",
    },
    {
      label: "Composable by design",
      body: "Wallet checkout and exchange transfers, side by side. Customers sign once with a wallet permit, or send directly from Binance or OKX — no address-sweeping gas traps as you scale.",
      detail: "EIP-2612 single-signature permit · concurrency-locked .0001 amount fingerprints",
    },
    {
      label: "Fail-closed sanctions shield",
      body: "EVM wallets are screened live against Chainalysis on-chain sanctions oracles and Solana addresses against OFAC SDN lists — failing closed on outages, holding flagged transfers for review, and locking payout edits behind two-factor approval.",
      detail: "Base 0x3A91…739B · EVM 0x40C5…C8fb · fail-closed · RFC 6238 TOTP",
    },
  ];

  const STATS = [
    { value: "$0.00", label: "Contract custody pool" },
    { value: "0.40%", label: "Pure routing fee · cap 2%" },
    { value: "4,999", label: "Concurrent exchange payment slots" },
    { value: "< 6s", label: "Reorg-safe Base L2 finality" },
  ];

  const NETWORKS = [
    {
      chain: "Base Mainnet · 8453",
      badge: "< $0.003 gas · ~6s",
      title: "Native EIP-2612 USDC",
      desc: "Single-signature, approval-free checkout with 3-block reorg finality and dual-RPC automatic failover.",
      offset: "",
    },
    {
      chain: "Solana · Mainnet-Beta",
      badge: "< $0.001 gas · 0-contract",
      title: "Atomic 2-leg SPL split",
      desc: "Zero custom Rust contract surface. Ephemeral reference keys verify finalized USDC & USDT splits in O(1).",
      offset: "sm:mt-10",
    },
    {
      chain: "Arbitrum One · 42161",
      badge: "< $0.005 gas · ~2s",
      title: "L2 USDC & USDT0",
      desc: "5-block rollup confirmation threshold, with intent-based bridging from ETH or Optimism assets.",
      offset: "",
    },
    {
      chain: "Polygon 137 · BNB 56",
      badge: "18-decimal BigInt guard",
      title: "Zero-float precision engine",
      desc: "NUMERIC(78,0) storage and pure BigInt math eliminate 18-decimal BNB USDT rounding errors on exchange transfers.",
      offset: "sm:mt-10",
    },
  ];

  const container = "max-w-[1320px] mx-auto px-6 sm:px-12 lg:px-16";
  const sectionTitle = "text-[40px] sm:text-[56px] font-normal tracking-[-0.034em] leading-[1.08]";

  return (
    <div className="relative min-h-screen text-[#0A2540] selection:bg-[#635BFF] selection:text-white">
      <LeadWebGLBackdrop />

      {/* NAV — transparent at top, frosted pill on scroll */}
      <div className="fixed top-0 inset-x-0 z-50 pointer-events-none">
        <div
          className={`pointer-events-auto mx-auto transition-all duration-300 flex items-center justify-between ${
            scrolled
              ? "max-w-[1300px] mt-3 mx-3 sm:mx-auto rounded-full lead-frosted-glass-strong shadow-lead-nav px-5 sm:px-7 h-[64px]"
              : "max-w-[1380px] px-6 sm:px-10 h-[84px] bg-transparent"
          }`}
        >
          <Link href="/" className="flex items-center gap-2.5">
            <ZeroholdRibbonLogo size={28} />
            <span className="text-[22px] font-medium tracking-[-0.03em] text-[#0A2540]">Zerohold</span>
          </Link>

          <nav className="hidden md:flex items-center gap-10 text-[15px] text-[#0A2540]">
            <a href="#platform" className="hover:text-[#635BFF] transition">Platform</a>
            <a href="#products" className="hover:text-[#635BFF] transition">Products</a>
            <a href="#networks" className="hover:text-[#635BFF] transition">Networks</a>
            <a href="#developers" className="hover:text-[#635BFF] transition">Developers</a>
            <a href="#faq" className="hover:text-[#635BFF] transition">FAQ</a>
          </nav>

          <Link
            href="/dashboard"
            className="lead-cta-pill rounded-full px-7 py-2.5 text-[14px] font-medium text-white transition active:scale-[0.98]"
          >
            Console
          </Link>
        </div>
      </div>

      <main className="relative z-10">
        {/* HERO — monumental type, open right stage for the glass sculpture */}
        <section className={`${container} pt-[190px] sm:pt-[230px] pb-[120px] min-h-[92vh] flex flex-col justify-center`}>
          <div className="max-w-[780px]">
            <p className="text-[15px] text-[#697386] mb-5 tracking-[-0.01em]">Welcome to Zerohold</p>
            <h1 className="text-[52px] sm:text-[76px] lg:text-[92px] font-normal tracking-[-0.038em] leading-[1.03]">
              <span key={HERO_WORDS[wordIndex]} className="block lead-gradient-text animate-[fadeIn_0.6s_ease-out]">
                {HERO_WORDS[wordIndex]}
              </span>
              <span className="block text-[#0A2540]">without custody</span>
            </h1>

            <p className="mt-7 text-[18px] sm:text-[20px] text-[#425466] leading-[1.5] max-w-[560px]">
              Accept USDC and USDT that settle straight into your own wallet. Trusted by AI SaaS and global developer teams —
              zero custody pools, zero enterprise KYB, 0.40% pure routing.
            </p>

            <div className="mt-10 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => launchLiveCheckout("149.00", "pro")}
                disabled={launchingCheckout}
                className="lead-cta-pill rounded-full px-7 py-3.5 text-[15px] font-medium text-white transition disabled:opacity-60"
              >
                {launchingCheckout ? "Starting session…" : "Try live checkout ($149) →"}
              </button>
              <Link
                href="/dashboard"
                className="rounded-full bg-white/55 hover:bg-white/85 backdrop-blur-lg border border-white/80 px-7 py-3.5 text-[15px] text-[#0A2540] transition"
              >
                60s zero-KYB onboarding
              </Link>
            </div>
          </div>
        </section>

        {/* PLATFORM — frameless editorial rows on the atmosphere */}
        <section id="platform" className={`${container} py-24`}>
          <div className="max-w-[820px]">
            <h2 className={`${sectionTitle} mb-14`}>
              <span className="block text-[#0A2540]">Meet the protocol</span>
              <span className="block lead-gradient-text">designed for zero custody</span>
            </h2>

            <div className="border-t lead-hairline">
              {PLATFORM_POINTS.map((row) => (
                <div key={row.label} className="py-10 border-b lead-hairline grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-6">
                  <div className="sm:col-span-4 text-[15px] text-[#697386] pt-1.5">{row.label}</div>
                  <div className="sm:col-span-8">
                    <p className="text-[21px] sm:text-[24px] text-[#0A2540] leading-[1.4] tracking-[-0.018em]">{row.body}</p>
                    <p className="mt-4 font-mono text-[12px] text-[#697386]">{row.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* STATS — monumental, frameless */}
        <section className={`${container} py-20`}>
          <p className="text-[30px] sm:text-[42px] font-normal tracking-[-0.03em] leading-[1.18] text-[#0A2540] max-w-[860px] mb-16">
            Supporting the software platforms that clear global stablecoins, automate recurring mandates, and power agentic
            commerce.
          </p>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-10 pt-8 border-t lead-hairline">
            {STATS.map((st) => (
              <div key={st.label}>
                <dt className="sr-only">{st.label}</dt>
                <dd className="text-[46px] sm:text-[60px] font-normal tabular-nums tracking-[-0.035em] text-[#0A2540] leading-none">
                  {st.value}
                </dd>
                <dd className="mt-3 text-[14px] text-[#697386]">{st.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* PRODUCTS — interactive, so it earns a card */}
        <section id="products" className={`${container} py-24`}>
          <div className="max-w-[560px] mb-12">
            <h2 className="text-[48px] sm:text-[62px] font-normal tracking-[-0.035em] text-[#0A2540] leading-none mb-5">
              Products
            </h2>
            <p className="text-[17px] text-[#425466] leading-[1.55]">
              Built to support any Web3 or AI SaaS business model — our non-custodial rails embed programmable settlement
              directly into your stack.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-3" role="tablist" aria-label="Products">
              {PRODUCT_PILLARS.map((pillar) => {
                const isOpen = expandedPillar === pillar.id;
                return (
                  <button
                    key={pillar.id}
                    type="button"
                    role="tab"
                    aria-selected={isOpen}
                    onClick={() => setExpandedPillar(pillar.id)}
                    className={`w-full text-left rounded-full px-7 py-4 flex items-center justify-between gap-4 transition ${
                      isOpen ? "lead-frosted-glass-strong" : "lead-frosted-glass hover:bg-white/70"
                    }`}
                  >
                    <span
                      className={`text-[19px] sm:text-[21px] tracking-[-0.02em] ${isOpen ? "text-[#635BFF]" : "text-[#0A2540]"}`}
                    >
                      {pillar.title}
                    </span>
                    <span
                      className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-[18px] transition ${
                        isOpen ? "bg-[#635BFF] text-white" : "bg-[#0A2540]/[0.06] text-[#0A2540]"
                      }`}
                    >
                      →
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 rounded-[32px] lead-frosted-glass-strong p-8 sm:p-10" role="tabpanel">
              <h3 className="text-[28px] font-normal tracking-[-0.025em] text-[#0A2540]">{currentPillar.title}</h3>
              <p className="mt-4 text-[16px] leading-[1.65] text-[#425466]">{currentPillar.description}</p>

              <div className="mt-8 divide-y divide-[#0A2540]/10 border-t border-[#0A2540]/10">
                {currentPillar.flyoutLinks.map((lnk) => (
                  <button
                    key={lnk.label}
                    type="button"
                    onClick={() => handleFlyoutAction(lnk.action)}
                    disabled={x402Running || launchingCheckout}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left group disabled:opacity-60"
                  >
                    <div>
                      <div className="text-[19px] tracking-[-0.02em] text-[#0A2540] group-hover:text-[#635BFF] transition">
                        {lnk.label}
                      </div>
                      <div className="text-[13px] text-[#697386] mt-0.5">{lnk.sublabel}</div>
                    </div>
                    <span className="text-[20px] text-[#0A2540] group-hover:translate-x-1 group-hover:text-[#635BFF] transition-all">
                      →
                    </span>
                  </button>
                ))}
              </div>

              {x402Trace && (
                <div className="mt-4 rounded-2xl bg-white/80 border border-white p-4 font-mono text-[12px] space-y-1.5 text-[#0A2540]">
                  <div className="text-[#635BFF]">
                    1. Challenge → HTTP {x402Trace.step1Status} ({x402Trace.priceUsd} USDC · {x402Trace.challengeNonce.slice(0, 14)}…)
                  </div>
                  <div className="text-emerald-700">
                    2. Agent Base proof → HTTP {x402Trace.step2Status} OK ({x402Trace.latencyMs}ms)
                  </div>
                  <div className="text-[#697386] pt-1 border-t border-[#0A2540]/10">{x402Trace.output}</div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* NETWORKS — staggered frosted masonry + savings calculator */}
        <section id="networks" className={`${container} py-24`}>
          <h2 className={`${sectionTitle} text-[#0A2540] max-w-[720px] mb-14`}>
            Limitless multi-chain composability across <span className="lead-gradient-text">whitelisted stablecoins.</span>
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {NETWORKS.map((n) => (
                <div key={n.chain} className={`${n.offset} rounded-[28px] lead-frosted-glass p-7 hover:bg-white/70 transition`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#0A2540]">{n.chain}</span>
                    <span className="rounded-full bg-white/85 px-3 py-1 text-[11.5px] font-medium text-[#635BFF]">{n.badge}</span>
                  </div>
                  <h3 className="mt-6 text-[23px] font-normal tracking-[-0.02em] text-[#0A2540]">{n.title}</h3>
                  <p className="mt-3 text-[14.5px] leading-[1.6] text-[#425466]">{n.desc}</p>
                </div>
              ))}
            </div>

            <div className="lg:col-span-4 rounded-[30px] lead-frosted-glass-strong p-8 space-y-6">
              <div>
                <div className="text-[13px] text-[#697386] mb-1">Margin recovery</div>
                <h3 className="text-[26px] font-normal tracking-[-0.025em] text-[#0A2540] leading-tight">
                  Keep 99.6% of every dollar cleared
                </h3>
              </div>

              <label className="block">
                <div className="flex justify-between text-[13.5px] text-[#425466] mb-2">
                  <span>Monthly volume</span>
                  <span className="tabular-nums font-medium text-[#0A2540]">${monthlyGmv.toLocaleString()}/mo</span>
                </div>
                <input
                  type="range"
                  min={10000}
                  max={500000}
                  step={10000}
                  value={monthlyGmv}
                  onChange={(e) => setMonthlyGmv(Number(e.target.value))}
                  className="w-full accent-[#635BFF] cursor-pointer"
                />
              </label>

              <dl className="text-[13.5px] divide-y divide-[#0A2540]/10 border-y border-[#0A2540]/10">
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#697386]">Cards · 2.9% + $0.30</dt>
                  <dd className="tabular-nums text-[#697386]">${Math.round(legacyCardMonthly).toLocaleString()}/mo</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[#0A2540] font-medium">Zerohold · 0.40%</dt>
                  <dd className="tabular-nums font-medium text-[#635BFF]">${Math.round(zeroholdMonthly).toLocaleString()}/mo</dd>
                </div>
              </dl>

              <div className="rounded-[22px] bg-white/80 border border-white p-5">
                <div className="text-[12.5px] text-[#697386]">Annual net margin saved</div>
                <div className="text-[36px] font-normal tabular-nums tracking-[-0.03em] lead-gradient-text mt-0.5">
                  +${annualSaved.toLocaleString()}/yr
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SIGNATURE STATEMENT — centered breath between story and code */}
        <section className={`${container} pt-24 pb-8 text-center`}>
          <h2 className="text-[44px] sm:text-[72px] font-normal tracking-[-0.036em] leading-[1.05]">
            <span className="block text-[#0A2540]">The payment rail</span>
            <span className="block lead-gradient-text">your software deserves</span>
          </h2>
        </section>

        {/* DEVELOPERS — ghosted line-numbered code floating on the atmosphere */}
        <section id="developers" className={`${container} py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center`}>
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full lead-frosted-glass p-1" role="tablist" aria-label="Code examples">
              {API_SNIPPETS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSnippet === tab.id}
                  onClick={() => setActiveSnippet(tab.id)}
                  className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition ${
                    activeSnippet === tab.id ? "bg-white text-[#635BFF] shadow-sm" : "text-[#697386] hover:text-[#0A2540]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="overflow-x-auto py-2">
              <div className="font-mono text-[13px] sm:text-[13.5px] leading-[1.72] text-[#35394C]/85">
                {currentSnippet.lines.map((line, idx) => (
                  <div key={idx} className="flex">
                    <span className="w-9 shrink-0 select-none text-[#6C728A]/60 text-right pr-5 tabular-nums">{idx + 1}</span>
                    <span className="whitespace-pre">{line || " "}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <p className="text-[14.5px] text-[#425466]">Get started</p>
            <h2 className="text-[40px] sm:text-[54px] font-normal tracking-[-0.034em] leading-[1.08] text-[#0A2540]">
              Build faster with Zerohold&apos;s infrastructure
            </h2>
            <p className="text-[16px] text-[#425466] leading-[1.6] max-w-md">
              Provision live publishable &amp; secret keys in 60 seconds, with $5 in free routing credits and Stripe-identical
              HMAC webhooks.
            </p>
            <div className="pt-2 flex flex-wrap gap-3.5">
              <Link
                href="/dashboard"
                className="lead-frosted-glass-strong hover:bg-white rounded-full px-7 py-3.5 text-[15px] font-medium text-[#0A2540] transition"
              >
                Merchant Console →
              </Link>
              <button
                type="button"
                onClick={() => launchLiveCheckout("149.00", "pro")}
                className="lead-cta-pill rounded-full px-7 py-3.5 text-[15px] font-medium text-white transition"
              >
                Live checkout →
              </button>
            </div>
          </div>
        </section>

        <HomeFaq />

        {/* FOOTER — frosted panel with brand watermark, clean white base */}
        <footer className="mt-10">
          <div className="px-4 sm:px-8 pb-10">
            <div className="max-w-[1380px] mx-auto rounded-[34px] lead-frosted-glass p-10 sm:p-14 relative overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8 relative z-10 lg:pr-[220px]">
                {[
                  {
                    title: "Products",
                    links: [
                      { label: "Agentic x402", href: "#products" },
                      { label: "Permit Router", href: "#products" },
                      { label: "Exchange Fingerprint", href: "#products" },
                      { label: "Solana Atomic", href: "#products" },
                    ],
                  },
                  {
                    title: "Networks",
                    links: [
                      { label: "Base · 3-block finality", href: "#networks" },
                      { label: "Arbitrum · 5-block finality", href: "#networks" },
                      { label: "Solana · finalized", href: "#networks" },
                      { label: "Polygon & BNB", href: "#networks" },
                    ],
                  },
                  {
                    title: "Developers",
                    links: [
                      { label: "API keys & webhooks", href: "/dashboard/developers" },
                      { label: "HTTP 402 gateway", href: "/dashboard/x402" },
                      { label: "SaaS billing sandbox", href: "/demo/saas-billing" },
                      { label: "Hosted checkout", href: "http://localhost:3001" },
                      { label: "Gateway health", href: "http://localhost:4000/health" },
                    ],
                  },
                  {
                    title: "Security",
                    links: [
                      { label: "TOTP 2FA wallet lock", href: "/dashboard/wallets" },
                      { label: "OFAC sanctions oracle", href: "/dashboard/wallets" },
                      { label: "Credit Tank", href: "/dashboard/credits" },
                      { label: "CSV audit export", href: "/dashboard/payments" },
                    ],
                  },
                  {
                    title: "Legal",
                    links: [
                      { label: "Terms of Service", href: "/legal/terms" },
                      { label: "Privacy Policy", href: "/legal/privacy" },
                      { label: "Cookie Policy", href: "/legal/cookies" },
                      { label: "Acceptable Use", href: "/legal/acceptable-use" },
                    ],
                  },
                ].map((col) => (
                  <div key={col.title}>
                    <div className="text-[13px] font-medium text-[#697386] mb-4">{col.title}</div>
                    <ul className="space-y-2.5 text-[14px] text-[#0A2540]">
                      {col.links.map((l) => (
                        <li key={l.label}>
                          {l.href.startsWith("/") ? (
                            <Link href={l.href} className="hover:text-[#635BFF]">{l.label}</Link>
                          ) : (
                            <a href={l.href} className="hover:text-[#635BFF]">{l.label}</a>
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

          <div className="bg-white/95 backdrop-blur-md border-t border-slate-200/70 px-6 sm:px-12 lg:px-20 py-8">
            <div className="max-w-[1380px] mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-[#697386]">
                <span className="flex items-center gap-2">
                  <ZeroholdRibbonLogo size={20} />
                  <span className="font-semibold text-[#0A2540]">Zerohold</span>
                </span>
                <span>·</span>
                <span>100% non-custodial routing · no private keys stored · immutable 2.00% fee cap</span>
                <span>·</span>
                <span>
                  © 2026{" "}
                  <a href="https://mosiken.org" target="_blank" rel="noopener noreferrer" className="hover:text-[#0A2540]">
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
