/**
 * Public FAQ — rendered visibly on the homepage AND emitted as FAQPage JSON-LD.
 * Written as self-contained, factual answers so search engines and AI answer engines can quote them directly (GEO).
 */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Zerohold?",
    a: "Zerohold is non-custodial dual-rail Web3 payment routing infrastructure operated by Mosiken LLC. It enables SaaS platforms, developers, and AI agents to accept USDC and USDT payments that settle directly into the merchant's own wallet using ergonomic REST APIs, zh_ prefixed resources, HMAC-SHA256 webhooks, and a hosted checkout.",
  },
  {
    q: "Does Zerohold hold merchant funds or private keys?",
    a: "No. Every transaction executes directly on-chain from the payer's wallet to the merchant's bound public wallet. Immutable router contracts hold zero token or native balance at the end of every block, contain zero admin or upgradeable proxy privileges, and Zerohold never stores private keys or seed phrases.",
  },
  {
    q: "Can I accept USDC and USDT payments without writing any code?",
    a: "Yes. After binding your public EVM or Solana receiving address in the Merchant Console (30 seconds), use the Instant No-Code Payment Link generator to create a shareable https://checkout.zeroholdpay.com/c/zh_cs_live_... URL for any invoice or product. Buyers can pay via browser wallets or direct Binance/OKX withdrawals.",
  },
  {
    q: "How fast can developers integrate the REST API and webhooks?",
    a: "In under 3 minutes. Send one authenticated POST /v1/checkout/sessions request with your zh_mk_live_ key to create a hosted checkout URL, redirect the customer, and verify the Zerohold-Signature (t=<unix>,v1=<hmac_sha256>) webhook header on checkout.session.completed using @zerohold/sdk or standard HMAC-SHA256.",
  },
  {
    q: "How does Zerohold pricing work (SAAS_DIRECT vs. PROTOCOL_SPLIT)?",
    a: "By default, Zerohold operates in SAAS_DIRECT mode with 0.00% (0 bps) on-chain routing fees: 100% of payer funds transfer directly to the merchant with zero protocol treasury address in the transaction, monetized off-chain via flat SaaS plans and API metering. Merchants may optionally opt into PROTOCOL_SPLIT mode (e.g. 0.40%), which is immutably hard-capped at 1.00% (100 bps) in contract bytecode.",
  },
  {
    q: "Which blockchains and stablecoins are supported?",
    a: "Zerohold supports official whitelisted USDC and USDT on Base, Arbitrum One, Polygon PoS, and BNB Chain, plus Solana via native SPL transfers. Buyers can pay in one click via EIP-2612 wallet permits or withdraw directly from exchanges such as Binance or OKX using a concurrency-locked 4-decimal micro-fingerprint.",
  },
  {
    q: "How are recurring subscriptions executed without custodial control?",
    a: "ZeroholdSubscriptionRouter uses a permissionless open-keeper architecture. Subscribers sign an EIP-712 SubscriptionMandate with strict maxAmountPerPeriod and periodSeconds bounds; any external EOA or automation keeper can trigger settlement only when deterministic on-chain time and cap invariants pass, and subscribers can call revokeMandate() or cancelAllMandates() directly on-chain at any time.",
  },
  {
    q: "Can autonomous AI agents pay via HTTP 402 (x402)?",
    a: "Yes. Zerohold provides fail-closed HTTP 402 (x402) middleware that emits RFC-compliant Link terms-of-service headers, enforces HTTP 451 regional geo-fencing and X-Zerohold-Terms-Accept: v1 headers, and screens agent payer addresses before verifying sub-cent stablecoin payment proofs.",
  },
  {
    q: "How do onboarding attestation, geo-fencing, and compliance quarantine work?",
    a: "Merchants onboard through Instant Cryptographic Self-Serve Onboarding by binding public payout wallets and attesting to the Terms of Service and Prohibited Use Policy. Edges enforce HTTP 451 Geo-IP exclusions for sanctioned and restricted jurisdictions, while wallets and settlements pass through pluggable OFAC SDN, Chainalysis on-chain oracle, and KYT risk screening. Flagged passive transfers enter COMPLIANCE_QUARANTINED with checkout.session.completed webhooks suppressed.",
  },
  {
    q: "How do refunds work?",
    a: "Because Zerohold is strictly non-custodial, there are no unilateral chargebacks. Merchants initiate refunds directly from their own wallet to the customer and record the verified on-chain transaction hash via /v1/refunds/record for accounting reconciliation.",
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
