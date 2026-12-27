# Zerohold: Global Non-Custodial Clearing & Agentic Payment Network — Engineering Specification v5

> **Positioning**: Sovereign 0% Custody Clearing, v5 5-Layer Radar AML & Anti-Black-Fund Architecture (Zero-Restart `compliance_denylist`, Self-Dealing Wash-Trade Guard, 1h Anti-Structuring Smurfing & 24h Velocity Engine, Opt-In Alert Webhooks & SAR Audit Export), Official Circle `EURC` `1:1` Native Euro Zero-FX Settlement (Base & Solana), `ERC-7683` Non-Custodial Cross-Chain Intent Solvers (`/v1/intents`), 10-Currency FX Presentment, ERC-1271 Smart Account Mandates, Sub-2ms `x402` Agent Session Passes, Tamper-Evident Cryptographic Tax Receipts (`zh_rcpt_`), and Configurable `SAAS_DIRECT` (0% On-Chain Fee) Routing Infrastructure for Global Enterprises, SaaS Platforms, and AI/MCP Providers.
> **Design System**: Precision Minimalist Fintech Design System (`#0A0F1C` Obsidian Slate primary, `#10B981` Emerald & `#06B6D4` Electric Cyan accents, crisp monospace tabular numeric typography).

---

## Table of Contents

1. [Architectural Boundaries & Six Protocol Invariants](#1-architectural-boundaries--six-protocol-invariants)
2. [System Topology, Multi-Rail Settlement & Dual Fee Modes](#2-system-topology-multi-rail-settlement--dual-fee-modes)
3. [Monorepo Workspace Layout & Native Resource Prefixes](#3-monorepo-workspace-layout--native-resource-prefixes)
4. [Immutable Zero-Admin EVM Smart Contracts](#4-immutable-zero-admin-evm-smart-contracts)
   - [4.1 `ZeroholdRouter.sol` — Single-Order Settlement & Permit Front-Run Immunity](#41-zeroholdroutersol--single-order-settlement--permit-front-run-immunity)
   - [4.2 `ZeroholdSubscriptionRouter.sol` — Permissionless Open-Keeper Mandates](#42-zeroholdsubscriptionroutersol--permissionless-open-keeper-mandates)
5. [Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing](#5-solana-zero-contract-atomic-transfers-1-leg-direct--2-leg-split--o1-indexing)
6. [PostgreSQL Schema, Partial Unique Fingerprint Index, `intent_settlements` & Quarantine States](#6-postgresql-schema-partial-unique-fingerprint-index-intent_settlements--quarantine-states)
7. [Core Ledger, Native `EURC` Parity, `ERC-7683` Intents, Reorg State Machine & Compliance Subsystems](#7-core-ledger-native-eurc-parity-erc-7683-intents-reorg-state-machine--compliance-subsystems)
   - [7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock](#71-zero-float-bigint-scaling--savepoint-4-decimal-micro-fingerprint-lock)
   - [7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)](#72-multi-layer-geo-ip-boundary-http-451)
   - [7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine](#73-pluggable-compliancescreener-ofac-sdn--on-chain-oracle--async-kyt--quarantine)
   - [7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback](#74-dual-rpc-failover-block-scanner--dynamic-reorg-rollback)
   - [7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails](#75-machine-to-machine-v1x402-ai-agent-micropayment-guardrails)
   - [7.6 Official Circle `EURC` & `1:1` Native Euro Zero-FX Parity (Base & Solana)](#76-official-circle-eurc--11-native-euro-zero-fx-parity-base--solana)
   - [7.7 `ERC-7683` Non-Custodial Cross-Chain Intent Solver Engine (`/v1/intents`)](#77-erc-7683-non-custodial-cross-chain-intent-solver-engine-v1intents)
   - [7.8 v5 Radar AML & 5-Layer Anti-Black-Fund Engine (`/v1/compliance/*`)](#78-v5-radar-aml--5-layer-anti-black-fund-engine-v1compliance)
8. [Security & Operational Controls](#8-security--operational-controls)
9. [Zero-Build Production Container Release Pipeline (4 GB VPS Invariant)](#9-zero-build-production-container-release-pipeline-4-gb-vps-invariant)

---

## 1. Architectural Boundaries & Six Protocol Invariants

Zerohold operates strictly as **non-custodial payment routing and blockchain indexing software**—never taking possession, custody, or independent unilateral control over payer or merchant funds:

1. **Zero Private Key Custody**: Zerohold never generates, stores, escrows, or transmits merchant or payer private keys or seed phrases. Merchants bind public receiving addresses (EOA or Safe multisig) protected by RFC 6238 TOTP 2FA.
2. **Zero-Balance & Zero-Admin Contract Invariant**: Both `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` are immutable, contain zero upgradeability proxies, zero `Ownable` / `AccessControl` administrative roles, zero pause switches blocking user revocation, and maintain `token.balanceOf(address(this)) == 0` and `address(this).balance == 0` at the end of every transaction.
3. **Permissionless Open-Keeper Execution**: Recurring subscription mandates are authorized solely by the subscriber's EIP-712 signature and can be executed by **any external EOA or decentralized automation network** (merchant self-execution, Gelato, Chainlink Automation, or optional convenience workers) strictly when deterministic on-chain time-lock and spend-cap invariants hold. Subscribers can unilaterally revoke single or all mandates on-chain at any time.
4. **Decoupled SaaS Monetization (`SAAS_DIRECT` Default)**: By default (`FEE_ROUTING_MODE=SAAS_DIRECT`), `feeBps = 0` on-chain—100% of payer value transfers directly `Payer -> Merchant` with zero protocol treasury address in the on-chain settlement path. Optional `PROTOCOL_SPLIT` mode is hard-capped in immutable contract bytecode at `MAX_FEE_BPS = 100` (`1.00%`).
5. **No Sub-Address Gas Trap, No Custodial Bridge Pool & No Fiat Off-Ramp**: Payments (including `ERC-7683` cross-chain solver fills) settle directly into the merchant's bound destination wallet or `ZeroholdRouter.payOrder` without intermediate Zerohold sweep contracts, custodial bridge escrows, or fiat conversion pools.
6. **5-Layer Geo-Fencing, Sanctions/KYT, Zero-Restart Blacklist & Anti-Structuring AML Radar**: Edge/gateway `HTTP 451` geo-fencing blocks restricted jurisdictions, while `ComplianceScreener` and `evaluateAmlBehavioralRadar` enforce zero-restart dynamic address blacklists (`compliance_denylist`), self-dealing wash-trade blocks, 1h anti-structuring smurfing limits, and 24h velocity caps—placing velocity hits into reviewable `COMPLIANCE_HOLD`, permanently locking sanctioned/blacklisted transfers in `COMPLIANCE_QUARANTINED`, and always suppressing `checkout.session.completed` webhooks until compliance clearance.

---

## 2. System Topology, Multi-Rail Settlement & Dual Fee Modes

```mermaid
flowchart TD
    M["Merchant Backend (AI SaaS / Enterprise / MCP Server)"] -->|"POST /v1/checkout/sessions (Bearer zh_mk_live_...)"| API["Zerohold API Gateway & Geo-IP 451 Guard"]
    API -->|"Hosted Checkout URL (/c/zh_cs_live_...)"| UI["Zerohold Hosted Checkout UI (1:1 EURC & ERC-7683)"]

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
    IDX -->|"1h Smurfing / 24h Velocity / Single-Tx Cap"| HOLD[("COMPLIANCE_HOLD (Officer Review Queue)")]
    IDX -->|"Sanctioned / Blacklisted / Self-Dealing Payer"| QUAR[("COMPLIANCE_QUARANTINED (Permanent Lock)")]
    DB -->|"HMAC-SHA256 Signed Event"| WH["Zerohold Webhook Delivery Engine"]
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
| **Merchant Secret Key** | `zh_mk_live_<hex>` | `zh_mk_test_<hex>` | Shown once; stored exclusively as SHA-256 digest |
| **Publishable Key** | `zh_pk_live_<hex>` | `zh_pk_test_<hex>` | Public workspace identifier |
| **Webhook Signing Secret** | `zh_whsec_<hex>` | `zh_whsec_<hex>` | AES-256-GCM encrypted at rest; masked in Console |

Legacy field-mapping helpers (such as converting `line_items` arrays into `amount_usd`) are isolated in `@zerohold/sdk/compat` with an explicit interoperability notice.

---

## 4. Immutable Zero-Admin EVM Smart Contracts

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
  2. `!revokedMandates[mandate.subscriber][mandateHash]` and `mandate.nonce == subscriberMinNonce[mandate.subscriber]`.
  3. `block.timestamp >= mandate.startTimestamp`, `block.timestamp >= nextChargeTimestamp[mandateHash]`, and `block.timestamp <= mandate.expiryTimestamp`.
  4. `amount > 0 && amount <= mandate.maxAmountPerPeriod` and `mandate.feeBps <= MAX_FEE_BPS` (`100` bps).
  5. Valid EOA ECDSA or `ERC-1271` Smart Account signature over `_hashTypedDataV4(mandateHash)` for `mandate.subscriber`.
- **Unilateral Subscriber Revocation**:
  - `revokeMandate(bytes32 mandateHash)` immediately invalidates a specific mandate for `msg.sender`.
  - `cancelAllMandates()` increments `subscriberMinNonce[msg.sender]`, invalidating all active mandates signed with prior nonces in a single transaction.

---

## 5. Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing

1. Each Solana checkout quote (supporting official SPL Mints for `USDC`, `USDT`, and Circle `EURC` `SOLANA_MAINNET_EURC_MINT = HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr`) generates an ephemeral 32-byte `referencePubkey` (`Keypair.generate().publicKey`, secret key discarded) mounted as a read-only non-signer `AccountMeta` on the merchant SPL `TransferChecked` instruction.
2. **Dynamic Instruction Topology**:
   - **`SAAS_DIRECT` (`feeRawAmount === 0n`)**: Builds a **1-Leg Direct Atomic Transfer** (`Buyer ATA -> Merchant ATA` for 100% of `totalRawAmount` + `referencePubkey`). Zero protocol fee instruction or platform fee wallet appears anywhere in the transaction message.
   - **`PROTOCOL_SPLIT` (`feeRawAmount > 0n`, capped at `100` bps)**: Appends a second `TransferChecked` leg (`Buyer ATA -> Platform Fee ATA`).
3. **`O(1)` Finalized Verification**: `findFinalizedSolanaReferencePayment` queries `getSignaturesForAddress(referencePubkey, { limit: 25 }, "finalized")`, filters `< 5%` micro-dust reference-poisoning spam, and verifies post-minus-pre SPL token balance deltas for the official Mint across required legs.

---

## 6. PostgreSQL Schema, Partial Unique Fingerprint Index, `intent_settlements` & Quarantine States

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
  - Upserts official Circle `EURC` into `supported_tokens` for `base` (`0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42`, `decimals = 6`, `supports_eip2612 = TRUE`, `required_confirmations = 3`) and `solana` (`HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr`, `decimals = 6`, `supports_eip2612 = FALSE`, `required_confirmations = 1`).
  - Creates `intent_settlements` (`id TEXT PRIMARY KEY` `zh_intent_...`, `session_id`, `merchant_id`, `origin_chain`, `origin_token`, `origin_input_raw NUMERIC(78, 0)`, `destination_chain`, `destination_token`, `expected_output_raw NUMERIC(78, 0)`, `spoke_pool_address`, `erc7683_order_hash UNIQUE`, `target_router_calldata`, `solver_provider`, `status CHECK (status IN ('QUOTED', 'FILLED', 'EXPIRED', 'QUARANTINED'))`, `origin_tx_hash`, `fill_tx_hash`, `fill_deadline`, `filled_at`, `created_at`) indexed on `(merchant_id, created_at DESC)` and `(session_id)`.
- **v5 Radar AML Policy, `compliance_denylist` & `aml_risk_events` Migration (`010_aml_radar_shield_v5.sql`)**:
  - Extends `merchants` with configurable AML policy columns: `aml_max_single_tx_micro_usd BIGINT DEFAULT 50000000000` (`$50,000`), `aml_max_payer_24h_micro_usd BIGINT DEFAULT 100000000000` (`$100,000`), `aml_max_structuring_tx_1h INTEGER DEFAULT 8`, `aml_block_self_dealing BOOLEAN DEFAULT TRUE`, and `aml_alert_webhooks_enabled BOOLEAN DEFAULT FALSE`.
  - Creates `compliance_denylist` (`id`, `merchant_id` nullable for `GLOBAL` vs `MERCHANT` scope, `chain DEFAULT 'ANY'`, `address_norm`, `address_display`, `reason`, `category DEFAULT 'MANUAL_AML_BLOCK'`, `source`, `active`, `expires_at`, `created_at`) with partial unique index `idx_unique_denylist_scope_addr ON compliance_denylist (COALESCE(merchant_id, 'GLOBAL'), chain, address_norm) WHERE active = TRUE`.
  - Creates `aml_risk_events` (`id` `zh_aml_...`, `merchant_id`, `session_id`, `chain`, `payer_address`, `rule_triggered`, `severity CHECK (severity IN ('MEDIUM', 'HIGH', 'CRITICAL'))`, `action_taken CHECK (action_taken IN ('BLOCKED', 'COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED'))`, `amount_usd_micro`, `detail`, `resolved`, `resolution_note`, `resolved_at`, `created_at`) indexed on `(merchant_id, created_at DESC)`.

---

## 7. Core Ledger, Native `EURC` Parity, `ERC-7683` Intents, Reorg State Machine & Compliance Subsystems

### 7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock
- `parseUsdToMicroUsd` and `microUsdToTokenRaw` operate strictly on string-parsed `bigint` integer math across `6`-decimal and `18`-decimal tokens.
- `lockDirectTransferFingerprint` allocates a unique `+$0.0001` to `+$0.4999` (or `+0.0001 EURC` under `1:1` EUR parity) micro-tail using `FOR UPDATE` session lock + `SAVEPOINT sp_fingerprint` retry on SQLSTATE `23505`.

### 7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)
- Inspects `CF-IPCountry`, `X-Vercel-IP-Country`, `CF-Region-Code`, and `X-Vercel-IP-Country-Region` against `GEO_BLOCKED_COUNTRIES` and `GEO_BLOCKED_REGIONS`.
- **Default Restricted Jurisdictions**:
  - Countries: `KP,IR,CU,SY,RU,BY,CN`
  - Regions: `US-NY` (New York State) and `UA-43,UA-14,UA-09,CRIMEA,DNR,LNR`
- Enforced across `api-gateway` (`451` JSON response), `/v1/intents`, `/v1/x402`, `web-dashboard`, and `checkout-hosted` (`451` static compliance boundary notice).

### 7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine
- Unified `ComplianceScreener` interface combining:
  1. Local deterministic OFAC SDN address hash-set (`0ms`, zero external daemon required in local dev).
  2. Chainalysis On-Chain Sanctions Oracles (`0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B` on Base; `0x40C57923924B5c5c5455c48D93317139ADDaC8fb` on Arbitrum/Ethereum/Polygon/BSC).
  3. Optional async KYT HTTP/webhook adapter (`KYT_PROVIDER_URL`) scoring ransomware, darknet market, and mixer cluster exposure.
- **Mandatory Checkpoints**:
  1. Merchant onboarding & payout wallet binding (`POST /v1/merchants`, `POST /v1/merchants/wallets`).
  2. Checkout session creation, quote locking, and cross-chain intent solver fill confirmation (`POST /v1/checkout/sessions`, `POST /v1/checkout/sessions/:id/quote-router`, `POST /v1/intents/:intentId/confirm-fill`).
  3. On-chain settlement indexing in `worker-indexer` (actual `from` payer address). If flagged, the session transitions to `COMPLIANCE_QUARANTINED`, **`checkout.session.completed` webhook dispatch is suppressed**, and an immutable `compliance_screenings` audit entry is recorded.

### 7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback
- Verifies `nextBlock.parentHash === cursor.lastBlockHash` on every tick across Base, Arbitrum, Polygon, and BNB Chain.
- On reorg detection, rolls back `max(20n, requiredConfirmations * 2n)` blocks, marks orphaned `onchain_payments` rows `orphaned = TRUE`, and reverts unfinalized sessions back to `'OPEN'`.

### 7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails
- Enforces the shared `HTTP 451` Geo-IP middleware on all `/v1/x402` and `withZerohold402`-protected endpoints.
- Emits `Link: <https://zeroholdpay.com/legal/terms>; rel="terms-of-service"` in `402 Payment Required` responses and requires `X-Zerohold-Terms-Accept: v1` (injected automatically by `@zerohold/sdk` client helpers when configured).
- Screens the AI Agent's `payerAddress` via `ComplianceScreener` **before** validating payment proofs or unlocking protected resources, returning `403 Forbidden` on compliance failure.

### 7.6 Official Circle `EURC` & `1:1` Native Euro Zero-FX Parity (Base & Solana)
- `computeTokenSettlementAmounts` in `@zerohold/core-ledger` eliminates dual FX conversion spread (`EUR -> USD -> EURC`) for European merchants and buyers:
  - **Native `1:1` Euro Parity (`presentmentCurrency === "EUR"` & `tokenSymbol === "EURC"`)**: Converts minor euro cents directly to micro-EURC (`eurMicro = BigInt(presentmentAmountMinor) * 10_000n`), yielding exact `100.00 EUR -> 100.000000 EURC` (`100000000` raw units, `native_fx_parity: true`, `0.00%` FX spread) on both **Base** (`ROUTER_CONTRACT` EIP-2612 Permit & `DIRECT_TRANSFER` `.0001` micro-fingerprint) and **Solana** (`SOLANA_ATOMIC` 1-leg SPL transfer & `DIRECT_TRANSFER`).
  - **Cross-Currency `EURC` Settlement (`presentmentCurrency !== "EUR"` & `tokenSymbol === "EURC"`)**: Deterministically converts `amountUsdMicro` into `EURC` using `SUPPORTED_PRESENTMENT_CURRENCIES.EUR.defaultFxMicroUsdPerMajor` with half-up `BigInt` rounding (`native_fx_parity: false`).
  - Hosted Checkout (`/c/zh_cs_...`) automatically defaults to `EURC` when `session.presentment_currency === "EUR"` on Base or Solana and displays an explicit `1:1 Native EURC Parity (0.00% FX Spread)` proof pill.

### 7.7 `ERC-7683` Non-Custodial Cross-Chain Intent Solver Engine (`/v1/intents`)
- Enables buyers holding assets on external chains (`optimism-usdc`, `arbitrum-usdc`, `ethereum-eth`, `solana-usdt`, `solana-usdc`) to settle into a merchant's single destination EVM treasury without Zerohold ever holding or bridging customer funds:
  1. **Deterministic Order & Target Calldata Construction (`buildCrossChainIntentQuote`)**:
     - Computes `sessionBytes32 = computeSessionBytes32(sessionId)` and ABI-encodes `ZeroholdRouter.payOrder((bytes32,address,address,uint256,uint256,uint256), bytes)` (`target_router_calldata`) incorporating the gateway's EIP-712 `quoteSignature`.
     - Binds official origin SpokePool / Depository contracts (Across SpokePool v3 on Base `0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64`, Arbitrum `0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A`, Optimism `0x6f26Bf09B1C792e3228e5467807a900A503c0281`, Polygon `0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096`, Ethereum `0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5`, or Relay Depository for Solana origin assets), deterministic solver fee quotes (`4 bps` stablecoin-to-stablecoin, `6 bps` native ETH-to-stablecoin), `erc7683_order_hash` (`keccak256`), and `intent_id` (`zh_intent_<16 hex>`).
  2. **API & SDK Surface**:
     - `POST /v1/checkout/sessions/:id/quote-router` (with `source_chain !== chain`) persists the `QUOTED` order in `intent_settlements` and returns `cross_chain_relay`.
     - `GET /v1/intents` lists merchant cross-chain intent orders (`zerohold.intents.list()`).
     - `GET /v1/checkout/sessions/:id/intent` exposes public intent state to Hosted Checkout.
     - `POST /v1/intents/:intentId/confirm-fill` (`zerohold.intents.confirmFill()`) screens `solver_address` via `ComplianceScreener` and dynamic `compliance_denylist`, verifies on-chain destination transfer via `verifyOnchainTransfer` (`fill_tx_hash` transferring `>= merchantNetRaw` of `destination_token` to the merchant wallet), marks the intent `FILLED`, records `onchain_payments`, promotes the session to `PAID`, and dispatches `checkout.session.completed`.

### 7.8 v5 Radar AML & 5-Layer Anti-Black-Fund Engine (`/v1/compliance/*`)
- Augments non-custodial direct routing with an enterprise **5-Layer Anti-Black-Fund Defense** (`packages/core-ledger/src/aml-radar.ts`):
  1. **Layer 1 & 2 (`HTTP 451` Geo-IP + OFAC SDN / Chainalysis Oracles / KYT)**: Blocks restricted jurisdictions at the edge and screens counterparties against deterministic OFAC SDN lists, on-chain Chainalysis Sanctions Oracles, and KYT risk clusters (`SANCTIONS_QUARANTINE`).
  2. **Layer 3 — Zero-Restart Dynamic Address Blacklist (`DYNAMIC_DENYLIST`)**:
     - Normalizes EVM 20-byte hex addresses (rejecting 64-hex private keys) and preserves exact Solana Base58 public keys via `normalizeWatchAddress`.
     - Managed live via `GET /v1/compliance/denylist`, `POST /v1/compliance/denylist` (`RANSOMWARE`, `MIXER`, `STOLEN_FUNDS`, `FRAUD`, `MANUAL_AML_BLOCK`), and `DELETE /v1/compliance/denylist/:id` (plus 1-click `"⛔ Blacklist"` from the Merchant Payments table).
     - Enforced immediately with zero process restarts across `POST /v1/checkout/sessions`, `POST /v1/checkout/sessions/:id/quote-router`, `POST /v1/x402/verify`, `POST /v1/x402/sessions`, `POST /v1/intents/:intentId/confirm-fill`, and `worker-indexer` EVM/Solana settlement promotion.
  3. **Layer 4 — Self-Dealing Wash-Trade Loop Guard (`SELF_DEALING_WASH_TRADE`)**:
     - When `aml_block_self_dealing` is enabled (`TRUE` by default), `evaluateAmlBehavioralRadar` compares the normalized payer address against every bound `merchant_wallets` receiving address of that merchant, blocking circular self-payment wash-trading with `403 self_dealing_wash_trade` (or `COMPLIANCE_QUARANTINED` on unsolicited passive transfers).
  4. **Layer 5 — 1h Anti-Structuring Smurfing & 24h Behavioral Velocity Engine (`SINGLE_TX_THRESHOLD`, `ANTI_STRUCTURING_SMURFING`, `VELOCITY_24H_CAP`)**:
     - Computes rolling non-orphaned per-payer activity across `onchain_payments JOIN checkout_sessions` (`payerTxCount1h` distinct sessions in the last 60 minutes; `payerVolume24hMicroUsd` distinct settled volume in the last 24 hours) against merchant policy (`GET/POST /v1/compliance/policy`).
     - Pre-broadcast `/quote-router` requests exceeding velocity or structuring thresholds are rejected upfront (`403 aml_velocity_hold_triggered`), while passive Rail B transfers transition into `COMPLIANCE_HOLD` (distinct from permanent `COMPLIANCE_QUARANTINED`).
  5. **Quarantine Review Queue, Opt-In Alert Webhooks & SAR JSON Audit Export**:
     - **`checkout.session.completed` Suppression & Opt-In Alerts**: `checkout.session.completed` is **always** suppressed on both `COMPLIANCE_HOLD` and `COMPLIANCE_QUARANTINED`. When `aml_alert_webhooks_enabled` (`alert_webhooks_enabled`) is `TRUE`, the engine enqueues signed `checkout.session.compliance_hold` or `checkout.session.compliance_quarantined` alert webhooks while preserving backward-compatible `0` webhook emission when `FALSE`.
     - **Compliance Officer Review (`POST /v1/compliance/sessions/:id/review`)**: `COMPLIANCE_HOLD` sessions can be cleared via `APPROVE_RELEASE` (transitioning to `PAID`, resolving `aml_risk_events`, and dispatching `checkout.session.completed`) or escalated via `PERMANENT_QUARANTINE_AND_DENYLIST` (transitioning to `COMPLIANCE_QUARANTINED` and auto-blacklisting the payer). Attempting `APPROVE_RELEASE` on a sanctioned or blacklisted `COMPLIANCE_QUARANTINED` session is strictly refused with `403 cannot_release_sanctioned_quarantine`.
     - **Regulator-Ready SAR Export (`GET /v1/compliance/sar-export.json`)**: Generates a structured Suspicious Activity & AML Audit Report (`schema: "zerohold.aml.sar.v5"`) bundling workspace identity, velocity policy, held/quarantined sessions, `aml_risk_events`, and active `compliance_denylist` rules.

---

## 8. Security & Operational Controls

1. **Instant Cryptographic Self-Serve Onboarding with ToS Attestation**: Merchant registration requires explicit attestation to Terms of Service & Prohibited Use Policy (prohibiting unlicensed gambling, darknet markets, ransomware, mixers, sanctions evasion, and fraud), persisting `tos_accepted_at`, `tos_version`, and SHA-256 `tos_ip_hash`.
2. **HttpOnly Session Auth & Single-Use TOTP 2FA**: Console authentication uses `HttpOnly; SameSite=Lax` server session cookies (`zerohold_session`); payout wallet updates enforce RFC 6238 single-step anti-replay and 5-attempt lockout.
3. **SSRF & Redirect Hygiene**: Outbound webhooks block RFC1918, loopback, link-local/IMDS (`169.254.0.0/16`), IPv4-mapped IPv6, and 30x redirects (`redirect: "error"`). Checkout `success_url` / `cancel_url` enforce strict `http(s):` validation.
4. **Production Secret & Container Hardening**: Production startup refuses default development signing or encryption keys, disables demo sandbox routes (and rejects `sandbox_simulate` on `/v1/intents/:intentId/confirm-fill` outside demo mode), runs containers as unprivileged `USER node`, and isolates PostgreSQL/Redis to private container networks.
5. **Enterprise Financial OS Capabilities (ERC-1271, Multi-Currency FX, Idempotency & Sub-2ms `x402` Passes)**:
   - **Universal Smart Account Verification (`SignatureChecker`)**: `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` validate both standard EOA ECDSA signatures and `ERC-1271` / `ERC-7913` Smart Account signatures (Safe Multisigs, Passkey Smart Wallets) and support `executeBatchSubscriptionCharges`.
   - **10-Currency Zero-Float Presentment & Cryptographic Receipts (`zh_rcpt_`)**: Sessions and permanent reusable Payment Links (`zh_pl_`) support `USD`, `EUR`, `GBP`, `SGD`, `JPY`, `HKD`, `CAD`, `AUD`, `CHF`, and `AED`, emitting canonical SHA-256 + `zh_att_v1_` HMAC-attested receipts via `GET /v1/checkout/sessions/:id/receipt`.
   - **Stripe-Grade `Idempotency-Key` & `FOR UPDATE SKIP LOCKED` Webhooks**: `idempotency_records` guarantees exact replay safety across network retries (`409 Conflict` on mutated payloads), while `WebhookDeliveryEngine` claims events atomically with 2-minute stale lease recovery.
   - **Sub-2ms Non-Custodial `x402` Session Passes (`zh_x402_pass_`)**: AI Agents fund a session pass in one direct on-chain USDC transfer (`POST /v1/x402/sessions`) and execute thousands of zero-gas metered tool calls via `X-Zerohold-402-Session`.

---

## 9. Zero-Build Production Container Release Pipeline (4 GB VPS Invariant)

Because the production VPS operates under a strict **~4 GB shared RAM envelope** alongside co-tenant workloads, heavy build steps (`docker build`, `docker compose build`, `pnpm install`, `turbo run build`, `solc`, and `next build`) **must never execute on the remote server**:

1. **Compile-Proof Production Compose (`docker/docker-compose.prod.yml`)**:
   - All `build:` blocks and `x-frontend-build-args` are completely absent from `docker/docker-compose.prod.yml`.
   - Every monorepo service (`api-gateway`, `worker-indexer`, `web-dashboard`, `checkout-hosted`) specifies `image: zerohold-monorepo:prod`, `pull_policy: never`, explicit `mem_limit` ceilings (`256m`–`384m`), and bounded V8 heap flags (`--max-old-space-size`).
2. **Optimized Build Context & `linux/amd64` Multi-Stage Image (`.dockerignore` & `docker/Dockerfile`)**:
   - `.dockerignore` excludes `.git`, `.pglite-data`, `.turbo`, `dist-images`, `**/*.test.ts`, `**/artifacts`, `apps/*/.next`, and local `.env*` secrets.
   - `docker/Dockerfile` builds deterministically for `linux/amd64` on `node:22-alpine`, strips `apps/*/.next/cache`, `.turbo`, and package store caches in the builder layer, and executes under unprivileged `USER node`.
3. **Two-Script Local Build & Verified Remote Load Workflow**:
   - **Developer Machine (`docker/build-local-amd64.ps1`)**: Executes `docker buildx build --platform linux/amd64 -f docker/Dockerfile -t zerohold-monorepo:prod ... --load .`, asserts `linux/amd64` image metadata, saves `dist-images/zerohold-monorepo-prod-amd64.tar` (or `.tar.gz` with `-Compress`), and writes a BOM-free LF `.sha256` digest via `Get-FileHash -Algorithm SHA256`.
   - **Production VPS (`docker/deploy-vps-load.sh`)**: POSIX `/bin/sh` loader that verifies the `.sha256` checksum, loads the prebuilt image via `docker load -i`, confirms `linux/amd64` architecture, and applies the topology via `docker compose -f docker/docker-compose.prod.yml up -d --no-build --remove-orphans` with zero compilation overhead.
