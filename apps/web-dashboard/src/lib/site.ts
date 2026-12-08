/**
 * Single source of truth for site-wide identity, used by SEO metadata, JSON-LD,
 * sitemap/robots, legal pages and llms.txt.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "");

export const SITE = {
  name: "Zerohold",
  url: SITE_URL,
  title: "Zerohold — Non-Custodial Stablecoin Payment Infrastructure",
  shortDescription:
    "Non-custodial stablecoin payments for AI SaaS and developers. Funds settle directly to the merchant's wallet in the same transaction — zero custody, 0.40% routing fee.",
  description:
    "Zerohold is a non-custodial stablecoin payment gateway. Customer payments in USDC/USDT are split atomically on-chain and settle directly to the merchant's own wallet — Zerohold never holds funds or private keys. Stripe-compatible API, HMAC webhooks, hosted checkout and HTTP 402 micropayments for AI agents on Base, Arbitrum, Polygon, BNB Chain and Solana.",
  keywords: [
    "non-custodial payment gateway",
    "stablecoin payments",
    "USDC payments API",
    "USDT checkout",
    "crypto payment gateway for SaaS",
    "Stripe alternative crypto",
    "x402 HTTP 402 payments",
    "AI agent micropayments",
    "Base USDC",
    "Solana Pay",
    "EIP-2612 permit checkout",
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
    lastUpdated: "December 9, 2026",
  },
} as const;
