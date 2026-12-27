# Zerohold: Global Non-Custodial Clearing & Agentic Payment Network — Engineering Specification v6

> **Positioning**: Sovereign 0% Custody Clearing, v6 Commercial Production Suite (Live Multi-Currency FX Rate Oracle, Self-Dogfooded SaaS Plan Billing & White-Label Checkout Studio, Email OTP + TOTP 2FA Self-Serve API Key Recovery, Transactional Mailer, Real-Time Ops Sentinel Alerts, Public npm `@zerohold/sdk` v3.0.0, Unified Etherscan v2 Mainnet Contract Verifier & AES-256-CBC Encrypted R2/S3 Backups), v5 5-Layer Radar AML & Anti-Black-Fund Architecture, Official Circle `EURC` `1:1` Native Euro Zero-FX Settlement (Base & Solana), `ERC-7683` Non-Custodial Cross-Chain Intent Solvers (`/v1/intents`), ERC-1271 Smart Account Mandates, Sub-2ms `x402` Agent Session Passes, Tamper-Evident Cryptographic Tax Receipts (`zh_rcpt_`), and Configurable `SAAS_DIRECT` (0% On-Chain Fee) Routing Infrastructure for Global Enterprises, SaaS Platforms, and AI/MCP Providers.
> **Design System**: Precision Minimalist Fintech Design System (`#0A0F1C` Obsidian Slate primary, `#10B981` Emerald & `#06B6D4` Electric Cyan accents, crisp monospace tabular numeric typography).

---

## Table of Contents

1. [Architectural Boundaries & Six Protocol Invariants](#1-architectural-boundaries--six-protocol-invariants)
2. [System Topology, Multi-Rail Settlement & Dual Fee Modes](#2-system-topology-multi-rail-settlement--dual-fee-modes)
3. [Monorepo Workspace Layout & Native Resource Prefixes](#3-monorepo-workspace-layout--native-resource-prefixes)
4. [Immutable Zero-Admin EVM Smart Contracts & Unified Etherscan v2 Verification](#4-immutable-zero-admin-evm-smart-contracts--unified-etherscan-v2-verification)
   - [4.1 `ZeroholdRouter.sol` — Single-Order Settlement & Permit Front-Run Immunity](#41-zeroholdroutersol--single-order-settlement--permit-front-run-immunity)
   - [4.2 `ZeroholdSubscriptionRouter.sol` — Permissionless Open-Keeper Mandates](#42-zeroholdsubscriptionroutersol--permissionless-open-keeper-mandates)
   - [4.3 Mainnet Deployment CLI & Unified Etherscan v2 Auto-Verification (`cli-deploy.ts`)](#43-mainnet-deployment-cli--unified-etherscan-v2-auto-verification-cli-deployts)
5. [Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing](#5-solana-zero-contract-atomic-transfers-1-leg-direct--2-leg-split--o1-indexing)
6. [PostgreSQL Schema, Partial Unique Fingerprint Index, `intent_settlements`, Quarantine States & v6 Commercial Tables](#6-postgresql-schema-partial-unique-fingerprint-index-intent_settlements-quarantine-states--v6-commercial-tables)
7. [Core Ledger, Native `EURC` Parity, `ERC-7683` Intents, Reorg State Machine, Radar AML & v6 Commercial Subsystems](#7-core-ledger-native-eurc-parity-erc-7683-intents-reorg-state-machine-radar-aml--v6-commercial-subsystems)
   - [7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock](#71-zero-float-bigint-scaling--savepoint-4-decimal-micro-fingerprint-lock)
   - [7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)](#72-multi-layer-geo-ip-boundary-http-451)
   - [7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine](#73-pluggable-compliancescreener-ofac-sdn--on-chain-oracle--async-kyt--quarantine)
   - [7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback](#74-dual-rpc-failover-block-scanner--dynamic-reorg-rollback)
   - [7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails](#75-machine-to-machine-v1x402-ai-agent-micropayment-guardrails)
   - [7.6 Official Circle `EURC` & `1:1` Native Euro Zero-FX Parity (Base & Solana)](#76-official-circle-eurc--11-native-euro-zero-fx-parity-base--solana)
   - [7.7 `ERC-7683` Non-Custodial Cross-Chain Intent Solver Engine (`/v1/intents`)](#77-erc-7683-non-custodial-cross-chain-intent-solver-engine-v1intents)
   - [7.8 v5 Radar AML & 5-Layer Anti-Black-Fund Engine (`/v1/compliance/*`)](#78-v5-radar-aml--5-layer-anti-black-fund-engine-v1compliance)
   - [7.9 v6 Live Commercial FX Rate Oracle, Self-Dogfooded SaaS Billing, White-Label Studio, Email+2FA Key Recovery & Ops Sentinel](#79-v6-live-commercial-fx-rate-oracle-self-dogfooded-saas-billing-white-label-studio-email2fa-key-recovery--ops-sentinel)
8. [Security, Public npm SDK Packaging & Operational Controls](#8-security-public-npm-sdk-packaging--operational-controls)
9. [Zero-Build Production Container Release & Encrypted PostgreSQL DR Pipeline (4 GB VPS Invariant)](#9-zero-build-production-container-release--encrypted-postgresql-dr-pipeline-4-gb-vps-invariant)

---

## 1. Architectural Boundaries & Six Protocol Invariants

Zerohold operates strictly as **non-custodial payment routing and blockchain indexing software**—never taking possession, custody, or independent unilateral control over payer or merchant funds:

1. **Zero Private Key Custody**: Zerohold never generates, stores, escrows, or transmits merchant or payer private keys or seed phrases. Merchants bind public receiving addresses (EOA or Safe multisig) protected by RFC 6238 TOTP 2FA.
2. **Zero-Balance & Zero-Admin Contract Invariant**: Both `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` are immutable, contain zero upgradeability proxies, zero `Ownable` / `AccessControl` administrative roles, zero pause switches blocking user revocation, and maintain `token.balanceOf(address(this)) == 0` and `address(this).balance == 0` at the end of every transaction.
3. **Permissionless Open-Keeper Execution**: Recurring subscription mandates are authorized solely by the subscriber's EIP-712 signature and can be executed by **any external EOA or decentralized automation network** (merchant self-execution, Gelato, Chainlink Automation, or optional convenience workers) strictly when deterministic on-chain time-lock and spend-cap invariants hold. Subscribers can unilaterally revoke single or all mandates on-chain at any time.
4. **Decoupled SaaS Monetization (`SAAS_DIRECT` Default)**: By default (`FEE_ROUTING_MODE=SAAS_DIRECT`), `feeBps = 0` on-chain—100% of payer value transfers directly `Payer -> Merchant` with zero protocol treasury address in the on-chain settlement path, while Zerohold monetizes off-chain via self-dogfooded `GROWTH` (`$99/mo`) and `ENTERPRISE` (`$499/mo`) SaaS plans (`platform_plan_upgrades`). Optional `PROTOCOL_SPLIT` mode is hard-capped in immutable contract bytecode at `MAX_FEE_BPS = 100` (`1.00%`).
5. **No Sub-Address Gas Trap, No Custodial Bridge Pool & No Fiat Off-Ramp**: Payments (including `ERC-7683` cross-chain solver fills) settle directly into the merchant's bound destination wallet or `ZeroholdRouter.payOrder` without intermediate Zerohold sweep contracts, custodial bridge escrows, or fiat conversion pools.
6. **5-Layer Geo-Fencing, Sanctions/KYT, Zero-Restart Blacklist & Anti-Structuring AML Radar**: Edge/gateway `HTTP 451` geo-fencing blocks restricted jurisdictions, while `ComplianceScreener` and `evaluateAmlBehavioralRadar` enforce zero-restart dynamic address blacklists (`compliance_denylist`), self-dealing wash-trade blocks, 1h anti-structuring smurfing limits, and 24h velocity caps—placing velocity hits into reviewable `COMPLIANCE_HOLD`, permanently locking sanctioned/blacklisted transfers in `COMPLIANCE_QUARANTINED`, dispatching real-time Ops Sentinel alerts, and always suppressing `checkout.session.completed` webhooks until compliance clearance.

---

## 2. System Topology, Multi-Rail Settlement & Dual Fee Modes

```mermaid
flowchart TD
    M["Merchant Backend (AI SaaS / Enterprise / MCP Server)"] -->|"POST /v1/checkout/sessions (Bearer zh_mk_live_...)"| API["Zerohold API Gateway, Live FX Oracle & Geo-IP 451 Guard"]
    API -->|"Hosted Checkout URL (/c/zh_cs_live_...)"| UI["Zerohold Hosted Checkout UI (White-Label, 1:1 EURC & ERC-7683)"]

    subgraph BuyerRails["Non-Custodial Settlement Rails"]
        UI -->|"Rail A: Same-Chain Wallet 1-Click (Permit / Atomic)"| CA["ZeroholdRouter.sol / Solana 1-Leg SPL Tx"]
        UI -->|"Rail A+: ERC-7683 Cross-Chain Intent (Across / Relay)"| CC["SpokePool / Depository -> Solver Fill -> payOrder Calldata"]
        UI -->|"Rail B: Exchange Direct Withdrawal"| CB["4-Decimal Micro-Fingerprint (USDC / USDT / EURC)"]
    end

    CC -->|"Target Calldata Execution"| CA
    CA -->|"SAAS_DIRECT: 100% Direct (0% On-Chain Fee)"| MW["Merchant Self-Custody Cold Wallet / Safe Multisig"]
    CA -.->|"PROTOCOL_SPLIT (Opt-In <= 1.00%)"| PW["Committed Fee Recipient"]
    CB -->|"100% Direct Transfer"| MW

    CA -.->|"SessionPaid / Reference Pubkey / Fill Tx"| IDX["Dual-RPC Indexer + Reorg & Compliance Engine"]
    MW -.->|"ERC20 / SPL Transfer Logs"| IDX

    IDX -->|"Clean Payer & Solver + Finality Reached"| DB[("PostgreSQL Ledger (PAID + zh_rcpt_)")]
    IDX -->|"1h Smurfing / 24h Velocity / Single-Tx Cap"| HOLD[("COMPLIANCE_HOLD + Ops Sentinel Alert")]
    IDX -->|"Sanctioned / Blacklisted / Self-Dealing Payer"| QUAR[("COMPLIANCE_QUARANTINED + Critical Ops Alert")]
    DB -->|"HMAC-SHA256 Signed Event"| WH["Zerohold Webhook Delivery & Email Receipt Engine"]
    WH -->|"checkout.session.completed"| M
```

### Supported Networks & Whitelisted Stablecoin Matrix

| Network | Chain ID | Whitelisted Tokens | Decimals | Typical Buyer Gas | Finality Confirmations (Dynamic Reorg Window) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Base** | `8453` | `USDC`, `EURC` (`0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42`, EIP-2612 Permit, `1:1` EUR Zero-FX) | `6` | `< $0.003` | `3` blocks (`20`-block rollback window) |
| **Solana** | `mainnet-beta` | `USDC`, `USDT`, `EURC` (`HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr`, 1-Leg SPL, `1:1` EUR Zero-FX) | `6` | `< $0.001` | `commitment: "finalized"` (~12s) |
| **Arbitrum One** | `42161` | `USDC` / `USDT0` | `6` | `< $0.005` | `5` blocks (`20`-block rollback window) |
| **Polygon PoS** | `137` | `USDC` / `USDT` | `6` | `< $0.01` | `32` blocks (`64`-block rollback window) |
| **BNB Chain** | `56` | `USDT` / `USDC` | `18` | `~$0.03` | `15` blocks (`30`-block rollback window) |

---

## 3. Monorepo Workspace Layout & Native Resource Prefixes

### Native Resource Identifier Standard

| Resource | Live Prefix | Test / Sandbox Prefix | Storage Policy |
| :--- | :--- | :--- | :--- |
| **Checkout Session** | `zh_cs_live_<hex>` | `zh_cs_test_<hex>` | Plaintext primary key + `keccak256` `session_bytes32` |
| **Reusable Payment Link** | `zh_pl_live_<hex>` | `zh_pl_test_<hex>` | Multi-buyer template spawning isolated checkout sessions |
| **`ERC-7683` Cross-Chain Intent** | `zh_intent_<hex>` | `zh_intent_<hex>` | Deterministic order record + `erc7683_order_hash` (`intent_settlements`) |
| **AML Radar Risk Event** | `zh_aml_<hex>` | `zh_aml_<hex>` | Immutable behavioral, wash-trade & blacklist audit event (`aml_risk_events`) |
| **Cryptographic Tax Receipt** | `zh_rcpt_<hex>` | `zh_rcpt_<hex>` | Canonical SHA-256 + `zh_att_v1_` HMAC attestation on finalized settlement |
| **`x402` Agent Session Pass** | `zh_x402_pass_<hex>` | `zh_x402_pass_<hex>` | Pre-funded non-custodial metered bearer token (`< 2ms` deduction) |
| **Merchant Secret Key** | `zh_mk_live_<hex>` | `zh_mk_test_<hex>` | Shown once (or rolled via Email+2FA recovery); stored strictly as SHA-256 digest |
| **Publishable Key** | `zh_pk_live_<hex>` | `zh_pk_test_<hex>` | Public workspace identifier |
| **Webhook Signing Secret** | `zh_whsec_<hex>` | `zh_whsec_<hex>` | AES-256-GCM encrypted at rest; masked in Console |

Legacy field-mapping helpers (such as converting `line_items` arrays into `amount_usd`) are isolated in `@zerohold/sdk/compat` with an explicit interoperability notice.

---

## 4. Immutable Zero-Admin EVM Smart Contracts & Unified Etherscan v2 Verification

### 4.1 `ZeroholdRouter.sol` — Single-Order Settlement & Permit Front-Run Immunity

- **Protocol Cap**: `MAX_FEE_BPS = 100` (`1.00%` hard ceiling). In `SAAS_DIRECT` mode (`feeAmount == 0`), 100% of `totalAmount` transfers directly from `msg.sender` to `quote.merchant` in a single `safeTransferFrom` call without touching `feeRecipient`.
- **Immutable Optional Sanctions Oracle**: Constructor accepts `address _sanctionsOracle` implementing `isSanctioned(address) external view returns (bool)`. When non-zero, both `msg.sender` (buyer or `ERC-7683` solver filler) and `quote.merchant` are checked on-chain, reverting with `SanctionedAddress()` if flagged.
- **Mempool Front-Running Immunity**: `payOrderWithPermit` wraps `IERC20Permit.permit(...)` in `try {} catch {}` so mempool griefers who pre-broadcast a user's permit signature cannot DoS settlement (applicable to both Circle `USDC` and Circle `EURC` EIP-2612 permits on Base).
- **Fee-on-Transfer Guard**: Asserts `token.balanceOf(quote.merchant) - merchantBefore == merchantAmount`.

### 4.2 `ZeroholdSubscriptionRouter.sol` — Permissionless Open-Keeper Mandates

- **Zero Privileged Roles**: No `onlyRelayer`, no `onlyOwner`, no `EXECUTOR_ROLE`, and no `relayerSigner` state variable.
- **Subscriber-Signed EIP-712 Mandate**:
  ```solidity
  struct SubscriptionMandate {
      address subscriber;
      address merchant;
      address token;
      uint256 maxAmountPerPeriod;
      uint256 periodSeconds;
      uint256 startTimestamp;
      uint256 expiryTimestamp;
      uint256 feeBps;
      address feeRecipient;
      uint256 nonce;
  }
  ```
- **Open-Keeper Settlement (`executeSubscriptionCharge`)**: Any external caller can trigger settlement if and only if:
  1. Neither `subscriber` nor `merchant` (nor `feeRecipient` when `feeBps > 0`) is sanctioned on `sanctionsOracle` (when `sanctionsOracle != address(0)`).
  2. `!revokedMandates[mandate.subscriber][mandateHash]` and `mandate.nonce >= subscriberMinNonce[mandate.subscriber]`.
  3. `block.timestamp >= mandate.startTimestamp`, `block.timestamp >= nextChargeTimestamp[mandateHash]`, and `block.timestamp <= mandate.expiryTimestamp`.
  4. `amount > 0 && amount <= mandate.maxAmountPerPeriod` and `mandate.feeBps <= MAX_FEE_BPS` (`100` bps).
  5. Valid EOA ECDSA or `ERC-1271` Smart Account signature over `_hashTypedDataV4(mandateHash)` for `mandate.subscriber`.
- **Unilateral Subscriber Revocation**:
  - `revokeMandate(bytes32 mandateHash)` immediately invalidates a specific mandate for `msg.sender`.
  - `cancelAllMandates()` increments `subscriberMinNonce[msg.sender]`, invalidating all active mandates signed with prior nonces in a single transaction.

### 4.3 Mainnet Deployment CLI & Unified Etherscan v2 Auto-Verification (`cli-deploy.ts`)

- `packages/contracts-evm/src/cli-deploy.ts` compiles and deploys both `ZeroholdRouter` and `ZeroholdSubscriptionRouter` across **Base** (`8453`), **Arbitrum One** (`42161`), **Polygon PoS** (`137`), and **BNB Chain** (`56`) bound to each network's Chainalysis Sanctions Oracle (`0x3A91…739B` on Base; `0x40C5…C8fb` on Arbitrum/Polygon/BSC).
- Supports `--dry-run`, `--print-env` (emitting exact copy-paste `.env` lines such as `BASE_ROUTER_ADDRESS=...` and `BASE_SUBSCRIPTION_ROUTER_ADDRESS=...`), and `--verify-only`.
- When `ETHERSCAN_API_KEY` is present, `verifyContractOnEtherscanV2` bundles all transitive Solidity + `@openzeppelin/contracts` sources into a deterministic `solidity-standard-json-input` payload (`evmVersion: "cancun"`, optimizer `200` runs) and submits automatic source verification + GUID polling to the unified Etherscan v2 endpoint (`https://api.etherscan.io/v2/api?chainid=${chainId}`) covering Basescan, Arbiscan, Polygonscan, and BscScan with a single API key.

---

## 5. Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing

1. Each Solana checkout quote (supporting official SPL Mints for `USDC`, `USDT`, and Circle `EURC` `SOLANA_MAINNET_EURC_MINT = HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr`) generates an ephemeral 32-byte `referencePubkey` (`Keypair.generate().publicKey`, secret key discarded) mounted as a read-only non-signer `AccountMeta` on the merchant SPL `TransferChecked` instruction.
2. **Dynamic Instruction Topology**:
   - **`SAAS_DIRECT` (`feeRawAmount === 0n`)**: Builds a **1-Leg Direct Atomic Transfer** (`Buyer ATA -> Merchant ATA` for 100% of `totalRawAmount` + `referencePubkey`). Zero protocol fee instruction or platform fee wallet appears anywhere in the transaction message.
   - **`PROTOCOL_SPLIT` (`feeRawAmount > 0n`, capped at `100` bps)**: Appends a second `TransferChecked` leg (`Buyer ATA -> Platform Fee ATA`).
3. **`O(1)` Finalized Verification**: `findFinalizedSolanaReferencePayment` queries `getSignaturesForAddress(referencePubkey, { limit: 25 }, "finalized")`, filters `< 5%` micro-dust reference-poisoning spam, and verifies post-minus-pre SPL token balance deltas for the official Mint across required legs.

---

## 6. PostgreSQL Schema, Partial Unique Fingerprint Index, `intent_settlements`, Quarantine States & v6 Commercial Tables

- **Arbitrary-Precision Integer Storage**: All raw token quantities use `NUMERIC(78, 0)` mapped to TypeScript `bigint`.
- **Session Lifecycle Enum (`session_status`)**:
  - `'OPEN'`, `'DETECTED'`, `'CONFIRMING'`, `'PAID'`, `'UNDERPAID'`, `'EXPIRED'`, `'GRACE'`, `'COMPLIANCE_HOLD'`, `'COMPLIANCE_QUARANTINED'`.
- **Merchant ToS & Prohibited Use Attestation Columns (`merchants`)**:
  - `tos_accepted_at TIMESTAMPTZ`, `tos_version TEXT`, `tos_ip_hash TEXT`, `fee_routing_mode TEXT NOT NULL DEFAULT 'SAAS_DIRECT'`.
- **Concurrency-Safe Direct Transfer Fingerprint Index**:
  ```sql
  CREATE UNIQUE INDEX idx_unique_direct_transfer_fingerprint
  ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
  WHERE rail = 'DIRECT_TRANSFER'
    AND status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE', 'COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED');
  ```
- **v4 `EURC` Whitelist & `intent_settlements` Migration (`009_eurc_and_intents_v4.sql`)**:
  - Upserts official Circle `EURC` into `supported_tokens` for `base` and `solana` and creates `intent_settlements` (`zh_intent_...`, `erc7683_order_hash UNIQUE`, `target_router_calldata`, `status IN ('QUOTED', 'FILLED', 'EXPIRED', 'QUARANTINED')`).
- **v5 Radar AML Policy, `compliance_denylist` & `aml_risk_events` Migration (`010_aml_radar_shield_v5.sql`)**:
  - Extends `merchants` with configurable AML policy columns (`aml_max_single_tx_micro_usd`, `aml_max_payer_24h_micro_usd`, `aml_max_structuring_tx_1h`, `aml_block_self_dealing`, `aml_alert_webhooks_enabled`), creates `compliance_denylist`, and creates `aml_risk_events`.
- **v6 Commercial SaaS Billing, White-Label & Self-Serve Key Recovery Migration (`011_commercial_production_v6.sql`)**:
  - Extends `merchants` with commercial plan & white-label branding columns: `plan_expires_at TIMESTAMPTZ`, `whitelabel_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `brand_accent_color TEXT`, and `brand_logo_url TEXT`.
  - Creates `platform_plan_upgrades` (`id`, `merchant_id`, `target_plan CHECK (target_plan IN ('GROWTH', 'ENTERPRISE'))`, `billing_session_id`, `amount_usd_micro`, `status CHECK (status IN ('PENDING', 'ACTIVATED'))`, `tx_hash`, `created_at`, `activated_at`) indexed on `(merchant_id, created_at DESC)`.
  - Creates `merchant_recovery_challenges` (`id`, `merchant_id`, `code_sha256`, `attempts DEFAULT 0`, `expires_at`, `consumed_at`, `created_at`) indexed on `(merchant_id, created_at DESC)` for SHA-256 hashed 6-digit Email OTP + mandatory TOTP 2FA key recovery.

---

## 7. Core Ledger, Native `EURC` Parity, `ERC-7683` Intents, Reorg State Machine, Radar AML & v6 Commercial Subsystems

### 7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock
- `parseUsdToMicroUsd` and `microUsdToTokenRaw` operate strictly on string-parsed `bigint` integer math across `6`-decimal and `18`-decimal tokens.
- `lockDirectTransferFingerprint` allocates a unique `+$0.0001` to `+$0.4999` (or `+0.0001 EURC` under `1:1` EUR parity) micro-tail using `FOR UPDATE` session lock + `SAVEPOINT sp_fingerprint` retry on SQLSTATE `23505`.

### 7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)
- Inspects `CF-IPCountry`, `X-Vercel-IP-Country`, `CF-Region-Code`, and `X-Vercel-IP-Country-Region` against `GEO_BLOCKED_COUNTRIES` (`KP,IR,CU,SY,RU,BY,CN`) and `GEO_BLOCKED_REGIONS` (`US-NY,UA-43,UA-14,UA-09,RU-CR,CRIMEA,DNR,LNR`) across Gateway, Console, Hosted Checkout, `/v1/intents`, and `/v1/x402`.

### 7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine
- Combines local sub-millisecond OFAC SDN hash-sets, on-chain Chainalysis Sanctions Oracles, and optional async KYT cluster scoring (`KYT_PROVIDER_URL`). Flagged settlements transition to `COMPLIANCE_QUARANTINED` with `checkout.session.completed` webhook suppression.

### 7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback
- Verifies `nextBlock.parentHash === cursor.lastBlockHash` on every tick across Base, Arbitrum, Polygon, and BNB Chain (compatible with commercial Alchemy & Helius primary endpoints + LlamaRPC/PublicNode fallbacks), rolling back `max(20n, requiredConfirmations * 2n)` blocks on chain reorgs.

### 7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails
- Enforces `HTTP 451` Geo-IP, `Link: <https://zeroholdpay.com/legal/terms>; rel="terms-of-service"`, `X-Zerohold-Terms-Accept: v1`, pre-proof `ComplianceScreener` checks, and sub-2ms pre-funded `zh_x402_pass_` Session Passes.

### 7.6 Official Circle `EURC` & `1:1` Native Euro Zero-FX Parity (Base & Solana)
- Sessions priced in `EUR` settling in `EURC` clear at exact **`1:1` parity (`100.00 EUR -> 100.000000 EURC`, `0.00%` FX spread)** across both router/atomic and micro-fingerprint direct rails.

### 7.7 `ERC-7683` Non-Custodial Cross-Chain Intent Solver Engine (`/v1/intents`)
- Constructs deterministic `ERC-7683` cross-chain intent quotes (`zh_intent_`, `erc7683_order_hash`, ABI-encoded `ZeroholdRouter.payOrder` `target_router_calldata`) via Across SpokePool v3 / Relay Depository and verifies destination solver fills on-chain with 0% protocol custody.

### 7.8 v5 Radar AML & 5-Layer Anti-Black-Fund Engine (`/v1/compliance/*`)
- Enforces zero-restart dynamic address blacklists (`compliance_denylist`), self-dealing wash-trade blocks, 1h anti-structuring smurfing limits, 24h velocity caps (`COMPLIANCE_HOLD` officer review queue vs. permanent `COMPLIANCE_QUARANTINED`), opt-in risk alert webhooks, and `zerohold.aml.sar.v5` SAR JSON exports.

### 7.9 v6 Live Commercial FX Rate Oracle, Self-Dogfooded SaaS Billing, White-Label Studio, Email+2FA Key Recovery & Ops Sentinel
1. **Live Commercial Multi-Currency FX Rate Oracle (`packages/core-ledger/src/fx-oracle.ts`)**:
   - When `FX_LIVE_ENABLED=true`, `refreshLiveFxRates()` queries `FX_FEED_URL` (default `https://open.er-api.com/v6/latest/USD`) with a 3.5s timeout, converts rates into exact `BigInt` micro-USD per major unit incorporating `FX_SPREAD_BPS` (`USD` pinned to `1_000_000n`), and exposes live rate metadata on `GET /v1/currencies` and `POST /v1/fx/refresh`. Falls back automatically to `REFERENCE_FALLBACK` on network errors or offline environments.
2. **Self-Dogfooded Platform SaaS Plan Billing & White-Label Checkout (`/v1/billing/*` & `/v1/merchants/branding`)**:
   - `GET /v1/billing/plans` exposes commercial tiers (`STARTER` `$0/mo`, `GROWTH` `$99.00/mo`, `ENTERPRISE` `$499.00/mo`) and platform treasury destination.
   - `POST /v1/billing/upgrade` verifies on-chain USDC transfers to `PLATFORM_EVM_FEE_WALLET` via `verifyOnchainTransfer` (preventing `tx_hash` replay across `platform_plan_upgrades`), activates 30-day `GROWTH` or `ENTERPRISE` access, and unlocks `POST /v1/merchants/branding` (`whitelabel_enabled`, hex `brand_accent_color`, `brand_logo_url`), removing `"Powered by Zerohold"` footer attribution on Hosted Checkout.
3. **Self-Serve Email OTP + Mandatory TOTP 2FA Key Recovery & Transactional Mailer (`transactional-mailer.ts`)**:
   - `POST /v1/merchants/recovery/request` issues an anti-enumeration 6-digit numeric OTP stored strictly as `SHA-256(otp)` in `merchant_recovery_challenges` (10-minute expiry, max 5 attempts).
   - `POST /v1/merchants/recovery/confirm` requires **both** the valid Email OTP **and** a valid single-use RFC 6238 TOTP code whenever `merchant.totp_enabled` is active before rolling a fresh `zh_mk_live_` secret key.
   - `sendTransactionalEmail` delivers recovery OTPs, payout wallet mutation security alerts (`WALLET_SECURITY_ALERT`), plan upgrade confirmations (`PLAN_UPGRADE`), and buyer cryptographic receipts (`POST /v1/checkout/sessions/:id/send-receipt`) via Resend (`RESEND_API_KEY` + `EMAIL_FROM`), `EMAIL_WEBHOOK_URL`, or zero-crash `DRY_RUN_LOG`.
4. **Real-Time Operational Sentinel Alerting (`ops-alerting.ts`)**:
   - `sendOpsAlert` dispatches non-blocking (3.5s timeout, never throws) `WARN` and `CRITICAL` notifications to Telegram (`OPS_TELEGRAM_BOT_TOKEN` + `OPS_TELEGRAM_CHAT_ID`) and/or Slack/PagerDuty/Feishu webhooks (`OPS_ALERT_WEBHOOK_URL`) whenever `worker-indexer` detects `AML_QUARANTINE`, `AML_HOLD`, `WEBHOOK_TERMINAL_FAILURE`, or `INDEXER_RPC_FAILURE`.

---

## 8. Security, Public npm SDK Packaging & Operational Controls

1. **Dual Workspace `.ts` + Public npm Registry Packaging (`@zerohold/sdk` v3.0.0)**:
   - `packages/sdk-node/package.json` retains `"main": "./src/index.ts"`, `"types": "./src/index.ts"`, and `"exports"` pointing to `./src/*.ts` at the top level so monorepo `tsx`, `vitest`, and production containers resolve TypeScript sources directly with zero friction, while `tsconfig.build.json` (`tsc -p tsconfig.build.json`) compiles ESM `dist/*.js` + `dist/*.d.ts` and `"publishConfig"` automatically rewrites published npm manifest entrypoints to `./dist/index.js` & `./dist/compat.js` (`"access": "public"`).
2. **Instant Cryptographic Self-Serve Onboarding with ToS Attestation**: Persists `tos_accepted_at`, `tos_version`, and SHA-256 `tos_ip_hash`.
3. **HttpOnly Session Auth, Single-Use TOTP 2FA & Dual-Factor Key Recovery**: Console authentication uses `HttpOnly; SameSite=Lax` cookies; wallet mutations and 2FA-enabled key recovery enforce RFC 6238 single-step anti-replay.
4. **SSRF & Redirect Hygiene**: Outbound webhooks block RFC1918, loopback, link-local/IMDS (`169.254.0.0/16`), IPv4-mapped IPv6, and 30x redirects (`redirect: "error"`).

---

## 9. Zero-Build Production Container Release & Encrypted PostgreSQL DR Pipeline (4 GB VPS Invariant)

Because the production VPS operates under a strict **~4 GB shared RAM envelope** alongside co-tenant workloads, heavy build steps (`docker build`, `docker compose build`, `pnpm install`, `turbo run build`, `solc`, and `next build`) **must never execute on the remote server**:

1. **Compile-Proof Production Compose (`docker/docker-compose.prod.yml`)**:
   - All `build:` blocks are absent; every monorepo service enforces `image: zerohold-monorepo:prod`, `pull_policy: never`, explicit `mem_limit` ceilings (`256m`–`384m`), and bounded V8 heap flags.
2. **Two-Script Local Build & Verified Remote Load Workflow**:
   - **Developer Machine (`docker/build-local-amd64.ps1`)**: Builds `linux/amd64` locally via Buildx, exports `dist-images/zerohold-monorepo-prod-amd64.tar[.gz]`, and writes a BOM-free LF `.sha256` digest.
   - **Production VPS (`docker/deploy-vps-load.sh`)**: Verifies `.sha256`, loads the image via `docker load`, confirms `linux/amd64`, and restarts containers with `docker compose ... up -d --no-build --remove-orphans`.
3. **Streaming AES-256-CBC Encrypted PostgreSQL Backups & Atomic Disaster Recovery**:
   - **`docker/backup-postgres-encrypted.sh`**: Streams `pg_dump -U zerohold -Fc zerohold` from `zerohold-postgres` directly through `openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_SECRET` (`BACKUP_PASSPHRASE` falling back to `ENCRYPTION_KEY_HEX`), writes `0600` `.dump.enc` + `.sha256` files into `/var/backups/zerohold` (or `$BACKUP_DIR`), prunes local archives older than `${RETENTION_DAYS:-14}` days, and syncs offsite via `aws s3 cp --endpoint-url "${R2_ENDPOINT_URL}"` or `rclone copy` when `R2_BUCKET_URI` is set.
   - **`docker/restore-postgres-encrypted.sh`**: Verifies `.sha256`, decrypts `.dump.enc` into a mode-`0600` temporary file, validates the PostgreSQL custom-format archive TOC via `pg_restore -l` prior to touching live tables, and executes an atomic `pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction` into `zerohold-postgres`.
