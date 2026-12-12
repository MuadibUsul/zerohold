import { SITE } from "@/lib/site";
import { FAQ } from "@/lib/faq";

export const dynamic = "force-static";

/** llms.txt — concise, machine-readable site & API summary for LLMs / AI answer engines (https://llmstxt.org). */
export function GET() {
  const u = SITE.url;
  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} is operated by ${SITE.operator.legalName} (${SITE.operator.jurisdiction}, ${SITE.operator.url}). Contact: ${SITE.operator.email}.

## How to Use Zerohold (3-Step Summary)

1. Provision credentials (30s): Open ${u}/dashboard?onboarding=1, bind a public EVM (0x...) or Solana (Base58) receiving wallet, and accept the Terms & Prohibited Use attestation to receive \`zh_mk_live_...\` (secret API key) and \`zh_whsec_...\` (HMAC webhook secret).
2. Create a checkout session:
   - Zero-code track: Generate a shareable \`https://checkout.zeroholdpay.com/c/zh_cs_live_...\` Payment Link inside the Merchant Console.
   - API track: \`POST https://api.zeroholdpay.com/v1/checkout/sessions\` with \`Authorization: Bearer zh_mk_live_...\` and JSON \`{"amount_usd":"149.00","description":"Pro Plan","client_reference_id":"ord_1","success_url":"https://...","cancel_url":"https://..."}\`.
3. Direct settlement & webhook fulfillment: Buyer pays 100% directly to the merchant's wallet via browser wallet (MetaMask, Rabby, Phantom) or Binance/OKX transfer (.0001 fingerprint). Zerohold verifies block finality + OFAC/KYT compliance and sends \`checkout.session.completed\` signed with \`Zerohold-Signature: t=<unix>,v1=<hmac_sha256_over_timestamp_dot_rawBody>\`.

## Key Architectural Facts

- Custody: none (0%). Payments transfer directly on-chain from payer to merchant wallet. Immutable router contracts hold zero balance and contain zero admin or proxy privileges; no private keys are stored.
- Fee Routing Modes: default \`SAAS_DIRECT\` mode charges 0.00% (0 bps) on-chain fee (100% direct Payer -> Merchant with zero protocol treasury address in the transaction). Optional \`PROTOCOL_SPLIT\` mode is hard-capped at 1.00% (100 bps) in contract bytecode.
- Assets & networks: whitelisted USDC and USDT on Base (3 blocks), Arbitrum One (5 blocks), BNB Chain (15 blocks), Polygon PoS (32 blocks), and Solana Mainnet (finalized native SPL).
- AI agents: HTTP 402 (x402) micropayment middleware (\`withZerohold402\`) enforcing HTTP 451 geo-fencing, \`X-Zerohold-Terms-Accept: v1\`, and pre-proof payer screening.
- Subscriptions: permissionless open-keeper EIP-712 \`SubscriptionMandate\` execution with direct on-chain subscriber \`revokeMandate()\` and \`cancelAllMandates()\`.
- Compliance tooling: HTTP 451 Geo-IP boundary, pluggable OFAC SDN + Chainalysis on-chain oracle + KYT risk screening, \`COMPLIANCE_QUARANTINED\` status with automatic webhook suppression, and RFC 6238 TOTP 2FA wallet tamper locks.

## Public Pages

- [Home](${u}/): 3-step onboarding overview, use cases, supported networks, and FAQ
- [Quickstart & API Documentation](${u}/docs): no-code payment links, REST API, Node SDK, HMAC webhook verification, and x402 guide
- [Legal Overview](${u}/legal)
- [Terms of Service](${u}/legal/terms)
- [Privacy Policy](${u}/legal/privacy)
- [Cookie Policy](${u}/legal/cookies)
- [Acceptable Use Policy](${u}/legal/acceptable-use)

## FAQ

${FAQ.map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
