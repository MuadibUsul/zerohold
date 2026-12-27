/**
 * Single source of truth for site-wide identity, used by SEO metadata, JSON-LD,
 * sitemap/robots, legal pages and llms.txt.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "");

export const SITE = {
  name: "Zerohold",
  url: SITE_URL,
  title: "Zerohold — Global Non-Custodial Clearing Network for Internet & Agentic Commerce",
  shortDescription:
    "Global non-custodial clearing and agentic payment infrastructure. Multi-currency checkouts, reusable payment links, ERC-1271 smart-account mandates, and sub-2ms x402 AI agent streams settling 100% directly to your treasury.",
  description:
    "Zerohold is the global non-custodial clearing network for internet and agentic commerce. Price in 10 global currencies (USD, EUR, GBP, SGD, JPY, HKD, CAD, AUD, CHF, AED) while settling USDC and USDT 100% directly into your own cold wallet or Safe multisig with zero custody pools. Built with Stripe-grade Idempotency-Key APIs, reusable multi-buyer Payment Links (zh_pl_), tamper-evident Cryptographic Settlement Receipts (zh_rcpt_), ERC-1271 Smart Account recurring mandates, and sub-2ms x402 AI agent session passes across Base, Arbitrum, Solana, Polygon, and BNB Chain.",
  keywords: [
    "global non-custodial payment clearing network",
    "agentic commerce payment infrastructure",
    "non-custodial USDC checkout",
    "multi-currency stablecoin payment gateway",
    "reusable crypto payment links",
    "x402 HTTP 402 AI agent micropayments",
    "ERC-1271 Safe multisig recurring billing",
    "cryptographic settlement receipt",
    "direct to wallet stablecoin billing for SaaS",
    "accept Binance OKX USDT payments",
    "Base USDC EIP-2612 permit",
    "Solana Pay atomic transfer",
  ],
  locale: "en_US",
  operator: {
    legalName: "Mosiken LLC",
    url: "https://mosiken.org",
    jurisdiction: "Wyoming, United States",
    email: "ethan@mosiken.org",
  },
  legal: {
    effectiveDate: "December 9, 2026",
    lastUpdated: "December 27, 2026",
  },
} as const;
