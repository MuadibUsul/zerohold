import { SITE } from "@/lib/site";
import { FAQ } from "@/lib/faq";

export const dynamic = "force-static";

/** llms.txt — concise, machine-readable site summary for LLMs / AI answer engines (https://llmstxt.org). */
export function GET() {
  const u = SITE.url;
  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} is operated by ${SITE.operator.legalName} (${SITE.operator.jurisdiction}, ${SITE.operator.url}). Contact: ${SITE.operator.email}.

## Key facts

- Custody: none. Payments transfer directly on-chain from the payer's wallet to the merchant's bound wallet. Immutable router contracts hold zero balance and contain zero admin or proxy privileges; no private keys are stored.
- Fee Routing Modes: default SAAS_DIRECT mode charges 0.00% (0 bps) on-chain fee (100% direct Payer -> Merchant with zero protocol treasury address in the transaction), monetized off-chain via flat SaaS billing. Optional PROTOCOL_SPLIT mode is hard-capped at 1.00% (100 bps) in contract bytecode.
- Assets & networks: whitelisted USDC and USDT on Base, Arbitrum One, Polygon PoS, and BNB Chain; Solana via native SPL transfers.
- Payment methods: wallet checkout with one-click EIP-2612 permit; direct exchange transfers (Binance, OKX) matched by concurrency-safe 4-decimal amount fingerprints.
- Subscriptions: permissionless open-keeper EIP-712 SubscriptionMandate execution with direct on-chain subscriber revokeMandate() and cancelAllMandates().
- Developer experience: ergonomic REST API and Node SDK (@zerohold/sdk) with native zh_ resource prefixes (zh_cs_, zh_mk_, zh_whsec_), HMAC-SHA256 signed webhooks, and Instant Cryptographic Self-Serve Onboarding with mandatory Terms & Prohibited Use attestation.
- AI agents: HTTP 402 (x402) micropayment middleware enforcing HTTP 451 geo-fencing, X-Zerohold-Terms-Accept: v1, and pre-proof payer screening.
- Compliance tooling: HTTP 451 Geo-IP boundary, pluggable OFAC SDN + Chainalysis on-chain oracle + KYT risk screening, COMPLIANCE_QUARANTINED status with automatic webhook suppression, and RFC 6238 TOTP 2FA wallet tamper locks.
- Not a bank, custodian, or money transmitter; merchants are the seller of record and handle refunds directly from their own wallet.

## Pages

- [Home](${u}/): architecture overview, networks, API examples, and FAQ
- [Terms of Service](${u}/legal/terms)
- [Privacy Policy](${u}/legal/privacy)
- [Cookie Policy](${u}/legal/cookies): strictly necessary session storage only
- [Acceptable Use Policy](${u}/legal/acceptable-use): prohibited businesses and activities

## FAQ

${FAQ.map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
