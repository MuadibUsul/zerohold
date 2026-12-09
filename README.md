# Zerohold — Non-Custodial Dual-Rail Web3 Payment Routing Infrastructure

> **Instant Cryptographic Self-Serve Onboarding · 0% Custody Pool · Permissionless Open-Keeper Settlement**
> Built strictly according to [`non-custodial-payment-gateway.md`](./non-custodial-payment-gateway.md) with a Precision Minimalist Fintech Design System.

## Monorepo Structure

```text
├── apps/
│   ├── web-dashboard/      # Port 3000: Next.js 16 Precision Minimalist Landing + Multi-Tenant Console + Acme Cloud SaaS Billing Demo
│   ├── checkout-hosted/    # Port 3001: Next.js 16 Hosted Dual-Rail Checkout (/c/zh_cs_live_xxx)
│   ├── api-gateway/        # Port 4000: REST API (/v1/checkout/sessions, /v1/merchants, /v1/webhooks, /v1/x402) + HTTP 451 Geo-IP Guard
│   └── worker-indexer/     # Dual-RPC Failover EVM/Solana Scanner + Chain Reorg Rollback + Quarantine & Webhook Backoff Worker
├── packages/
│   ├── contracts-evm/      # Solidity 0.8.24 Immutable ZeroholdRouter.sol & Permissionless ZeroholdSubscriptionRouter.sol + Fuzz Tests
│   ├── solana-pay/         # Zero-Contract Solana 1-Leg Direct (SAAS_DIRECT) & 2-Leg Split Transaction Builder + O(1) Reference Verifier
│   ├── core-ledger/        # Zero-Float BigInt Scaling, SAVEPOINT 4-Decimal Fingerprint Lock, EIP-712, Geo-IP & Pluggable ComplianceScreener
│   ├── db/                 # PostgreSQL Migrations, Partial Unique Index, Prisma Schema & Dual pg / PGlite Engine
│   └── sdk-node/           # @zerohold/sdk (zh_ Native Resource Prefixes, HMAC Webhooks, withZerohold402 Middleware, ./compat Adapter)
└── docker/
    └── docker-compose.prod.yml
```

## Architecture Highlights

- **Zero Custody & Zero Admin Control**: Immutable Solidity 0.8.24 routers hold `0` token and `0` native balance at the end of every transaction. `ZeroholdSubscriptionRouter` implements a permissionless open-keeper `executeSubscriptionCharge` model where any EOA or decentralized automation keeper can trigger due charges within subscriber-signed EIP-712 caps, and subscribers can unilaterally call `revokeMandate` or `cancelAllMandates` on-chain at any time.
- **Dual Fee Routing (`SAAS_DIRECT` Default vs. `PROTOCOL_SPLIT`)**:
  - `SAAS_DIRECT` (default): `feeBps = 0` on-chain. 100% of payer stablecoins settle directly `Payer -> Merchant` (including a 1-leg direct SPL transfer on Solana with zero protocol treasury address in the transaction), monetized off-chain via flat SaaS software subscriptions.
  - `PROTOCOL_SPLIT` (opt-in): Hard-capped at `MAX_FEE_BPS = 100` (`1.00%`), cryptographically committed inside the EIP-712 quote or subscription mandate.
- **Multi-Layer Geo-Fencing & KYT Quarantine**: Shared `HTTP 451 Unavailable For Legal Reasons` Geo-IP boundary across Gateway, Console, Hosted Checkout, and `/v1/x402`, paired with a pluggable `ComplianceScreener` (deterministic OFAC SDN hash-set, on-chain Chainalysis Sanctions Oracles, and optional async KYT risk scoring) and automatic `COMPLIANCE_QUARANTINED` webhook suppression.
- **Native Resource Identifiers**: `zh_cs_live_` / `zh_cs_test_` (Checkout Sessions), `zh_mk_live_` / `zh_mk_test_` (Merchant API Keys), `zh_pk_live_` / `zh_pk_test_` (Publishable Keys), and `zh_whsec_` (Webhook Signing Secrets).

## Quick Start (Zero External Daemons Needed Locally)

```bash
pnpm install
pnpm test
pnpm build
```

Run the full 3-service local stack (automatically uses embedded WASM PGlite when `DATABASE_URL` is unset):

```bash
pnpm --filter @zerohold/api-gateway dev
pnpm --filter @zerohold/web-dashboard dev
pnpm --filter @zerohold/checkout-hosted dev
```

- **Landing & Merchant Console**: `http://localhost:3000`
- **Acme Cloud `/app/billing` Flat SaaS Dogfood Demo**: `http://localhost:3000/demo/saas-billing`
- **Hosted Checkout**: `http://localhost:3001/c/zh_cs_live_...`
- **API Gateway Health**: `http://localhost:4000/health`
