# Zerohold — Non-Custodial Web3 Stripe Infrastructure

> **Zero Enterprise KYB · 0% Custody Pool · 0.4% Pure Tech Routing Fee**
> Built strictly according to [`non-custodial-payment-gateway.md`](./non-custodial-payment-gateway.md) with a Stripe-inspired (`stripe.com`) visual design system.

## Monorepo Structure

```text
├── apps/
│   ├── web-dashboard/      # Port 3000: Next.js 16 Stripe-styled Landing + Multi-Tenant Console + Acme Cloud Billing Demo
│   ├── checkout-hosted/    # Port 3001: Next.js 16 Hosted Dual-Rail Checkout (/c/cs_live_xxx)
│   ├── api-gateway/        # Port 4000: REST API (/v1/checkout/sessions, /v1/merchants, /v1/webhooks, /v1/x402)
│   └── worker-indexer/     # Dual-RPC Failover EVM/Solana Scanner + Chain Reorg Rollback + Webhook Backoff Worker
├── packages/
│   ├── contracts-evm/      # Solidity 0.8.24 ZeroholdRouter.sol & ZeroholdSubscriptionRouter.sol + EVM Bytecode & Fuzz Tests
│   ├── solana-pay/         # Zero-Contract Solana 2-Leg Atomic Transaction Builder & O(1) Reference Pubkey Verifier
│   ├── core-ledger/        # Zero-Float BigInt Scaling, SAVEPOINT 4-Decimal Fingerprint Lock, EIP-712, OFAC & RFC 6238 TOTP
│   ├── db/                 # PostgreSQL Migrations, Partial Unique Index, Prisma Schema & Dual pg / PGlite Engine
│   └── sdk-node/           # @zerohold/sdk (1:1 stripe-node compatible + HMAC Webhooks + withZerohold402 AI Middleware)
└── docker/
    └── docker-compose.prod.yml
```

## Quick Start (Zero External Daemons Needed Locally)

```bash
pnpm install
pnpm test
pnpm build
```

Run the full 3-service local stack (uses embedded WASM PostgreSQL automatically if `DATABASE_URL` is unset):

```bash
pnpm --filter @zerohold/api-gateway dev
pnpm --filter @zerohold/web-dashboard dev
pnpm --filter @zerohold/checkout-hosted dev
```

- **Landing & Merchant Console**: `http://localhost:3000`
- **Acme Cloud `/app/billing` Dogfood Demo**: `http://localhost:3000/demo/saas-billing`
- **Hosted Checkout**: `http://localhost:3001`
- **API Gateway**: `http://localhost:4000/health`
