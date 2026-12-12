/**
 * Single source of truth for site-wide identity, used by SEO metadata, JSON-LD,
 * sitemap/robots, legal pages and llms.txt.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "");

export const SITE = {
  name: "Zerohold",
  url: SITE_URL,
  title: "Zerohold — Non-Custodial Dual-Rail Web3 Payment Routing Infrastructure",
  shortDescription:
    "Non-custodial dual-rail stablecoin payment routing for AI SaaS and developers. Funds settle 100% directly to the merchant's wallet in SAAS_DIRECT mode — zero custody, zero admin control.",
  description:
    "Zerohold is non-custodial dual-rail Web3 payment routing infrastructure. Customer payments in USDC and USDT transfer directly from payer to the merchant's own wallet on-chain — Zerohold never holds funds or private keys. Ergonomic REST API and Node SDK (zh_ native resource IDs), HMAC-SHA256 webhooks, permissionless recurring mandates, hosted checkout, and HTTP 402 micropayments for AI agents across Base, Arbitrum, Polygon, BNB Chain, and Solana.",
  keywords: [
    "non-custodial USDC checkout",
    "no-code crypto payment link",
    "direct to wallet stablecoin payment gateway",
    "non-custodial payment routing infrastructure",
    "dual-rail stablecoin payments",
    "USDC payments API",
    "USDT hosted checkout",
    "accept Binance OKX USDT payments",
    "Web3 payment routing for SaaS",
    "x402 HTTP 402 payments",
    "AI agent micropayments",
    "Base USDC EIP-2612 permit",
    "Solana Pay atomic transfer",
    "permissionless subscription mandates",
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
