import { SITE } from "@/lib/site";
import { FAQ } from "@/lib/faq";

export const dynamic = "force-static";

/** llms.txt — concise, machine-readable site & API summary for LLMs / AI answer engines (https://llmstxt.org). */
export function GET() {
  const u = SITE.url;
  const body = `# ${SITE.name} (v5 Global Clearing, Agentic Commerce & Radar AML Network)

> ${SITE.description}

${SITE.name} is operated by ${SITE.operator.legalName} (${SITE.operator.jurisdiction}, ${SITE.operator.url}). Contact: ${SITE.operator.email}.

## Core Clearing & Compliance Capabilities (v5)

1. Zero-Custody Sovereign Settlement (0% Custody Pool):
   - Immutable Solidity 0.8.24 routers (\`ZeroholdRouter\`, \`ZeroholdSubscriptionRouter\`) hold 0 token and 0 native balance at block end, with universal EOA + \`ERC-1271\` / \`ERC-7913\` Smart Account (Safe Multisig / Passkey) verification and batch open-keeper execution.
   - Official Circle \`EURC\` support on Base (\`0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42\`, EIP-2612 single-signature Permit) and Solana (\`HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr\`, 1-Leg native SPL) with deterministic \`1:1\` \`EUR -> EURC\` zero-FX parity (\`native_fx_parity: true\`).
   - \`ERC-7683\` Non-Custodial Cross-Chain Intent Solver routing (\`GET /v1/intents\`, \`GET /v1/checkout/sessions/:id/intent\`, \`POST /v1/intents/:intentId/confirm-fill\`): Across SpokePool v3 / Relay solvers execute ABI-encoded \`ZeroholdRouter.payOrder\` target calldata directly into a single merchant Safe treasury with OFAC/KYT & dynamic denylist solver screening.
   - Solana 1-Leg Direct native SPL atomic transfers (\`USDC\`, \`USDT\`, \`EURC\`) indexed in O(1) via ephemeral reference pubkeys.
   - Concurrency-safe 4-decimal micro-fingerprints (\`.0001\`..\`.4999\`) matching direct Binance / OKX withdrawals without intermediate sweep wallets.
2. Global Multi-Currency Presentment & Enterprise Financial OS:
   - Price in 10 currencies (\`USD\`, \`EUR\`, \`GBP\`, \`SGD\`, \`JPY\`, \`HKD\`, \`CAD\`, \`AUD\`, \`CHF\`, \`AED\`) via \`POST /v1/checkout/sessions\` or reusable multi-buyer Payment Links (\`POST /v1/payment-links\` -> \`zh_pl_...\`).
   - Stripe-grade \`Idempotency-Key\` replay safety (\`409 Conflict\` on payload mismatch).
   - Tamper-evident Cryptographic Settlement Receipts & Tax Invoices (\`GET /v1/checkout/sessions/:id/receipt\` -> \`zh_rcpt_...\`) signed with SHA-256 + HMAC attestation.
3. Agentic Commerce & Sub-2ms HTTP 402 (\`x402\`):
   - Drop-in \`withZerohold402\` middleware supporting both single-tx proofs (\`X-Zerohold-402-Payment\`) and sub-2ms zero-gas pre-funded Agent Session Passes (\`POST /v1/x402/sessions\` -> \`X-Zerohold-402-Session: zh_x402_pass_...\`).
   - Enforces HTTP 451 Geo-IP boundaries, \`X-Zerohold-Terms-Accept: v1\`, and pre-proof OFAC/KYT + zero-restart AML denylist & self-dealing screening.
4. v5 Radar AML & 5-Layer Anti-Black-Fund Architecture (\`/v1/compliance/*\`):
   - Layer 1 & 2: Edge/gateway \`HTTP 451\` Geo-IP boundary + deterministic OFAC SDN, Chainalysis on-chain Sanctions Oracles, and KYT cluster screening.
   - Layer 3: Zero-restart dynamic address blacklisting (\`compliance_denylist\`, \`GET/POST/DELETE /v1/compliance/denylist\`) across \`ANY\` or specific chains (\`RANSOMWARE\`, \`MIXER\`, \`STOLEN_FUNDS\`, \`FRAUD\`, \`MANUAL_AML_BLOCK\`) for EVM (\`0x...\`) and Solana (\`Base58\`) counterparties.
   - Layer 4: Self-Dealing Wash-Trade Loop Guard (\`SELF_DEALING_WASH_TRADE\`) preventing a merchant's own bound treasury wallets from paying its own checkout sessions.
   - Layer 5: 1h Anti-Structuring Smurfing (\`ANTI_STRUCTURING_SMURFING\`) & 24h Behavioral Velocity / Single-Tx Threshold Engine (\`GET/POST /v1/compliance/policy\`) placing anomalous passive transfers into \`COMPLIANCE_HOLD\` while suppressing \`checkout.session.completed\`.
   - Compliance Review Queue, Opt-In Alert Webhooks & SAR Export: Officer review via \`POST /v1/compliance/sessions/:id/review\` (\`APPROVE_RELEASE\` for \`COMPLIANCE_HOLD\` only; \`COMPLIANCE_QUARANTINED\` is locked with \`403\`), opt-in \`checkout.session.compliance_hold\` / \`checkout.session.compliance_quarantined\` webhooks, immutable \`aml_risk_events\`, and downloadable SAR JSON audit reports (\`GET /v1/compliance/sar-export.json\`, schema \`zerohold.aml.sar.v5\`).

## Public Pages

- [Home](${u}/): Global clearing terminal, 4-layer architecture, multi-currency developer integration, and scale economics
- [Quickstart & API Documentation](${u}/docs): Payment links, multi-currency REST API, Idempotency-Key, Cryptographic Receipts, Radar AML endpoints, HMAC webhooks, and x402 Session Passes
- [Legal Overview](${u}/legal)
- [Terms of Service](${u}/legal/terms)
- [Privacy Policy](${u}/legal/privacy)
- [Acceptable Use Policy](${u}/legal/acceptable-use)

## FAQ

${FAQ.map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
