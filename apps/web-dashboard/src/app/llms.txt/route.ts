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

- Custody: none. Payments are split atomically on-chain; the merchant's share goes directly to the merchant's wallet. The router contract keeps a zero balance and no private keys are stored.
- Pricing: no setup or monthly fee; 0.40% routing fee per successful payment; contract-enforced maximum of 2.00%. Network gas fees are separate.
- Assets & networks: USDC and USDT on Base, Arbitrum One, Polygon, BNB Chain; Solana via Solana Pay.
- Payment methods: wallet checkout with one-click EIP-2612 permit; direct exchange transfers (e.g. Binance, OKX) matched by a unique 4-decimal amount fingerprint.
- Developer experience: Stripe-compatible REST API and Node SDK, HMAC-SHA256 signed webhooks (t=…,v1=…), hosted checkout, sandbox keys in about 60 seconds.
- AI agents: HTTP 402 (x402) micropayment middleware for paid APIs.
- Compliance tooling: fail-closed live sanctions screening across all rails — Chainalysis on-chain sanctions oracles for EVM addresses (0x3A91…739B on Base, 0x40C5…C8fb on Arbitrum/Ethereum/Polygon/BNB) and OFAC SDN lists for Solana, immutable screening audit logs, COMPLIANCE_HOLD quarantine for flagged passive transfers, and TOTP 2FA required to change payout wallets. Sanctions screening checks designated lists only and is not full KYT forensics.
- Not a bank, custodian or money transmitter; merchants are the seller of record and handle refunds (no chargebacks).

## Pages

- [Home](${u}/): product overview, networks, API examples and FAQ
- [Terms of Service](${u}/legal/terms)
- [Privacy Policy](${u}/legal/privacy)
- [Cookie Policy](${u}/legal/cookies): no advertising or analytics cookies
- [Acceptable Use Policy](${u}/legal/acceptable-use): prohibited businesses and activities

## FAQ

${FAQ.map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
