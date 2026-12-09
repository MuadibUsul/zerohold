# Zerohold: Non-Custodial Dual-Rail Web3 Payment Routing Infrastructure — Engineering Specification v2

> **Positioning**: Instant Cryptographic Self-Serve Onboarding, 0% Custody Pool, Permissionless Open-Keeper Settlement, and Configurable `SAAS_DIRECT` (0% On-Chain Fee) Routing Infrastructure for AI SaaS, API/MCP Tool Providers, and Global Software Teams.
> **Design System**: Precision Minimalist Fintech Design System (`#0A0F1C` Obsidian Slate primary, `#10B981` Emerald & `#06B6D4` Electric Cyan accents, crisp monospace tabular numeric typography).

---

## Table of Contents

1. [Architectural Boundaries & Six Protocol Invariants](#1-architectural-boundaries--six-protocol-invariants)
2. [System Topology, Dual Payment Rails & Dual Fee Modes](#2-system-topology-dual-payment-rails--dual-fee-modes)
3. [Monorepo Workspace Layout & Native Resource Prefixes](#3-monorepo-workspace-layout--native-resource-prefixes)
4. [Immutable Zero-Admin EVM Smart Contracts](#4-immutable-zero-admin-evm-smart-contracts)
   - [4.1 `ZeroholdRouter.sol` — Single-Order Settlement & Permit Front-Run Immunity](#41-zeroholdroutersol--single-order-settlement--permit-front-run-immunity)
   - [4.2 `ZeroholdSubscriptionRouter.sol` — Permissionless Open-Keeper Mandates](#42-zeroholdsubscriptionroutersol--permissionless-open-keeper-mandates)
5. [Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing](#5-solana-zero-contract-atomic-transfers-1-leg-direct--2-leg-split--o1-indexing)
6. [PostgreSQL Schema, Partial Unique Fingerprint Index & Quarantine States](#6-postgresql-schema-partial-unique-fingerprint-index--quarantine-states)
7. [Core Ledger, Reorg State Machine & Compliance Subsystems](#7-core-ledger-reorg-state-machine--compliance-subsystems)
   - [7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock](#71-zero-float-bigint-scaling--savepoint-4-decimal-micro-fingerprint-lock)
   - [7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)](#72-multi-layer-geo-ip-boundary-http-451)
   - [7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine](#73-pluggable-compliancescreener-ofac-sdn--on-chain-oracle--async-kyt--quarantine)
   - [7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback](#74-dual-rpc-failover-block-scanner--dynamic-reorg-rollback)
   - [7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails](#75-machine-to-machine-v1x402-ai-agent-micropayment-guardrails)
8. [Security & Operational Controls](#8-security--operational-controls)

---

## 1. Architectural Boundaries & Six Protocol Invariants

Zerohold operates strictly as **non-custodial payment routing and blockchain indexing software**—never taking possession, custody, or independent unilateral control over payer or merchant funds:

1. **Zero Private Key Custody**: Zerohold never generates, stores, escrows, or transmits merchant or payer private keys or seed phrases. Merchants bind public receiving addresses (EOA or Safe multisig) protected by RFC 6238 TOTP 2FA.
2. **Zero-Balance & Zero-Admin Contract Invariant**: Both `ZeroholdRouter.sol` and `ZeroholdSubscriptionRouter.sol` are immutable, contain zero upgradeability proxies, zero `Ownable` / `AccessControl` administrative roles, zero pause switches blocking user revocation, and maintain `token.balanceOf(address(this)) == 0` and `address(this).balance == 0` at the end of every transaction.
3. **Permissionless Open-Keeper Execution**: Recurring subscription mandates are authorized solely by the subscriber's EIP-712 signature and can be executed by **any external EOA or decentralized automation network** (merchant self-execution, Gelato, Chainlink Automation, or optional convenience workers) strictly when deterministic on-chain time-lock and spend-cap invariants hold. Subscribers can unilaterally revoke single or all mandates on-chain at any time.
4. **Decoupled SaaS Monetization (`SAAS_DIRECT` Default)**: By default (`FEE_ROUTING_MODE=SAAS_DIRECT`), `feeBps = 0` on-chain—100% of payer value transfers directly `Payer -> Merchant` with zero protocol treasury address in the on-chain settlement path. Optional `PROTOCOL_SPLIT` mode is hard-capped in immutable contract bytecode at `MAX_FEE_BPS = 100` (`1.00%`).
5. **No Sub-Address Gas Trap & No Fiat Off-Ramp**: Payments route in one hop directly into the merchant's bound wallet without intermediate sweep contracts or fiat conversion pools.
6. **Multi-Layer Geo-Fencing & Three-Checkpoint Sanctions/KYT Quarantine**: Edge/gateway `HTTP 451` geo-fencing blocks restricted jurisdictions, while `ComplianceScreener` screens merchant onboarding, checkout session creation, and on-chain settlement—quarantining sanctioned or high-risk transfers (`COMPLIANCE_QUARANTINED`) and suppressing fulfillment webhooks.

---

## 2. System Topology, Dual Payment Rails & Dual Fee Modes

```mermaid
flowchart TD
    M["Merchant Backend (AI SaaS / MCP Server)"] -->|"POST /v1/checkout/sessions (Bearer zh_mk_live_...)"| API["Zerohold API Gateway & Geo-IP 451 Guard"]
    API -->|"Hosted Checkout URL (/c/zh_cs_live_...)"| UI["Zerohold Hosted Checkout UI"]

    subgraph BuyerRails["Dual Non-Custodial Settlement Rails"]
        UI -->|"Rail A: Web3 Wallet 1-Click (Permit / Atomic)"| CA["ZeroholdRouter.sol / Solana SPL Tx"]
        UI -->|"Rail B: Exchange Direct Withdrawal"| CB["4-Decimal Micro-Fingerprint (e.g. 149.0137 USDC)"]
    end

    CA -->|"SAAS_DIRECT: 100% Direct (0% On-Chain Fee)"| MW["Merchant Self-Custody Cold Wallet / Multisig"]
    CA -.->|"PROTOCOL_SPLIT (Opt-In <= 1.00%)"| PW["Committed Fee Recipient"]
    CB -->|"100% Direct Transfer"| MW

    CA -.->|"SessionPaid / Reference Pubkey"| IDX["Dual-RPC Indexer + Reorg & Compliance Engine"]
    MW -.->|"ERC20 / SPL Transfer Logs"| IDX

    IDX -->|"Clean Payer + Finality Reached"| DB[("PostgreSQL Ledger (PAID)")]
    IDX -->|"Sanctioned / High-Risk Payer"| QUAR[("COMPLIANCE_QUARANTINED (Webhook Suppressed)")]
    DB -->|"HMAC-SHA256 Signed Event"| WH["Zerohold Webhook Delivery Engine"]
    WH -->|"checkout.session.completed"| M
```

### Supported Networks & Whitelisted Stablecoin Matrix

| Network | Chain ID | Whitelisted Tokens | Decimals | Typical Buyer Gas | Finality Confirmations (Dynamic Reorg Window) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Base** | `8453` | `USDC` (EIP-2612 Permit) | `6` | `< $0.003` | `3` blocks (`20`-block rollback window) |
| **Arbitrum One** | `42161` | `USDC` / `USDT0` | `6` | `< $0.005` | `5` blocks (`20`-block rollback window) |
| **Solana** | `mainnet-beta` | `USDC` / `USDT` | `6` | `< $0.001` | `commitment: "finalized"` (~12s) |
| **Polygon PoS** | `137` | `USDC` / `USDT` | `6` | `< $0.01` | `32` blocks (`64`-block rollback window) |
| **BNB Chain** | `56` | `USDT` / `USDC` | `18` | `~$0.03` | `15` blocks (`30`-block rollback window) |

---

## 3. Monorepo Workspace Layout & Native Resource Prefixes

### Native Resource Identifier Standard

| Resource | Live Prefix | Test / Sandbox Prefix | Storage Policy |
| :--- | :--- | :--- | :--- |
| **Checkout Session** | `zh_cs_live_<hex>` | `zh_cs_test_<hex>` | Plaintext primary key + `keccak256` `session_bytes32` |
| **Merchant Secret Key** | `zh_mk_live_<hex>` | `zh_mk_test_<hex>` | Shown once; stored exclusively as SHA-256 digest |
| **Publishable Key** | `zh_pk_live_<hex>` | `zh_pk_test_<hex>` | Public workspace identifier |
| **Webhook Signing Secret** | `zh_whsec_<hex>` | `zh_whsec_<hex>` | AES-256-GCM encrypted at rest; masked in Console |

Legacy field-mapping helpers (such as converting `line_items` arrays into `amount_usd`) are isolated in `@zerohold/sdk/compat` with an explicit interoperability notice.

---

## 4. Immutable Zero-Admin EVM Smart Contracts

### 4.1 `ZeroholdRouter.sol` — Single-Order Settlement & Permit Front-Run Immunity

- **Protocol Cap**: `MAX_FEE_BPS = 100` (`1.00%` hard ceiling). In `SAAS_DIRECT` mode (`feeAmount == 0`), 100% of `totalAmount` transfers directly from `msg.sender` to `quote.merchant` in a single `safeTransferFrom` call without touching `feeRecipient`.
- **Immutable Optional Sanctions Oracle**: Constructor accepts `address _sanctionsOracle` implementing `isSanctioned(address) external view returns (bool)`. When non-zero, both `msg.sender` and `quote.merchant` are checked on-chain, reverting with `SanctionedAddress()` if flagged.
- **Mempool Front-Running Immunity**: `payOrderWithPermit` wraps `IERC20Permit.permit(...)` in `try {} catch {}` so mempool griefers who pre-broadcast a user's permit signature cannot DoS settlement.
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
  5. `ECDSA.recover(_hashTypedDataV4(mandateHash), subscriberSignature) == mandate.subscriber`.
- **Unilateral Subscriber Revocation**:
  - `revokeMandate(bytes32 mandateHash)` immediately invalidates a specific mandate for `msg.sender`.
  - `cancelAllMandates()` increments `subscriberMinNonce[msg.sender]`, invalidating all active mandates signed with prior nonces in a single transaction.

---

## 5. Solana Zero-Contract Atomic Transfers (`1-Leg Direct` & `2-Leg Split`) & `O(1)` Indexing

1. Each Solana checkout quote generates an ephemeral 32-byte `referencePubkey` (`Keypair.generate().publicKey`, secret key discarded) mounted as a read-only non-signer `AccountMeta` on the merchant SPL `TransferChecked` instruction.
2. **Dynamic Instruction Topology**:
   - **`SAAS_DIRECT` (`feeRawAmount === 0n`)**: Builds a **1-Leg Direct Atomic Transfer** (`Buyer ATA -> Merchant ATA` for 100% of `totalRawAmount` + `referencePubkey`). Zero protocol fee instruction or platform fee wallet appears anywhere in the transaction message.
   - **`PROTOCOL_SPLIT` (`feeRawAmount > 0n`, capped at `100` bps)**: Appends a second `TransferChecked` leg (`Buyer ATA -> Platform Fee ATA`).
3. **`O(1)` Finalized Verification**: `findFinalizedSolanaReferencePayment` queries `getSignaturesForAddress(referencePubkey, { limit: 25 }, "finalized")`, filters `< 5%` micro-dust reference-poisoning spam, and verifies post-minus-pre SPL token balance deltas for the official Mint across required legs.

---

## 6. PostgreSQL Schema, Partial Unique Fingerprint Index & Quarantine States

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

---

## 7. Core Ledger, Reorg State Machine & Compliance Subsystems

### 7.1 Zero-Float `BigInt` Scaling & `SAVEPOINT` 4-Decimal Micro-Fingerprint Lock
- `parseUsdToMicroUsd` and `microUsdToTokenRaw` operate strictly on string-parsed `bigint` integer math across `6`-decimal and `18`-decimal tokens.
- `lockDirectTransferFingerprint` allocates a unique `+$0.0001` to `+$0.4999` micro-tail using `FOR UPDATE` session lock + `SAVEPOINT sp_fingerprint` retry on SQLSTATE `23505`.

### 7.2 Multi-Layer Geo-IP Boundary (`HTTP 451`)
- Inspects `CF-IPCountry`, `X-Vercel-IP-Country`, `CF-Region-Code`, and `X-Vercel-IP-Country-Region` against `GEO_BLOCKED_COUNTRIES` and `GEO_BLOCKED_REGIONS`.
- **Default Restricted Jurisdictions**:
  - Countries: `KP,IR,CU,SY,RU,BY,CN`
  - Regions: `US-NY` (New York State) and `UA-43,UA-14,UA-09,CRIMEA,DNR,LNR`
- Enforced across `api-gateway` (`451` JSON response), `/v1/x402`, `web-dashboard`, and `checkout-hosted` (`451` static compliance boundary notice).

### 7.3 Pluggable `ComplianceScreener` (OFAC SDN + On-Chain Oracle + Async KYT) & Quarantine
- Unified `ComplianceScreener` interface combining:
  1. Local deterministic OFAC SDN address hash-set (`0ms`, zero external daemon required in local dev).
  2. Chainalysis On-Chain Sanctions Oracles (`0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B` on Base; `0x40C57923924B5c5c5455c48D93317139ADDaC8fb` on Arbitrum/Ethereum/Polygon/BSC).
  3. Optional async KYT HTTP/webhook adapter (`KYT_PROVIDER_URL`) scoring ransomware, darknet market, and mixer cluster exposure.
- **Three Mandatory Checkpoints**:
  1. Merchant onboarding & payout wallet binding (`POST /v1/merchants`, `POST /v1/merchants/wallets`).
  2. Checkout session creation & quote locking (`POST /v1/checkout/sessions`, `POST /v1/checkout/sessions/:id/quote-router`).
  3. On-chain settlement indexing in `worker-indexer` (actual `from` payer address). If flagged, the session transitions to `COMPLIANCE_QUARANTINED`, **`checkout.session.completed` webhook dispatch is suppressed**, and an immutable `compliance_screenings` audit entry is recorded.

### 7.4 Dual-RPC Failover Block Scanner & Dynamic Reorg Rollback
- Verifies `nextBlock.parentHash === cursor.lastBlockHash` on every tick across Base, Arbitrum, Polygon, and BNB Chain.
- On reorg detection, rolls back `max(20n, requiredConfirmations * 2n)` blocks, marks orphaned `onchain_payments` rows `orphaned = TRUE`, and reverts unfinalized sessions back to `'OPEN'`.

### 7.5 Machine-to-Machine `/v1/x402` AI Agent Micropayment Guardrails
- Enforces the shared `HTTP 451` Geo-IP middleware on all `/v1/x402` and `withZerohold402`-protected endpoints.
- Emits `Link: <https://zeroholdpay.com/legal/terms>; rel="terms-of-service"` in `402 Payment Required` responses and requires `X-Zerohold-Terms-Accept: v1` (injected automatically by `@zerohold/sdk` client helpers when configured).
- Screens the AI Agent's `payerAddress` via `ComplianceScreener` **before** validating payment proofs or unlocking protected resources, returning `403 Forbidden` on compliance failure.

---

## 8. Security & Operational Controls

1. **Instant Cryptographic Self-Serve Onboarding with ToS Attestation**: Merchant registration requires explicit attestation to Terms of Service & Prohibited Use Policy (prohibiting unlicensed gambling, darknet markets, ransomware, mixers, sanctions evasion, and fraud), persisting `tos_accepted_at`, `tos_version`, and SHA-256 `tos_ip_hash`.
2. **HttpOnly Session Auth & Single-Use TOTP 2FA**: Console authentication uses `HttpOnly; SameSite=Lax` server session cookies (`zerohold_session`); payout wallet updates enforce RFC 6238 single-step anti-replay and 5-attempt lockout.
3. **SSRF & Redirect Hygiene**: Outbound webhooks block RFC1918, loopback, link-local/IMDS (`169.254.0.0/16`), IPv4-mapped IPv6, and 30x redirects (`redirect: "error"`). Checkout `success_url` / `cancel_url` enforce strict `http(s):` validation.
4. **Production Secret & Container Hardening**: Production startup refuses default development signing or encryption keys, disables demo sandbox routes, runs containers as unprivileged `USER node`, and isolates PostgreSQL/Redis to private container networks.
