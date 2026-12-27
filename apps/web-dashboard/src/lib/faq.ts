/**
 * Public FAQ — rendered visibly on the homepage AND emitted as FAQPage JSON-LD.
 * Written as self-contained, factual answers so search engines and AI answer engines can quote them directly (GEO).
 */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Zerohold?",
    a: "Zerohold is a global non-custodial clearing network for internet and agentic commerce operated by Mosiken LLC. It enables global SaaS companies, enterprises, and AI tool providers to price in 10 major currencies (USD, EUR, GBP, SGD, JPY, HKD, CAD, AUD, CHF, AED) and settle USDC, USDT, and official Circle EURC (1:1 Euro zero-FX parity) 100% directly into their own wallets or Safe multisigs with zero custody pools.",
  },
  {
    q: "Does Zerohold hold merchant funds or private keys?",
    a: "No. Every transaction settles directly on-chain from the payer to the merchant's bound public wallet in a single atomic transaction. Immutable router contracts maintain zero token and zero native balance at the end of every block, contain zero admin or proxy upgrade privileges, and Zerohold never touches private keys.",
  },
  {
    q: "Does Zerohold support Enterprise Safe Multisigs, Passkeys, and ERC-1271 Smart Accounts?",
    a: "Yes. Zerohold v3 routers verify signatures via universal EOA ECDSA and ERC-1271 / ERC-7913 SignatureChecker standards, allowing enterprise Safe multisigs, Passkey smart wallets, and scoped AI agent smart accounts to authorize recurring mandates and settle orders natively.",
  },
  {
    q: "How do multi-currency pricing, Reusable Payment Links, and Cryptographic Receipts work?",
    a: "Merchants can create single sessions (zh_cs_) or permanent multi-buyer Payment Links (zh_pl_) denominated in 10 global currencies including zero-decimal JPY and 2-decimal EUR/GBP/SGD. At checkout creation, Zerohold locks deterministic integer FX rates into micro-USD and issues a SHA-256 + HMAC-signed Cryptographic Settlement Receipt (zh_rcpt_) upon chain finality for CFO and ERP audit.",
  },
  {
    q: "How do sub-2ms x402 AI Agent Session Passes eliminate per-call gas and block latency?",
    a: "In addition to single-request HTTP 402 payment proofs, autonomous AI agents can fund a non-custodial x402 Session Pass (zh_x402_pass_) with a single direct on-chain USDC transfer to the merchant's wallet. Subsequent MCP or inference calls attach X-Zerohold-402-Session and clear in under 2 milliseconds with zero per-call blockchain gas overhead.",
  },
  {
    q: "How does Zerohold's commercial model scale (SAAS_DIRECT vs. PROTOCOL_SPLIT & Enterprise Financial OS)?",
    a: "By default, Zerohold operates in SAAS_DIRECT mode with 0.00% (0 bps) on-chain routing fees so 100% of customer funds flow directly Payer -> Merchant, monetized via tiered SaaS and Enterprise Financial OS capabilities (multi-currency FX, x402 metering cloud, cryptographic tax receipts, and KYT compliance audit vaults). Merchants can also opt into PROTOCOL_SPLIT mode, immutably hard-capped at 1.00% (100 bps) in contract bytecode.",
  },
  {
    q: "How do Native Circle EURC 1:1 Euro Parity and ERC-7683 Cross-Chain Intents (/v1/intents) work?",
    a: "EUR-denominated sessions automatically unlock 1:1 native Circle EURC zero-FX settlement on Base (EIP-2612 single-signature Permit) and Solana (1-Leg native SPL atomic transfer) so €149.00 EUR clears as exact 149.00 EURC with 0.00% FX spread. For cross-chain buyers, Zerohold emits ERC-7683 Non-Custodial Intent Orders (/v1/intents) targeting ABI-encoded ZeroholdRouter.payOrder calldata via Across SpokePool v3 and Relay solvers, delivering funds directly into a single merchant Safe treasury with OFAC/KYT solver verification and 0% custody.",
  },
  {
    q: "Which blockchains, stablecoins, and API reliability guarantees are supported?",
    a: "Zerohold supports official whitelisted Circle EURC (on Base and Solana), USDC, and USDT across Base, Arbitrum One, Solana Mainnet, Polygon PoS, and BNB Chain via 1-click browser wallets, ERC-7683 cross-chain intent solvers (/v1/intents), and concurrency-locked (.0001) Binance/OKX direct withdrawals. All mutating APIs support Stripe-grade Idempotency-Key replay safety, and webhooks use distributed FOR UPDATE SKIP LOCKED delivery with 8-tier exponential backoff.",
  },
  {
    q: "How does Zerohold v5 Radar AML & Anti-Black-Fund Architecture protect enterprise treasuries?",
    a: "Zerohold v5 enforces a 5-layer Anti-Black-Fund defense: (1) HTTP 451 Geo-IP boundaries for restricted jurisdictions, (2) OFAC SDN, Chainalysis on-chain sanctions oracles, and KYT cluster screening, (3) a zero-restart dynamic address blacklist (compliance_denylist via /v1/compliance/denylist) blocking EVM and Solana addresses instantly across quotes, x402, ERC-7683 intents, and indexers, (4) a Self-Dealing Wash-Trade Loop Guard blocking a merchant's own bound treasury wallets from paying its own checkouts, and (5) a 1h Anti-Structuring Smurfing & 24h Behavioral Velocity Engine (/v1/compliance/policy). Behavioral velocity hits enter COMPLIANCE_HOLD for manual officer review (/v1/compliance/sessions/:id/review), while sanctioned or blacklisted funds lock permanently in COMPLIANCE_QUARANTINED with checkout.session.completed suppressed, opt-in compliance alert webhooks, and 1-click SAR JSON Audit Export (/v1/compliance/sar-export.json).",
  },
];

export function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
}
