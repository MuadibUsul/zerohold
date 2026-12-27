# Zerohold v6 — Global Non-Custodial Clearing Network, Commercial SaaS OS & Radar AML Infrastructure for Internet & Agentic Commerce

> **Sovereign Direct-to-Treasury Clearing · 0% Custody Pool · v6 Commercial Production Suite (Live FX Oracle, Self-Dogfooded SaaS Billing & White-Label Checkout, Email+2FA Key Recovery, npm `@zerohold/sdk` v3.0.0, Ops Sentinel Alerts & Encrypted R2/S3 Backups) · v5 5-Layer Radar AML & Zero-Restart Blacklist · Native 1:1 `EURC` Euro Clearing · `ERC-7683` Cross-Chain Intents · ERC-1271 Smart Accounts · Sub-2ms `x402` Agent Passes**
> Built strictly according to [`non-custodial-payment-gateway.md`](./non-custodial-payment-gateway.md) with a Precision Minimalist Fintech Design System.

## Monorepo Structure

```text
├── apps/
│   ├── web-dashboard/      # Port 3000: Next.js 16 Landing + Multi-Tenant Console + Email/2FA Recovery + Plans & White-Label Studio + AML Radar
│   ├── checkout-hosted/    # Port 3001: Next.js 16 Hosted Multi-Rail Checkout (/c/zh_cs_live_xxx) with White-Label Mode, Email Receipts, 1:1 EURC & ERC-7683
│   ├── api-gateway/        # Port 4000: REST API (/v1/checkout/sessions, /v1/billing/*, /v1/fx/*, /v1/compliance/*, /v1/intents, /v1/merchants, /v1/x402)
│   └── worker-indexer/     # Dual-RPC Failover EVM/Solana Scanner + Reorg Rollback + Radar AML Hold/Quarantine + Ops Sentinel Alerts & Webhook Worker
├── packages/
│   ├── contracts-evm/      # Solidity 0.8.24 Immutable ZeroholdRouter.sol & ZeroholdSubscriptionRouter.sol + Unified Etherscan v2 Deploy/Verify CLI
│   ├── solana-pay/         # Zero-Contract Solana 1-Leg Direct (SAAS_DIRECT) & 2-Leg Split Builder (USDC/USDT/EURC) + O(1) Reference Verifier
│   ├── core-ledger/        # Zero-Float BigInt Live FX Oracle, Transactional Mailer, Ops Sentinel Alerting, 1:1 EURC, ERC-7683 Intents & Radar AML Engine
│   ├── db/                 # PostgreSQL Migrations (001..011), Fingerprint Index, intent_settlements, compliance_denylist, platform_plan_upgrades & recovery OTPs
│   └── sdk-node/           # Public npm @zerohold/sdk v3.0.0 (Workspace .ts + publishConfig ESM dist/, Multi-Currency, AML, Intents, HMAC Webhooks, x402)
└── docker/
    ├── Dockerfile                    # Multi-stage linux/amd64 node:22-alpine build, cache stripping & unprivileged USER node
    ├── docker-compose.prod.yml       # Hardened 4 GB VPS runtime topology (pull_policy: never, zero remote build blocks)
    ├── build-local-amd64.ps1         # Local dev machine linux/amd64 Buildx builder + SHA-256 tarball exporter
    ├── deploy-vps-load.sh            # Zero-build POSIX VPS loader (SHA-256 verify -> docker load -> compose up --no-build)
    ├── backup-postgres-encrypted.sh  # Streaming pg_dump -> AES-256-CBC PBKDF2 + SHA-256 + R2/S3 offsite backup & retention pruning
    ├── restore-postgres-encrypted.sh # SHA-256 verified + TOC-checked atomic --single-transaction PostgreSQL disaster recovery
    └── 80-zerohold.caddy             # Multi-vhost Caddy reverse proxy with HSTS & immutable asset caching
```

## Architecture Highlights

- **Zero Custody & Zero Admin Control**: Immutable Solidity 0.8.24 routers hold `0` token and `0` native balance at the end of every transaction. `ZeroholdSubscriptionRouter` implements a permissionless open-keeper `executeSubscriptionCharge` model where any EOA or decentralized automation keeper can trigger due charges within subscriber-signed EIP-712 caps, and subscribers can unilaterally call `revokeMandate` or `cancelAllMandates` on-chain at any time.
- **Dual Fee Routing (`SAAS_DIRECT` Default vs. `PROTOCOL_SPLIT`)**:
  - `SAAS_DIRECT` (default): `feeBps = 0` on-chain. 100% of payer stablecoins settle directly `Payer -> Merchant` (including a 1-leg direct SPL transfer on Solana with zero protocol treasury address in the transaction), monetized off-chain via flat SaaS software subscriptions.
  - `PROTOCOL_SPLIT` (opt-in): Hard-capped at `MAX_FEE_BPS = 100` (`1.00%`), cryptographically committed inside the EIP-712 quote or subscription mandate.
- **v6 Commercial Production Suite (`011_commercial_production_v6.sql`)**:
  1. **Live Commercial Multi-Currency FX Rate Oracle (`fx-oracle.ts`, `GET /v1/currencies`, `POST /v1/fx/refresh`)**: Zero-float `BigInt` live FX rate feed (`FX_LIVE_ENABLED`, `FX_FEED_URL`, `FX_SPREAD_BPS`) across all 10 presentment currencies (`USD`, `EUR`, `GBP`, `SGD`, `JPY`, `HKD`, `CAD`, `AUD`, `CHF`, `AED`) with a 3.5s timeout, automatic `REFERENCE_FALLBACK` resilience, and exact `1:1` native `EUR -> EURC` parity preservation.
  2. **Self-Dogfooded SaaS Plan Billing & White-Label Checkout Studio (`/v1/billing/plans`, `/v1/billing/upgrade`, `/v1/merchants/branding`)**: Workspaces upgrade from `STARTER` (`$0/mo`) to `GROWTH` (`$99/mo`) or `ENTERPRISE` (`$499/mo`) via on-chain verified USDC settlement (`platform_plan_upgrades` with anti-replay `tx_hash` checking), unlocking custom White-Label Hosted Checkout (`whitelabel_enabled`, custom hex `brand_accent_color`, `brand_logo_url`, and unbranded settlement footer).
  3. **Self-Serve Email OTP + Mandatory TOTP 2FA API Key Recovery & Transactional Mailer (`transactional-mailer.ts`)**: Anti-enumeration SHA-256 hashed 6-digit Email OTP challenges (`merchant_recovery_challenges`, 10-min TTL, 5-attempt lockout) paired with mandatory RFC 6238 TOTP verification when 2FA is active (`POST /v1/merchants/recovery/request` & `/confirm`), wallet mutation security alerts, and 1-click buyer cryptographic receipt emails (`POST /v1/checkout/sessions/:id/send-receipt`) via Resend API, custom webhook, or zero-crash dry-run fallback.
  4. **Real-Time Operational Sentinel Alerting (`ops-alerting.ts`)**: Non-blocking 3.5s-bounded Telegram Bot (`OPS_TELEGRAM_BOT_TOKEN` + `OPS_TELEGRAM_CHAT_ID`) and Slack/PagerDuty/Feishu webhook (`OPS_ALERT_WEBHOOK_URL`) alerts on `AML_QUARANTINE`, `AML_HOLD`, `WEBHOOK_TERMINAL_FAILURE`, and `INDEXER_RPC_FAILURE`.
  5. **Public npm `@zerohold/sdk` v3.0.0, Unified Etherscan v2 Deploy CLI & Encrypted R2/S3 Backups**: Dual workspace `.ts` + `publishConfig` compiled ESM `dist/` npm packaging (`npm install @zerohold/sdk`), automatic Etherscan v2 contract verification (`cli-deploy.ts` across Base/Arbitrum/Polygon/BSC), and streaming AES-256-CBC PBKDF2 + SHA-256 PostgreSQL backup/restore scripts (`docker/backup-postgres-encrypted.sh` & `docker/restore-postgres-encrypted.sh`) with Cloudflare R2 / S3 upload.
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
- **Native Resource Identifiers**: `zh_cs_live_` / `zh_cs_test_` (Checkout Sessions), `zh_pl_live_` / `zh_pl_test_` (Reusable Multi-Buyer Payment Links), `zh_intent_` (`ERC-7683` Cross-Chain Intent Orders), `zh_aml_` (Immutable AML Risk Events), `zh_rcpt_` (Tamper-Evident Cryptographic Tax Receipts), `zh_x402_pass_` (Sub-2ms Pre-Funded AI Agent Session Passes), `zh_mk_live_` / `zh_mk_test_` (Merchant API Keys), `zh_pk_live_` / `zh_pk_test_` (Publishable Keys), and `zh_whsec_` (Webhook Signing Secrets).
- **v3 Enterprise Financial OS Foundation**:
  - **ERC-1271 / ERC-7913 Universal Smart Account Support**: Both `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` validate EOA ECDSA AND `ERC-1271` contract signatures (Safe Multisigs, Passkey Smart Wallets, Scoped Agent Accounts) plus batch open-keeper recurring billing (`executeBatchSubscriptionCharges`).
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

- **Landing & Merchant Console (`Plans & Fee Mode`, `Wallets & AML Radar`, `Recover Key`)**: `http://localhost:3000`
- **Acme Cloud `/app/billing` Flat SaaS Dogfood Demo**: `http://localhost:3000/demo/saas-billing`
- **Hosted Checkout (with White-Label Branding & Email Receipt Delivery)**: `http://localhost:3001/c/zh_cs_live_...`
- **API Gateway Health**: `http://localhost:4000/health`

## Mainnet Contract Deployment & Unified Etherscan v2 Verification

```bash
# Dry-run bytecode & print exact copy-paste .env variables for Base / Arbitrum / Polygon / BSC
pnpm --filter @zerohold/contracts-evm deploy:mainnet base --dry-run --print-env

# Broadcast immutable ZeroholdRouter + ZeroholdSubscriptionRouter & auto-verify on Basescan/Arbiscan/Polygonscan/BscScan
ETHERSCAN_API_KEY=... DEPLOYER_PRIVATE_KEY=0x... QUOTE_SIGNER_ADDRESS=0x... \
  pnpm --filter @zerohold/contracts-evm deploy:mainnet base
```

## Production Release & Encrypted Backup Pipeline (4 GB VPS Invariant)

> **CRITICAL DEPLOYMENT INVARIANT**: Never execute `docker build`, `docker compose build`, `npm ci`, `pnpm build`, or `next build` on the 4 GB RAM production VPS.

1. **Build `linux/amd64` image & SHA-256 archive locally on the developer workstation**:
   ```powershell
   .\docker\build-local-amd64.ps1 -Compress
   ```
   Outputs `dist-images/zerohold-monorepo-prod-amd64.tar.gz` and `dist-images/zerohold-monorepo-prod-amd64.tar.gz.sha256`.

2. **Upload prebuilt image archive + checksum to the VPS**:
   ```bash
   scp dist-images/zerohold-monorepo-prod-amd64.tar.gz* user@vps:/home/deploy/zerohold/dist-images/
   ```

3. **Verify SHA-256, `docker load`, and start services with `--no-build` & `pull_policy: never`**:
   ```bash
   ssh user@vps "cd /home/deploy/zerohold && sh ./docker/deploy-vps-load.sh"
   ```

4. **Automated AES-256-CBC Encrypted PostgreSQL Backup & Atomic Disaster Recovery**:
   ```bash
   # Create encrypted + SHA-256 attested backup (and auto-upload to Cloudflare R2 / S3 if R2_BUCKET_URI is set)
   sh ./docker/backup-postgres-encrypted.sh

   # Verify SHA-256, validate pg_restore TOC, and atomically restore into zerohold-postgres
   sh ./docker/restore-postgres-encrypted.sh /var/backups/zerohold/zerohold-zerohold-YYYYMMDDTHHMMSSZ.dump.enc
   ```
