# Zerohold v5 — Global Non-Custodial Clearing Network & Radar AML Infrastructure for Internet & Agentic Commerce

> **Sovereign Direct-to-Treasury Clearing · 0% Custody Pool · v5 5-Layer Radar AML & Zero-Restart Blacklist · Native 1:1 `EURC` Euro Clearing · `ERC-7683` Cross-Chain Intents · 10-Currency FX · ERC-1271 Smart Accounts · Sub-2ms `x402` Agent Passes**
> Built strictly according to [`non-custodial-payment-gateway.md`](./non-custodial-payment-gateway.md) with a Precision Minimalist Fintech Design System.

## Monorepo Structure

```text
├── apps/
│   ├── web-dashboard/      # Port 3000: Next.js 16 Precision Minimalist Landing + Multi-Tenant Console + Wallets & AML Radar Command Center
│   ├── checkout-hosted/    # Port 3001: Next.js 16 Hosted Multi-Rail Checkout (/c/zh_cs_live_xxx) with 1:1 EURC, ERC-7683 Intents & Hold/Quarantine UX
│   ├── api-gateway/        # Port 4000: REST API (/v1/checkout/sessions, /v1/compliance/*, /v1/intents, /v1/merchants, /v1/webhooks, /v1/x402) + HTTP 451 Guard
│   └── worker-indexer/     # Dual-RPC Failover EVM/Solana Scanner + Chain Reorg Rollback + Radar AML Hold/Quarantine & Webhook Backoff Worker
├── packages/
│   ├── contracts-evm/      # Solidity 0.8.24 Immutable ZeroholdRouter.sol & Permissionless ZeroholdSubscriptionRouter.sol + Fuzz Tests
│   ├── solana-pay/         # Zero-Contract Solana 1-Leg Direct (SAAS_DIRECT) & 2-Leg Split Builder (USDC/USDT/EURC) + O(1) Reference Verifier
│   ├── core-ledger/        # Zero-Float BigInt FX, 1:1 EUR->EURC Parity, ERC-7683 Intent Builder, Radar AML Engine (aml-radar.ts) & ComplianceScreener
│   ├── db/                 # PostgreSQL Migrations (001..010), Partial Unique Fingerprint Index, intent_settlements, compliance_denylist & aml_risk_events
│   └── sdk-node/           # @zerohold/sdk (zh_ Native Prefixes, Radar AML Compliance Client, EURC & Intents, HMAC Webhooks, withZerohold402, ./compat)
└── docker/
    ├── Dockerfile              # Multi-stage linux/amd64 node:22-alpine build, cache stripping & unprivileged USER node
    ├── docker-compose.prod.yml # Hardened 4 GB VPS runtime topology (pull_policy: never, zero remote build blocks)
    ├── build-local-amd64.ps1   # Local dev machine linux/amd64 Buildx builder + SHA-256 tarball exporter
    ├── deploy-vps-load.sh      # Zero-build POSIX VPS loader (SHA-256 verify -> docker load -> compose up --no-build)
    └── 80-zerohold.caddy       # Multi-vhost Caddy reverse proxy with HSTS & immutable asset caching
```

## Architecture Highlights

- **Zero Custody & Zero Admin Control**: Immutable Solidity 0.8.24 routers hold `0` token and `0` native balance at the end of every transaction. `ZeroholdSubscriptionRouter` implements a permissionless open-keeper `executeSubscriptionCharge` model where any EOA or decentralized automation keeper can trigger due charges within subscriber-signed EIP-712 caps, and subscribers can unilaterally call `revokeMandate` or `cancelAllMandates` on-chain at any time.
- **Dual Fee Routing (`SAAS_DIRECT` Default vs. `PROTOCOL_SPLIT`)**:
  - `SAAS_DIRECT` (default): `feeBps = 0` on-chain. 100% of payer stablecoins settle directly `Payer -> Merchant` (including a 1-leg direct SPL transfer on Solana with zero protocol treasury address in the transaction), monetized off-chain via flat SaaS software subscriptions.
  - `PROTOCOL_SPLIT` (opt-in): Hard-capped at `MAX_FEE_BPS = 100` (`1.00%`), cryptographically committed inside the EIP-712 quote or subscription mandate.
- **v5 Radar AML & 5-Layer Anti-Black-Fund Architecture (`/v1/compliance/*`)**:
  1. **Layer 1 — Edge & Gateway Geo-IP Legal Boundary (`HTTP 451`)**: Shared Geo-IP enforcement across Gateway, Console, Hosted Checkout, `/v1/intents`, and `/v1/x402` for restricted jurisdictions.
  2. **Layer 2 — Pluggable `ComplianceScreener` (OFAC SDN + Chainalysis Oracles + KYT)**: Deterministic sub-millisecond OFAC SDN hash-set, live on-chain Chainalysis Sanctions Oracles (`0x3A91…739B` on Base, `0x40C5…C8fb` on Arbitrum/Ethereum/Polygon/BSC), and optional async KYT ransomware/darknet/mixer cluster scoring.
  3. **Layer 3 — Zero-Restart Dynamic Address Blacklist (`compliance_denylist`)**: Global and merchant-scoped instant blacklisting (`GET/POST/DELETE /v1/compliance/denylist`, plus 1-click `"⛔ Blacklist"` directly from the Payments ledger) for EVM (`0x...`) and Solana (`Base58`) wallets across `ANY` or specific chains (`RANSOMWARE`, `MIXER`, `STOLEN_FUNDS`, `FRAUD`, `MANUAL_AML_BLOCK`). Enforced immediately across `/quote-router`, `/v1/x402/*`, `/v1/intents/:id/confirm-fill`, and EVM/Solana indexers with zero container restarts.
  4. **Layer 4 — Self-Dealing Wash-Trade Loop Guard (`SELF_DEALING_WASH_TRADE`)**: Automatically blocks any merchant's own bound payout wallets from paying its own checkout sessions (`block_self_dealing = true` by default), eliminating circular wash-trading and artificial volume laundering.
  5. **Layer 5 — 1h Anti-Structuring Smurfing & 24h Behavioral Velocity Engine**: Per-merchant configurable policy (`GET/POST /v1/compliance/policy`: `max_single_tx_usd`, `max_payer_24h_usd`, `max_structuring_tx_1h`). Rejects router quotes pre-broadcast (`403 aml_velocity_hold_triggered`) and places anomalous passive transfers into `COMPLIANCE_HOLD` (`SINGLE_TX_THRESHOLD`, `ANTI_STRUCTURING_SMURFING`, `VELOCITY_24H_CAP`) while suppressing `checkout.session.completed`.
  - **Quarantine Review Queue, Opt-In Alert Webhooks & SAR JSON Export**: Compliance officers review `COMPLIANCE_HOLD` orders in the **Wallets & AML Radar** console (`POST /v1/compliance/sessions/:id/review`: `APPROVE_RELEASE` -> `PAID` + webhook dispatch, or `PERMANENT_QUARANTINE_AND_DENYLIST`), whereas sanctioned/blacklisted `COMPLIANCE_QUARANTINED` orders are permanently locked (`403 cannot_release_sanctioned_quarantine`). Supports opt-in `checkout.session.compliance_hold` / `checkout.session.compliance_quarantined` risk alert webhooks (`alert_webhooks_enabled`), immutable `aml_risk_events` (`GET /v1/compliance/risk-events`), and 1-click regulator-ready SAR JSON Audit Reports (`GET /v1/compliance/sar-export.json`, schema `zerohold.aml.sar.v5`).
- **v4 Sovereign Euro & Cross-Chain Intent Clearing**:
  - **Official Circle `EURC` (`1:1` Native Euro Zero-FX Parity)**: Native settlement support for official Circle `EURC` on **Base** (`0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42`, 6 decimals, EIP-2612 Permit 1-click & 4-decimal micro-fingerprint direct transfer) and **Solana** (`HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr`, 6 decimals, 1-leg atomic SPL transfer & `O(1)` reference indexing). Checkout sessions priced in `EUR` settling in `EURC` clear at exact **`1:1` parity (`100.00 EUR -> 100.000000 EURC`, `0.00%` FX spread)** across both router/atomic and micro-fingerprint direct rails.
  - **`ERC-7683` Non-Custodial Cross-Chain Intent Solver Integration (`/v1/intents`)**: Buyers holding liquidity on external origin chains (`optimism-usdc`, `arbitrum-usdc`, `ethereum-eth`, `solana-usdt`, etc.) receive standard `ERC-7683` cross-chain intent quotes (`zh_intent_`, deterministic `erc7683_order_hash`) routed via official Across SpokePool v3 / Relay Depository contracts with ABI-encoded `ZeroholdRouter.payOrder` `target_router_calldata`. Solvers fill destination stablecoins directly into the merchant's single bound Safe/treasury (`GET /v1/intents`, `GET /v1/checkout/sessions/:id/intent`, `POST /v1/intents/:intentId/confirm-fill`) with solver OFAC/KYT + dynamic denylist screening and on-chain transfer verification—preserving **0% protocol custody**.
  - **Local `linux/amd64` Prebuilt Container Release Pipeline (Zero Remote VPS Build)**: Purpose-built for ~4 GB RAM shared production VPS environments. `docker/docker-compose.prod.yml` omits all `build:` definitions and enforces `pull_policy: never`; images are always compiled locally via `docker/build-local-amd64.ps1`, attested with SHA-256, and activated remotely via `docker/deploy-vps-load.sh` (`docker load` + `docker compose up -d --no-build`).
- **Native Resource Identifiers**: `zh_cs_live_` / `zh_cs_test_` (Checkout Sessions), `zh_pl_live_` / `zh_pl_test_` (Reusable Multi-Buyer Payment Links), `zh_intent_` (`ERC-7683` Cross-Chain Intent Orders), `zh_aml_` (Immutable AML Risk Events), `zh_rcpt_` (Tamper-Evident Cryptographic Tax Receipts), `zh_x402_pass_` (Sub-2ms Pre-Funded AI Agent Session Passes), `zh_mk_live_` / `zh_mk_test_` (Merchant API Keys), `zh_pk_live_` / `zh_pk_test_` (Publishable Keys), and `zh_whsec_` (Webhook Signing Secrets).
- **v3 Enterprise Financial OS Foundation**:
  - **ERC-1271 / ERC-7913 Universal Smart Account Support**: Both `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` validate EOA ECDSA AND `ERC-1271` contract signatures (Safe Multisigs, Passkey Smart Wallets, Scoped Agent Accounts) plus batch open-keeper recurring billing (`executeBatchSubscriptionCharges`).
  - **10-Currency Deterministic FX & Cryptographic Receipts**: Price in `USD`, `EUR`, `GBP`, `SGD`, `JPY`, `HKD`, `CAD`, `AUD`, `CHF`, or `AED` with zero-float `BigInt` FX locking and download SHA-256 + HMAC attested `zh_rcpt_` invoices upon chain finality.
  - **Mission-Critical Distributed Reliability**: Stripe-grade `Idempotency-Key` replay safety (`409 Conflict` on payload mismatch), `O(log N)` PostgreSQL aggregated telemetry, and `FOR UPDATE SKIP LOCKED` concurrency-safe webhook workers.
  - **Sub-2ms `x402` Agent Session Passes**: One direct on-chain USDC settlement into the merchant's wallet mints a non-custodial bearer pass (`X-Zerohold-402-Session`) clearing thousands of zero-gas MCP/API tool calls in `< 2ms`.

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

- **Landing & Merchant Console (`Wallets & AML Radar`)**: `http://localhost:3000`
- **Acme Cloud `/app/billing` Flat SaaS Dogfood Demo**: `http://localhost:3000/demo/saas-billing`
- **Hosted Checkout**: `http://localhost:3001/c/zh_cs_live_...`
- **API Gateway Health**: `http://localhost:4000/health`

## Production Release Pipeline (Local `linux/amd64` Build -> Zero-Build 4 GB VPS Load)

> **CRITICAL DEPLOYMENT INVARIANT**: Never execute `docker build`, `docker compose build`, `npm ci`, `pnpm build`, or `next build` on the 4 GB RAM production VPS.

1. **Build `linux/amd64` image & SHA-256 archive locally on the developer workstation**:
   ```powershell
   .\docker\build-local-amd64.ps1
   # Optional gzip compression: .\docker\build-local-amd64.ps1 -Compress
   ```
   Outputs `dist-images/zerohold-monorepo-prod-amd64.tar` and `dist-images/zerohold-monorepo-prod-amd64.tar.sha256`.

2. **Upload prebuilt image archive + checksum to the VPS**:
   ```bash
   scp dist-images/zerohold-monorepo-prod-amd64.tar* user@vps:/opt/zerohold/dist-images/
   ```

3. **Verify SHA-256, `docker load`, and start services with `--no-build` & `pull_policy: never`**:
   ```bash
   ssh user@vps "cd /opt/zerohold && sh ./docker/deploy-vps-load.sh"
   ```
