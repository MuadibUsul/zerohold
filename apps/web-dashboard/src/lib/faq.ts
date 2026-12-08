/**
 * Public FAQ — rendered visibly on the homepage AND emitted as FAQPage JSON-LD.
 * Written as self-contained, factual answers so search engines and AI answer engines can quote them directly (GEO).
 */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Zerohold?",
    a: "Zerohold is a non-custodial stablecoin payment gateway operated by Mosiken LLC. It lets SaaS companies, developers and AI agents accept USDC and USDT payments that settle directly into the merchant's own wallet, using a Stripe-compatible API, signed webhooks and a hosted checkout.",
  },
  {
    q: "Does Zerohold hold my funds or private keys?",
    a: "No. Every payment is split on-chain in a single atomic transaction: the merchant's share goes straight to the merchant's wallet and the routing fee goes to the protocol. The router contract keeps a zero balance, and Zerohold never stores private keys or seed phrases.",
  },
  {
    q: "How much does Zerohold cost?",
    a: "There is no setup or monthly fee. The default routing fee is 0.40% per successful payment, deducted in the same transaction. The smart contract enforces a hard maximum fee of 2.00%. Blockchain network (gas) fees are separate and set by each network.",
  },
  {
    q: "Which blockchains and stablecoins are supported?",
    a: "Zerohold supports USDC and USDT on Base, Arbitrum One, Polygon and BNB Chain, plus Solana via Solana Pay. Customers can pay with a wallet using a one-click EIP-2612 permit, or by direct transfer from an exchange such as Binance or OKX using a unique amount fingerprint.",
  },
  {
    q: "Is the Zerohold API compatible with Stripe?",
    a: "Yes. The Node SDK mirrors stripe-node conventions — checkout sessions, payment objects and t=…,v1=… HMAC-SHA256 webhook signatures — so existing Stripe integrations can be adapted with minimal changes.",
  },
  {
    q: "Can AI agents pay with Zerohold?",
    a: "Yes. Zerohold implements HTTP 402 (x402) micropayments: an API can respond with 402 Payment Required, and an AI agent pays in stablecoins and retries the request with a payment receipt. Middleware is provided for Node.js servers.",
  },
  {
    q: "Do merchants need KYB to start, and how does sanctions screening work?",
    a: "Developers can create API keys in about 60 seconds without a lengthy KYB queue. Every EVM payout wallet, router quote, subscription mandate, x402 receipt and indexed transfer is screened live against Chainalysis on-chain sanctions oracles (0x3A91…739B on Base, 0x40C5…C8fb on Arbitrum/Ethereum/Polygon/BNB) and Solana addresses against OFAC SDN lists on a fail-closed basis, placing flagged passive transfers into COMPLIANCE_HOLD. This screens designated sanctions lists rather than providing full KYT transaction forensics, and merchants remain responsible for their own regulatory compliance.",
  },
  {
    q: "How do refunds work?",
    a: "Because Zerohold is non-custodial, there are no chargebacks. Refunds are sent by the merchant from their own wallet to the customer, and Zerohold records them against the original payment for reconciliation.",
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
