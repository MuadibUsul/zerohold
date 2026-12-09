"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LeadWebGLBackdrop } from "@/components/LeadWebGLBackdrop";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { HomeFaq } from "@/components/HomeFaq";
import { API_URL } from "@/lib/api";

const HERO_WORDS = ["Infrastructure", "Routing", "Settlement", "Agentic Rails"] as const;

interface ProductPillar {
  id: string;
  title: string;
  description: string;
  flyoutLinks: Array<{
    label: string;
    sublabel: string;
    action: "x402" | "checkout_pro" | "checkout_scale" | "console" | "sandbox" | "wallets";
  }>;
}

const PRODUCT_PILLARS: ProductPillar[] = [
  {
    id: "agentic",
    title: "Agentic x402 Finance",
    description:
      "Monetize AI inference endpoints and MCP tool servers at $0.005 per invocation. Autonomous agents receive HTTP 402 challenges with RFC Link terms headers, pass pre-proof compliance screening, and settle sub-cent Base or Solana USDC proofs in milliseconds.",
    flyoutLinks: [
      {
        label: "Execute Live $0.005 Agent Call",
        sublabel: "Test HTTP 402 → X-Zerohold-Terms-Accept: v1 → 200 OK roundtrip",
        action: "x402",
      },
      {
        label: "Inspect x402 Receipt Stream",
        sublabel: "View replay-guarded zh_x402_ agent nonces in Console",
        action: "console",
      },
    ],
  },
  {
    id: "router",
    title: "Zero-Admin Permit Router",
    description:
      "Immutable, zero-proxy EIP-2612 USDC checkout with try/catch mempool front-running immunity and optional on-chain sanctions oracle checks. In default SAAS_DIRECT mode, 100% of payer funds transfer straight to your cold wallet with 0 bps on-chain fee.",
    flyoutLinks: [
      {
        label: "Launch $149 Permit Checkout",
        sublabel: "Interactive EIP-712 signed OrderQuote (zh_cs_test_)",
        action: "checkout_pro",
      },
      {
        label: "SaaS Webhook Plan Sandbox",
        sublabel: "End-to-end flat SaaS billing & HMAC activation demo",
        action: "sandbox",
      },
    ],
  },
  {
    id: "direct",
    title: "Exchange Micro-Fingerprint",
    description:
      "Accept direct withdrawals from Binance, OKX, and Coinbase straight into your primary wallet. PostgreSQL partial unique indexes and SAVEPOINT locks allocate a unique 4-decimal tail (.0001–.4999) across 4,999 concurrent orders.",
    flyoutLinks: [
      {
        label: "Generate Live CEX QR Session",
        sublabel: "Lock a live .0001 concurrency slot & precision SVG QR",
        action: "checkout_pro",
      },
      {
        label: "Dual Fee Routing Workbench",
        sublabel: "SAAS_DIRECT (0 bps default) or PROTOCOL_SPLIT (<= 100 bps)",
        action: "console",
      },
    ],
  },
  {
    id: "solana",
    title: "Solana O(1) Direct Transfer",
    description:
      "Zero custom Rust contract risk. Dynamically builds a 1-leg direct SPL TransferChecked transaction (Payer -> Merchant) in SAAS_DIRECT mode with an ephemeral read-only Reference Pubkey for O(1) finalized lookup.",
    flyoutLinks: [
      {
        label: "Test Solana USDC Direct Tx",
        sublabel: "< $0.001 buyer gas · 1-leg direct finalized settlement",
        action: "checkout_scale",
      },
      {
        label: "Bind Multi-Chain Cold Wallets",
        sublabel: "Protected by RFC 6238 TOTP 2FA single-use tamper lock",
        action: "wallets",
      },
    ],
  },
  {
    id: "subscriptions",
    title: "Permissionless Subscriptions",
    description:
      "Zero-relayer recurring billing powered by ZeroholdSubscriptionRouter. Subscribers sign EIP-712 SubscriptionMandates executable by any open keeper only when deterministic period and cap invariants pass, with unconditional on-chain revokeMandate().",
    flyoutLinks: [
      {
        label: "Manage Open-Keeper Mandates",
        sublabel: "Inspect & revoke bounded 30-day allowances",
        action: "console",
      },
      {
        label: "Launch Scale Plan ($599/mo)",
        sublabel: "Eliminates 2.9% + $0.30 legacy card processing fees",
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
      `  --url https://api.zeroholdpay.com/v1/checkout/sessions \\`,
      `  --header 'Authorization: Bearer zh_mk_live_9f8a...' \\`,
      `  --header 'Content-Type: application/json' \\`,
      `  --data '{`,
      `    "amount_usd": "149.00",`,
      `    "client_reference_id": "ord_acme_42",`,
      `    "description": "Acme Cloud Pro Plan",`,
      `    "fee_routing_mode": "SAAS_DIRECT",`,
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
      `const zerohold = new Zerohold(process.env.ZEROHOLD_API_KEY!); // zh_mk_live_...`,
      ``,
      `// Native Dual-Rail Web3 Checkout Session (zh_cs_live_...)`,
      `const session = await zerohold.checkout.sessions.create({`,
      `  amount_usd: "149.00",`,
      `  client_reference_id: "ord_acme_42",`,
      `  success_url: "https://acme.example/billing?paid=1",`,
      `  cancel_url: "https://acme.example/billing",`,
      `});`,
      ``,
      `// HTTP 402 AI Agent micropayment gatekeeper with Geo-IP & pre-proof screening`,
      `export const POST = withZerohold402({ priceUsd: 0.005 })(`,
      `  async (_req, receipt) => Response.json({ paidBy: receipt.payerAddress })`,
      `);`,
    ],
  },
  {
    id: "solidity",
    label: "ZeroholdSubscriptionRouter.sol",
    lines: [
      `/// @notice Permissionless open-keeper recurring settlement (zero admin / zero relayer lock)`,
      `function executeSubscriptionCharge(`,
      `    SubscriptionMandate calldata mandate,`,
      `    bytes calldata subscriberSignature,`,
      `    uint256 amount`,
      `) external nonReentrant {`,
      `    if (revokedMandates[mandateHash]) revert MandateAlreadyRevoked();`,
      `    if (block.timestamp < nextCharge || amount > mandate.maxAmountPerPeriod)`,
      `        revert PeriodNotElapsedOrCapExceeded();`,
      ``,
      `    // Direct atomic subscriber -> merchant transfer · 0 wei router custody`,
      `    IERC20(mandate.token).safeTransferFrom(mandate.subscriber, mandate.merchant, net);`,
      `}`,
    ],
  },
] as const;

export default function ZeroholdHomePage() {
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
  const saasFlatMonthly = 149;
  const annualSaved = Math.max(0, Math.round((legacyCardMonthly - saasFlatMonthly) * 12));

  async function launchLiveCheckout(_amountUsd = "149.00", plan = "pro") {
    setLaunchingCheckout(true);
    try {
      const res = await fetch(`${API_URL}/v1/demo/checkout-session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: plan === "scale" ? "scale" : "pro" }),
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
        headers: {
          "x-zerohold-402-payment": base64UrlProof,
          "x-zerohold-terms-accept": "v1",
        },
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
    if (action === "x402") {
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
      label: "Zero independent control",
      body: "Immutable, zero-proxy smart contracts settle 100% of payer funds directly to your bound wallet in SAAS_DIRECT mode. Open-keeper subscription mandates contain zero admin keys, zero pause hooks, and unconditional on-chain subscriber revocation.",
      detail: "ZeroholdRouter.sol · ZeroholdSubscriptionRouter.sol · 0.00 balance invariant · no Ownable",
    },
    {
      label: "Dual-rail composability",
      body: "Wallet permits and centralized exchange withdrawals operate side by side. Buyers sign a single EIP-2612 permit or withdraw directly from Binance or OKX using concurrency-locked 4-decimal micro-fingerprints.",
      detail: "EIP-2612 single-signature permit · SAVEPOINT .0001–.4999 fingerprint lock · 1-leg Solana SPL",
    },
    {
      label: "Multi-layer compliance shield",
      body: "Edge HTTP 451 Geo-IP boundaries, Chainalysis on-chain sanctions oracles, deterministic OFAC SDN sets, and pluggable KYT risk adapters screen wallets across onboarding, session creation, and settlement — quarantining flagged transfers and suppressing completion webhooks.",
      detail: "HTTP 451 Geo-IP · Base 0x3A91…739B · COMPLIANCE_QUARANTINED · RFC 6238 TOTP",
    },
  ];

  const STATS = [
    { value: "$0.00", label: "Contract custody balance" },
    { value: "0 bps", label: "Default SAAS_DIRECT on-chain fee (100 bps cap)" },
    { value: "4,999", label: "Concurrent exchange fingerprint slots" },
    { value: "< 6s", label: "Reorg-safe Base L2 finality" },
  ];

  const NETWORKS = [
    {
      chain: "Base Mainnet · 8453",
      badge: "< $0.003 gas · ~6s",
      title: "Native EIP-2612 USDC",
      desc: "Single-signature, approval-free checkout with 3-block reorg finality, dual-RPC automatic failover, and on-chain oracle guard.",
      offset: "",
    },
    {
      chain: "Solana · Mainnet-Beta",
      badge: "< $0.001 gas · 0-contract",
      title: "1-Leg Direct SPL Transfer",
      desc: "Zero custom Rust contract surface. Ephemeral reference keys index finalized 100% direct USDC & USDT settlements in O(1).",
      offset: "sm:mt-10",
    },
    {
      chain: "Arbitrum One · 42161",
      badge: "< $0.005 gas · ~2s",
      title: "L2 USDC & USDT0",
      desc: "5-block rollup confirmation threshold with non-custodial intent bridging from Ethereum or Optimism assets.",
      offset: "",
    },
    {
      chain: "Polygon 137 · BNB 56",
      badge: "18-decimal BigInt guard",
      title: "Zero-float precision engine",
      desc: "NUMERIC(78,0) storage and pure BigInt scaling eliminate 18-decimal BNB USDT rounding errors on exchange transfers.",
      offset: "sm:mt-10",
    },
  ];

  const container = "max-w-[1320px] mx-auto px-6 sm:px-12 lg:px-16";
  const sectionTitle = "text-[40px] sm:text-[56px] font-normal tracking-[-0.034em] leading-[1.08]";

  return (
    <div className="relative min-h-screen text-zh-obsidian selection:bg-zh-emerald selection:text-white">
      <LeadWebGLBackdrop />

      {/* NAV */}
      <div className="fixed top-0 inset-x-0 z-50 pointer-events-none">
        <div
          className={`pointer-events-auto mx-auto transition-all duration-300 flex items-center justify-between ${
            scrolled
              ? "max-w-[1300px] mt-3 mx-3 sm:mx-auto rounded-full zh-frosted-glass-strong shadow-zh-nav px-5 sm:px-7 h-[64px]"
              : "max-w-[1380px] px-6 sm:px-10 h-[84px] bg-transparent"
          }`}
        >
          <Link href="/" className="flex items-center gap-2.5">
            <ZeroholdRibbonLogo size={28} />
            <span className="text-[22px] font-medium tracking-[-0.03em] text-zh-obsidian">Zerohold</span>
          </Link>

          <nav className="hidden md:flex items-center gap-10 text-[15px] text-zh-obsidian">
            <a href="#platform" className="hover:text-zh-emeraldDark transition">Architecture</a>
            <a href="#products" className="hover:text-zh-emeraldDark transition">Modules</a>
            <a href="#networks" className="hover:text-zh-emeraldDark transition">Networks</a>
            <a href="#developers" className="hover:text-zh-emeraldDark transition">Developers</a>
            <a href="#faq" className="hover:text-zh-emeraldDark transition">FAQ</a>
          </nav>

          <Link
            href="/dashboard"
            className="zh-cta-pill rounded-full px-7 py-2.5 text-[14px] font-medium text-white transition active:scale-[0.98]"
          >
            Console
          </Link>
        </div>
      </div>

      <main className="relative z-10">
        {/* HERO */}
        <section className={`${container} pt-[190px] sm:pt-[230px] pb-[120px] min-h-[92vh] flex flex-col justify-center`}>
          <div className="max-w-[800px]">
            <p className="font-mono text-[12.5px] uppercase tracking-[0.08em] text-zh-emeraldDark mb-5">
              Non-Custodial Dual-Rail Web3 Payment Routing Infrastructure
            </p>
            <h1 className="text-[52px] sm:text-[76px] lg:text-[90px] font-normal tracking-[-0.038em] leading-[1.03]">
              <span key={HERO_WORDS[wordIndex]} className="block zh-gradient-text animate-[fadeIn_0.6s_ease-out]">
                {HERO_WORDS[wordIndex]}
              </span>
              <span className="block text-zh-obsidian">without custody</span>
            </h1>

            <p className="mt-7 text-[18px] sm:text-[20px] text-zh-slate leading-[1.52] max-w-[600px]">
              Route USDC and USDT 100% directly from payer to your own cold wallet. Built with a Precision Minimalist Fintech
              Design System — zero custody pools, zero admin keys, Instant Cryptographic Self-Serve Onboarding.
            </p>

            <div className="mt-10 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => launchLiveCheckout("149.00", "pro")}
                disabled={launchingCheckout}
                className="zh-cta-pill rounded-full px-7 py-3.5 text-[15px] font-medium text-white transition disabled:opacity-60"
              >
                {launchingCheckout ? "Starting session…" : "Try live checkout ($149) →"}
              </button>
              <Link
                href="/dashboard"
                className="rounded-full bg-white/70 hover:bg-white backdrop-blur-lg border border-zh-border px-7 py-3.5 text-[15px] text-zh-obsidian transition"
              >
                Instant Cryptographic Self-Serve Onboarding
              </Link>
            </div>
          </div>
        </section>

        {/* PLATFORM */}
        <section id="platform" className={`${container} py-24`}>
          <div className="max-w-[840px]">
            <h2 className={`${sectionTitle} mb-14`}>
              <span className="block text-zh-obsidian">Deterministic software</span>
              <span className="block zh-gradient-text">with zero independent control</span>
            </h2>

            <div className="border-t zh-hairline">
              {PLATFORM_POINTS.map((row) => (
                <div key={row.label} className="py-10 border-b zh-hairline grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-6">
                  <div className="sm:col-span-4 text-[15px] text-zh-muted pt-1.5">{row.label}</div>
                  <div className="sm:col-span-8">
                    <p className="text-[21px] sm:text-[23px] text-zh-obsidian leading-[1.42] tracking-[-0.018em]">{row.body}</p>
                    <p className="mt-4 font-mono text-[12px] text-zh-muted">{row.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* STATS */}
        <section className={`${container} py-20`}>
          <p className="text-[30px] sm:text-[42px] font-normal tracking-[-0.03em] leading-[1.18] text-zh-obsidian max-w-[860px] mb-16">
            Powering software platforms that clear global stablecoins, execute permissionless recurring mandates, and gate
            autonomous agent APIs.
          </p>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-10 pt-8 border-t zh-hairline">
            {STATS.map((st) => (
              <div key={st.label}>
                <dt className="sr-only">{st.label}</dt>
                <dd className="font-mono text-[42px] sm:text-[56px] font-normal tabular-nums tracking-[-0.035em] text-zh-obsidian leading-none">
                  {st.value}
                </dd>
                <dd className="mt-3 text-[14px] text-zh-muted">{st.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* PRODUCTS */}
        <section id="products" className={`${container} py-24`}>
          <div className="max-w-[560px] mb-12">
            <h2 className="text-[48px] sm:text-[62px] font-normal tracking-[-0.035em] text-zh-obsidian leading-none mb-5">
              Routing Modules
            </h2>
            <p className="text-[17px] text-zh-slate leading-[1.55]">
              Engineered for Web3 and AI SaaS teams — embed direct wallet-to-wallet settlement without becoming a custodial
              intermediary.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-3" role="tablist" aria-label="Routing Modules">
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
                      isOpen ? "zh-frosted-glass-strong" : "zh-frosted-glass hover:bg-white/75"
                    }`}
                  >
                    <span
                      className={`text-[19px] sm:text-[21px] tracking-[-0.02em] ${isOpen ? "text-zh-emeraldDark font-medium" : "text-zh-obsidian"}`}
                    >
                      {pillar.title}
                    </span>
                    <span
                      className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-[18px] transition ${
                        isOpen ? "bg-zh-obsidian text-white" : "bg-zh-obsidian/[0.06] text-zh-obsidian"
                      }`}
                    >
                      →
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 rounded-[32px] zh-frosted-glass-strong p-8 sm:p-10" role="tabpanel">
              <h3 className="text-[28px] font-normal tracking-[-0.025em] text-zh-obsidian">{currentPillar.title}</h3>
              <p className="mt-4 text-[16px] leading-[1.65] text-zh-slate">{currentPillar.description}</p>

              <div className="mt-8 divide-y divide-zh-obsidian/10 border-t border-zh-obsidian/10">
                {currentPillar.flyoutLinks.map((lnk) => (
                  <button
                    key={lnk.label}
                    type="button"
                    onClick={() => handleFlyoutAction(lnk.action)}
                    disabled={x402Running || launchingCheckout}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left group disabled:opacity-60"
                  >
                    <div>
                      <div className="text-[19px] tracking-[-0.02em] text-zh-obsidian group-hover:text-zh-emeraldDark transition">
                        {lnk.label}
                      </div>
                      <div className="text-[13px] text-zh-muted mt-0.5">{lnk.sublabel}</div>
                    </div>
                    <span className="text-[20px] text-zh-obsidian group-hover:translate-x-1 group-hover:text-zh-emeraldDark transition-all">
                      →
                    </span>
                  </button>
                ))}
              </div>

              {x402Trace && (
                <div className="mt-4 rounded-2xl bg-white/85 border border-zh-border p-4 font-mono text-[12px] space-y-1.5 text-zh-obsidian">
                  <div className="text-zh-teal">
                    1. Challenge → HTTP {x402Trace.step1Status} ({x402Trace.priceUsd} USDC · {x402Trace.challengeNonce.slice(0, 18)}…)
                  </div>
                  <div className="text-zh-emeraldDark">
                    2. Agent Base proof + X-Zerohold-Terms-Accept: v1 → HTTP {x402Trace.step2Status} OK ({x402Trace.latencyMs}ms)
                  </div>
                  <div className="text-zh-muted pt-1 border-t border-zh-obsidian/10">{x402Trace.output}</div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* NETWORKS */}
        <section id="networks" className={`${container} py-24`}>
          <h2 className={`${sectionTitle} text-zh-obsidian max-w-[720px] mb-14`}>
            Multi-chain deterministic routing across <span className="zh-gradient-text">whitelisted stablecoins.</span>
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {NETWORKS.map((n) => (
                <div key={n.chain} className={`${n.offset} rounded-[28px] zh-frosted-glass p-7 hover:bg-white/75 transition`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12.5px] font-medium text-zh-obsidian">{n.chain}</span>
                    <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 font-mono text-[11px] font-medium text-zh-emeraldDark">{n.badge}</span>
                  </div>
                  <h3 className="mt-6 text-[23px] font-normal tracking-[-0.02em] text-zh-obsidian">{n.title}</h3>
                  <p className="mt-3 text-[14.5px] leading-[1.6] text-zh-slate">{n.desc}</p>
                </div>
              ))}
            </div>

            <div className="lg:col-span-4 rounded-[30px] zh-frosted-glass-strong p-8 space-y-6">
              <div>
                <div className="font-mono text-[12px] uppercase tracking-wider text-zh-emeraldDark mb-1">SAAS_DIRECT Economics</div>
                <h3 className="text-[26px] font-normal tracking-[-0.025em] text-zh-obsidian leading-tight">
                  Keep 100% of every on-chain dollar settled
                </h3>
              </div>

              <label className="block">
                <div className="flex justify-between text-[13.5px] text-zh-slate mb-2">
                  <span>Monthly volume</span>
                  <span className="font-mono tabular-nums font-medium text-zh-obsidian">${monthlyGmv.toLocaleString()}/mo</span>
                </div>
                <input
                  type="range"
                  min={10000}
                  max={500000}
                  step={10000}
                  value={monthlyGmv}
                  onChange={(e) => setMonthlyGmv(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>

              <dl className="text-[13.5px] divide-y divide-zh-obsidian/10 border-y border-zh-obsidian/10">
                <div className="flex justify-between py-2.5">
                  <dt className="text-zh-muted">Legacy Cards · 2.9% + $0.30</dt>
                  <dd className="font-mono tabular-nums text-zh-muted">${Math.round(legacyCardMonthly).toLocaleString()}/mo</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-zh-obsidian font-medium">Zerohold SAAS_DIRECT · 0 bps</dt>
                  <dd className="font-mono tabular-nums font-medium text-zh-emeraldDark">$149/mo flat SaaS</dd>
                </div>
              </dl>

              <div className="rounded-[22px] bg-white/85 border border-zh-border p-5">
                <div className="text-[12.5px] text-zh-muted">Annual net margin retained</div>
                <div className="font-mono text-[34px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-0.5">
                  +${annualSaved.toLocaleString()}/yr
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SIGNATURE STATEMENT */}
        <section className={`${container} pt-24 pb-8 text-center`}>
          <h2 className="text-[44px] sm:text-[72px] font-normal tracking-[-0.036em] leading-[1.05]">
            <span className="block text-zh-obsidian">Precision non-custodial routing</span>
            <span className="block zh-gradient-text">built for global software</span>
          </h2>
        </section>

        {/* DEVELOPERS */}
        <section id="developers" className={`${container} py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center`}>
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full zh-frosted-glass p-1" role="tablist" aria-label="Code examples">
              {API_SNIPPETS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSnippet === tab.id}
                  onClick={() => setActiveSnippet(tab.id)}
                  className={`rounded-full px-4 py-1.5 font-mono text-[12px] font-medium transition ${
                    activeSnippet === tab.id ? "bg-zh-obsidian text-white shadow-sm" : "text-zh-muted hover:text-zh-obsidian"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="overflow-x-auto py-2">
              <div className="font-mono text-[13px] sm:text-[13.5px] leading-[1.72] text-zh-obsidian/90">
                {currentSnippet.lines.map((line, idx) => (
                  <div key={idx} className="flex">
                    <span className="w-9 shrink-0 select-none text-zh-muted/60 text-right pr-5 tabular-nums">{idx + 1}</span>
                    <span className="whitespace-pre">{line || " "}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <p className="font-mono text-[12.5px] uppercase tracking-wider text-zh-emeraldDark">Developer DX</p>
            <h2 className="text-[40px] sm:text-[54px] font-normal tracking-[-0.034em] leading-[1.08] text-zh-obsidian">
              Self-serve cryptographic keys in 60 seconds
            </h2>
            <p className="text-[16px] text-zh-slate leading-[1.6] max-w-md">
              Provision native <code>zh_mk_live_</code> &amp; <code>zh_pk_live_</code> credentials via Instant Cryptographic
              Self-Serve Onboarding, with <code>Zerohold-Signature</code> HMAC-SHA256 webhooks and zero-daemon local PGlite testing.
            </p>
            <div className="pt-2 flex flex-wrap gap-3.5">
              <Link
                href="/dashboard"
                className="zh-frosted-glass-strong hover:bg-white rounded-full px-7 py-3.5 text-[15px] font-medium text-zh-obsidian transition"
              >
                Merchant Console →
              </Link>
              <button
                type="button"
                onClick={() => launchLiveCheckout("149.00", "pro")}
                className="zh-cta-pill rounded-full px-7 py-3.5 text-[15px] font-medium text-white transition"
              >
                Live checkout →
              </button>
            </div>
          </div>
        </section>

        <HomeFaq />

        {/* FOOTER */}
        <footer className="mt-10">
          <div className="px-4 sm:px-8 pb-10">
            <div className="max-w-[1380px] mx-auto rounded-[34px] zh-frosted-glass p-10 sm:p-14 relative overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8 relative z-10 lg:pr-[220px]">
                {[
                  {
                    title: "Modules",
                    links: [
                      { label: "Agentic x402", href: "#products" },
                      { label: "Permit Router", href: "#products" },
                      { label: "Exchange Fingerprint", href: "#products" },
                      { label: "Solana Direct SPL", href: "#products" },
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
                    title: "Compliance & Security",
                    links: [
                      { label: "TOTP 2FA wallet lock", href: "/dashboard/wallets" },
                      { label: "OFAC & KYT screener", href: "/dashboard/wallets" },
                      { label: "Fee routing modes", href: "/dashboard/credits" },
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
                    <div className="text-[13px] font-medium text-zh-muted mb-4">{col.title}</div>
                    <ul className="space-y-2.5 text-[14px] text-zh-obsidian">
                      {col.links.map((l) => (
                        <li key={l.label}>
                          {l.href.startsWith("/") ? (
                            <Link href={l.href} className="hover:text-zh-emeraldDark">{l.label}</Link>
                          ) : (
                            <a href={l.href} className="hover:text-zh-emeraldDark">{l.label}</a>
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
                <span>0% custody · SAAS_DIRECT 0 bps default (100 bps protocol cap) · HTTP 451 geo-compliance</span>
                <span>·</span>
                <span>
                  © 2026{" "}
                  <a href="https://mosiken.org" target="_blank" rel="noopener noreferrer" className="hover:text-zh-obsidian">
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
