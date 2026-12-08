# Zerohold：非托管 Web3 版 Stripe 工程架构与推进蓝图

> **定位**：免繁琐企业 KYB 开户审核、100% 零资金池托管（0 冻结风险）、仅收 `0.3% ~ 0.5%` 纯技术路由费的开发者级非托管稳定币支付基础设施（Non-Custodial Payment Gateway）。
> **目标客群**：AI SaaS、独立开发者、API / MCP 工具服务商、跨境数字商品与远程技术团队。

---

## 目录

1. [产品边界与五条架构铁律](#1-产品边界与五条架构铁律)
2. [整体系统拓扑与双通道收单模型](#2-整体系统拓扑与双通道收单模型)
3. [工程目录结构（Monorepo 划分）](#3-工程目录结构monorepo-划分)
4. [核心智能合约实现（EVM 零余额原子分账 + Permit 防抢跑）](#4-核心智能合约实现evm-零余额原子分账--permit-防抢跑)
5. [Solana 免合约原子分账与 O(1) 检索算法](#5-solana-免合约原子分账与-o1-检索算法)
6. [数据库模型与并发唯一约束（PostgreSQL）](#6-数据库模型与并发唯一约束postgresql)
7. [核心后端算法与关键代码实现](#7-核心后端算法与关键代码实现)
   - [7.1 零浮点 BigInt 精度换算与直转微尾数并发分配算法](#71-零浮点-bigint-精度换算与直转微尾数并发分配算法)
   - [7.2 EIP-712 服务端防篡改报价签名器](#72-eip-712-服务端防篡改报价签名器)
   - [7.3 双 RPC 容灾区块扫描与区块重组（Reorg）回滚状态机](#73-双-rpc-容灾区块扫描与区块重组reorg回滚状态机)
   - [7.4 非托管商业变现：链上直扣 + 预充算力池（Credit Tank）双轨计费](#74-非托管商业变现链上直扣--预充算力池credit-tank双轨计费)
   - [7.5 对齐 Stripe 规范的 Webhook 签名投递与指数退避引擎](#75-对齐-stripe-规范的-webhook-签名投递与指数退避引擎)
8. [安全红线与风控设计](#8-安全红线与风控设计)
9. [八周分阶段工程推进计划（含里程碑验收标准）](#9-八周分阶段工程推进计划含里程碑验收标准)

---

## 1. 产品边界与五条架构铁律

传统持牌网关（如 Confirmo、LetKnow）做的是**“资金托管池 + 法币结汇（Off-Ramp）”**，必须持有欧盟 MiCA / 美国 MSB+MTL 牌照并强制商户做重度企业 KYB。
本系统走**纯软件技术基础设施（Non-Custodial Tech Rail）**路线，在代码与协议层死守以下五条铁律：

1. **零私钥接触**：系统绝不生成、存储、托管或传输任何商户私钥与助记词；商户仅提交公开收款地址（EOA 或 Safe 多签地址）。
2. **合约恒零余额（Zero-Balance Invariant）**：链上路由合约在任意区块结束时的代币与原生币余额恒为 `0`。买家的付款在同一笔原子交易内直接拆分为 `99.6% → 商户钱包` 与 `0.4% → 平台手续费冷钱包`，合约无任何 `withdraw` 提现函数、无 `Ownable` 特权、不可升级（Immutable）。
3. **无归集 Gas 陷阱**：摒弃在 EVM/Solana 上按 `xpub` 派生空子地址的落后方案（避免商户为上千个无 Gas 子地址打 ETH/SOL 归集的噩梦），所有收款 100% 一步直达商户单一主钱包。
4. **不碰法币兑换**：平台仅处理链上稳定币（USDC / USDT）订单状态机、汇率折算、区块确认与 Webhook 通知，不触碰法币出入金。
5. **链上公开制裁名单自检**：收银台与监听层免费调用 Chainalysis 官方链上只读预言机（`0x40C57923924B5c5c5455c48D93317139ADDaC8fb`）过滤 OFAC 国际制裁黑名单地址，保护商户钱包清洁度。

---

## 2. 整体系统拓扑与双通道收单模型

为了同时兼容 **Web3 钱包老手** 和 **只会从币安/OKX 提币的小白买家**，单笔订单在收银台同时提供两条非托管通道：

```mermaid
flowchart TD
    M["商户后端 (AI SaaS / API)"] -->|"POST /v1/checkout/sessions"| API["Zerohold API & Quote Signer"]
    API -->|"返回托管收银台 URL"| UI["Zerohold Checkout UI"]

    subgraph BuyerRails["买家双通道支付（100% 直达商户主钱包）"]
        UI -->|"通道 A：Web3 钱包一键付 (MetaMask/Rabby/Phantom)"| CA["链上零余额分账合约 / Solana 原子指令"]
        UI -->|"通道 B：交易所扫码提币 (Binance/OKX 直转)"| CB["精确微尾数指纹直转 (如 149.0137 USDC)"]
    end

    CA -->|"99.6% 原子直转"| MW["商户自主冷钱包 / 多签"]
    CA -->|"0.4% 原子直转"| PW["平台手续费冷钱包"]
    CB -->|"100% 直转"| MW

    CA -.->|"emit OrderPaid(orderId)"| IDX["双 RPC 区块扫描与 Reorg 确认引擎"]
    MW -.->|"ERC20/SPL Transfer 事件"| IDX

    IDX -->|"达到安全确认块数"| DB[("PostgreSQL 订单与幂等账本")]
    DB -->|"通道 B 扣减 0.4% 预充额度"| CREDIT["商户 Credit Tank 账本"]
    DB -->|"BullMQ 异步队列"| WH["Stripe 兼容 HMAC Webhook 投递器"]
    WH -->|"checkout.session.completed"| M
```

### 首发黄金链与代币矩阵（MVP 覆盖 90%+ 稳定币真实支付量）

| 网络 | Chain ID | 核心稳定币 | 精度 (`decimals`) | 单笔 Gas 成本 | 安全确认块数（防 Reorg） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Base**（主力推荐） | `8453` | `USDC`（原生支持 EIP-2612 Permit） | `6` | `< $0.003` | `3` blocks (~6s) |
| **Arbitrum One** | `42161` | `USDC` / `USDT0` | `6` | `< $0.005` | `5` blocks (~2s) |
| **Solana** | `mainnet-beta` | `USDC` / `USDT` | `6` | `< $0.001` | `commitment: "finalized"` (~12s) |
| **Polygon PoS**（二期） | `137` | `USDC` / `USDT` | `6` | `< $0.01` | `32` blocks (~64s，防深度重组) |
| **BNB Chain**（二期） | `56` | `USDT` / `USDC` | **`18`**（高危精度差异） | `~$0.03` | `15` blocks (~11s) |

---

## 3. 工程目录结构（Monorepo 划分）

采用 `pnpm workspace + Turborepo + TypeScript` 组织，支持先嵌入自有 SaaS，后平滑独立部署：

```text
zerohold/
├── apps/
│   ├── web-dashboard/          # Next.js 16 商户自助控制台（60秒免审开户、钱包绑定、API Key、对账导出）
│   ├── checkout-hosted/        # 极速独立收银台页面（pay.yourdomain.com/c/cs_live_xxx，首屏 JS < 90KB）
│   ├── api-gateway/            # 对外 REST API (/v1/checkout/sessions, /v1/refunds/record, /v1/webhooks)
│   └── worker-indexer/         # 独立后台进程：多链 RPC 区块扫描器 + Reorg 检测器 + BullMQ Webhook 投递器
├── packages/
│   ├── contracts-evm/          # Foundry 工程：ZeroholdRouter.sol + 单元测试 + Fuzz 模糊测试 + 部署脚本
│   ├── solana-pay/             # Solana 原子双腿分账交易构建器 + Reference Pubkey O(1) 监听器
│   ├── core-ledger/            # BigInt 金额引擎、尾数指纹分配器、EIP-712 签名器、Credit Tank 计费状态机
│   ├── db/                     # Prisma Schema + 原生 SQL 部分唯一索引迁移
│   └── sdk-node/               # 发布至 npm 的 @zerohold/sdk（语法 1:1 对齐 stripe-node，10 分钟迁移）
└── docker/
    └── docker-compose.prod.yml # Web + API + Indexer + PostgreSQL 16 + Redis 7
```

---

## 4. 核心智能合约实现（EVM 零余额原子分账 + Permit 防抢跑）

文件路径：`packages/contracts-evm/src/ZeroholdRouter.sol`

### 关键工程设计点
1. **EIP-712 结构化签名校验**：用户在钱包弹窗中能看清订单金额与到期时间，且通过 `block.chainid` + `address(this)` 彻底封死跨链与跨合约重放攻击。
2. **硬编码手续费天花板（`MAX_FEE_BPS = 200`，即最高不超过 2%）**：即使平台后端私钥泄露，攻击者也无法签出高额抽成订单坑害商户。
3. **税币/假币实收余额校验**：比较转账前后 `merchant` 的真实余额增量，防止通缩税币（Fee-on-transfer）导致商户实收不足。
4. **`try/catch` 包裹 `permit` 防 MEV 抢跑拒绝服务（DoS）**：攻击者常在 Mempool 截获用户的 `permit` 签名提前替用户广播，导致普通合约里的 `permit()` 因 `nonce` 已消耗而 `revert`。用 `try/catch` 容错后直接走 `safeTransferFrom` 检查已生效的 `allowance`，彻底免疫抢跑攻击。

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract ZeroholdRouter is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_FEE_BPS = 200; // 协议层硬顶：平台路由费永远不可能超过 2.00%
    uint256 public constant BPS_DENOMINATOR = 10_000;

    bytes32 public constant ORDER_QUOTE_TYPEHASH = keccak256(
        "OrderQuote(bytes32 sessionId,address merchant,address token,uint256 totalAmount,uint256 feeAmount,uint256 deadline)"
    );

    address public immutable quoteSigner;
    address public immutable feeRecipient;

    mapping(bytes32 => bool) public settledSessions;

    struct OrderQuote {
        bytes32 sessionId;
        address merchant;
        address token;
        uint256 totalAmount;
        uint256 feeAmount;
        uint256 deadline;
    }

    struct PermitInput {
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    event SessionPaid(
        bytes32 indexed sessionId,
        address indexed merchant,
        address indexed token,
        address payer,
        uint256 merchantNetAmount,
        uint256 platformFeeAmount
    );

    error QuoteExpired();
    error SessionAlreadySettled();
    error InvalidRecipient();
    error FeeExceedsProtocolCap();
    error InvalidQuoteSignature();
    error DeflationaryTokenUnsupported();

    constructor(address _quoteSigner, address _feeRecipient) EIP712("ZeroholdRouter", "1") {
        if (_quoteSigner == address(0) || _feeRecipient == address(0)) revert InvalidRecipient();
        quoteSigner = _quoteSigner;
        feeRecipient = _feeRecipient;
    }

    /// @notice 标准支付入口（需先完成 ERC20 approve）
    function payOrder(OrderQuote calldata quote, bytes calldata quoteSignature) external nonReentrant {
        _settle(quote, quoteSignature);
    }

    /// @notice 单步免预先 Approve 支付入口（支持 USDC 等 EIP-2612 代币）
    function payOrderWithPermit(
        OrderQuote calldata quote,
        bytes calldata quoteSignature,
        PermitInput calldata permitSig
    ) external nonReentrant {
        // 用 try/catch 免疫 Mempool 抢跑广播 permit 导致的 nonce 冲突报错
        try IERC20Permit(quote.token).permit(
            msg.sender,
            address(this),
            quote.totalAmount,
            permitSig.deadline,
            permitSig.v,
            permitSig.r,
            permitSig.s
        ) {} catch {}

        _settle(quote, quoteSignature);
    }

    function _settle(OrderQuote calldata quote, bytes calldata quoteSignature) internal {
        if (block.timestamp > quote.deadline) revert QuoteExpired();
        if (settledSessions[quote.sessionId]) revert SessionAlreadySettled();
        if (quote.merchant == address(0) || quote.totalAmount == 0) revert InvalidRecipient();
        if (quote.feeAmount * BPS_DENOMINATOR > quote.totalAmount * MAX_FEE_BPS) {
            revert FeeExceedsProtocolCap();
        }

        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_QUOTE_TYPEHASH,
                quote.sessionId,
                quote.merchant,
                quote.token,
                quote.totalAmount,
                quote.feeAmount,
                quote.deadline
            )
        );
        address recovered = ECDSA.recover(_hashTypedDataV4(structHash), quoteSignature);
        if (recovered != quoteSigner) revert InvalidQuoteSignature();

        settledSessions[quote.sessionId] = true;
        uint256 merchantAmount = quote.totalAmount - quote.feeAmount;

        IERC20 token = IERC20(quote.token);
        uint256 merchantBefore = token.balanceOf(quote.merchant);

        // 原子双腿直转：本合约不留存 1 wei 资产
        token.safeTransferFrom(msg.sender, quote.merchant, merchantAmount);
        if (quote.feeAmount > 0) {
            token.safeTransferFrom(msg.sender, feeRecipient, quote.feeAmount);
        }

        if (token.balanceOf(quote.merchant) - merchantBefore != merchantAmount) {
            revert DeflationaryTokenUnsupported();
        }

        emit SessionPaid(
            quote.sessionId,
            quote.merchant,
            quote.token,
            msg.sender,
            merchantAmount,
            quote.feeAmount
        );
    }
}
```

---

## 5. Solana 免合约原子分账与 O(1) 检索算法

在 Solana 上**不需要花数万美元审计自定义 Rust 智能合约**！利用 Solana 原生交易支持多指令原子打包的特性 + **临时只读引用公钥（Reference Ephemeral Pubkey）**，即可实现 100% 原子分账与 `O(1)` 链上检索：

1. 创建订单时，后端随机生成一个 `Keypair.generate().publicKey`（仅存 32 字节公钥 `referencePubkey`，直接丢弃私钥）。
2. 构建一笔包含两条 `SPL Token TransferChecked` 指令的交易：
   - 指令 1：买家 → 商户 ATA 账户（`totalAmount - feeAmount`），**将 `referencePubkey` 作为只读非签名 `AccountMeta` 挂载到指令 1 上**；
   - 指令 2：买家 → 平台手续费 ATA 账户（`feeAmount`）。
3. 两条指令在同一个 Solana Transaction 内同生共死（少一条或篡改金额则校验不通过）；而后端只需调用 `connection.getSignaturesForAddress(referencePubkey, { commitment: "finalized" })` 即可 `O(1)` 秒级定位该订单的唯一交易，无需全链扫块！

```typescript
// packages/solana-pay/src/build-atomic-split-tx.ts
import {
  Connection,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export async function buildSolanaAtomicSplitTransaction(input: {
  connection: Connection;
  buyer: PublicKey;
  merchantWallet: PublicKey;
  platformFeeWallet: PublicKey;
  mint: PublicKey;          // 官方 USDC Mint: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
  decimals: number;         // 6
  totalRawAmount: bigint;   // 例如 149_000_000n
  feeRawAmount: bigint;     // 例如 596_000n (0.4%)
  referencePubkey: PublicKey; // 每单唯一只读索引公钥
}): Promise<VersionedTransaction> {
  const merchantAmount = input.totalRawAmount - input.feeRawAmount;
  if (merchantAmount <= 0n || input.feeRawAmount < 0n) {
    throw new Error("Invalid split amounts");
  }

  const buyerAta = getAssociatedTokenAddressSync(input.mint, input.buyer);
  const merchantAta = getAssociatedTokenAddressSync(input.mint, input.merchantWallet);
  const feeAta = getAssociatedTokenAddressSync(input.mint, input.platformFeeWallet);

  // 指令 1：转给商户净额，并挂载 referencePubkey 实现 O(1) 链上索引
  const payMerchantIx = createTransferCheckedInstruction(
    buyerAta,
    input.mint,
    merchantAta,
    input.buyer,
    merchantAmount,
    input.decimals,
  );
  payMerchantIx.keys.push({
    pubkey: input.referencePubkey,
    isSigner: false,
    isWritable: false,
  });

  const instructions = [payMerchantIx];

  // 指令 2：同一笔原子交易内分润至平台冷钱包
  if (input.feeRawAmount > 0n) {
    instructions.push(
      createTransferCheckedInstruction(
        buyerAta,
        input.mint,
        feeAta,
        input.buyer,
        input.feeRawAmount,
        input.decimals,
      ),
    );
  }

  const { blockhash } = await input.connection.getLatestBlockhash("confirmed");
  const messageV0 = new TransactionMessage({
    payerKey: input.buyer,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();

  return new VersionedTransaction(messageV0);
}
```

---

## 6. 数据库模型与并发唯一约束（PostgreSQL）

文件路径：`packages/db/migrations/001_init_zerohold.sql`

> **关键细节**：所有链上原始金额一律使用 `NUMERIC(78, 0)`（完整容纳 `uint256`）并在业务层映射为 TypeScript `bigint`，严禁使用 `FLOAT` / `DOUBLE`。

```sql
CREATE TYPE chain_id AS ENUM ('base', 'arbitrum', 'solana', 'polygon', 'bsc');
CREATE TYPE payment_rail AS ENUM ('ROUTER_CONTRACT', 'DIRECT_TRANSFER', 'SOLANA_ATOMIC');
CREATE TYPE session_status AS ENUM (
  'OPEN',        -- 待支付
  'DETECTED',    -- 已在链上发现交易，确认数不足
  'CONFIRMING',  -- 区块确认递增中
  'PAID',        -- 达到最终性确认，已核销
  'UNDERPAID',   -- 少付（等待补差或人工介入）
  'EXPIRED'      -- 超时关闭
);

-- 1. 商户表（免繁琐 KYB，注册即用）
CREATE TABLE merchants (
  id                        TEXT PRIMARY KEY,
  email                     TEXT NOT NULL UNIQUE,
  name                      TEXT NOT NULL,
  api_key_prefix            TEXT NOT NULL,
  api_key_sha256            TEXT NOT NULL UNIQUE,
  webhook_url               TEXT,
  webhook_secret_encrypted  TEXT NOT NULL,
  fee_bps                   INTEGER NOT NULL DEFAULT 40 CHECK (fee_bps BETWEEN 0 AND 200), -- 默认 0.40%
  credit_balance_micro_usd  BIGINT NOT NULL DEFAULT 5000000, -- 赠送 $5 初始通道 B 路由额度（单位 1e-6 USD）
  totp_secret_encrypted     TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 商户收款公钥地址表（修改必须二次验证）
CREATE TABLE merchant_wallets (
  id           TEXT PRIMARY KEY,
  merchant_id  TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  chain        chain_id NOT NULL,
  address      TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, chain)
);

-- 3. 官方白名单稳定币配置表（防假币攻击的唯一真相源）
CREATE TABLE supported_tokens (
  chain                  chain_id NOT NULL,
  symbol                 TEXT NOT NULL,
  token_address          TEXT NOT NULL, -- 小写规范化 EVM 地址或 Solana Mint
  decimals               SMALLINT NOT NULL,
  supports_eip2612       BOOLEAN NOT NULL DEFAULT FALSE,
  required_confirmations INTEGER NOT NULL,
  enabled                BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (chain, symbol)
);

-- 4. 收银台会话表（对标 Stripe Checkout Session）
CREATE TABLE checkout_sessions (
  id                         TEXT PRIMARY KEY,            -- 例: cs_live_9f8a7b...
  session_bytes32             TEXT NOT NULL UNIQUE,        -- keccak256(id)，供 EVM 合约事件精确匹配
  merchant_id                TEXT NOT NULL REFERENCES merchants(id),
  client_reference_id        TEXT,                        -- 商户侧业务订单号
  amount_usd_micro           BIGINT NOT NULL CHECK (amount_usd_micro > 0), -- 149.00 USD = 149_000_000
  locked_chain               chain_id,
  locked_token               TEXT,
  merchant_recipient_address TEXT,
  rail                       payment_rail,
  base_raw_amount            NUMERIC(78, 0),              -- 标准金额
  expected_raw_amount        NUMERIC(78, 0),              -- 通道 B 含微尾数指纹后的精确应付金额
  fee_raw_amount             NUMERIC(78, 0),              -- 平台路由费
  paid_raw_amount            NUMERIC(78, 0) NOT NULL DEFAULT 0,
  solana_reference_pubkey    TEXT UNIQUE,
  status                     session_status NOT NULL DEFAULT 'OPEN',
  confirmations              INTEGER NOT NULL DEFAULT 0,
  required_confirmations     INTEGER NOT NULL DEFAULT 3,
  success_url                TEXT NOT NULL,
  cancel_url                 TEXT NOT NULL,
  metadata_json              JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at                 TIMESTAMPTZ NOT NULL,
  grace_expires_at           TIMESTAMPTZ NOT NULL,        -- 过期后保留 30 分钟尾数冷却锁，防交易所提币延迟串单
  paid_at                    TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 核心并发安全锁：同一商户地址、同一条链、同一种币，在活跃及冷却窗口内绝不允许出现相同的直转应付金额！
CREATE UNIQUE INDEX idx_unique_direct_transfer_fingerprint
ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
WHERE rail = 'DIRECT_TRANSFER'
  AND status IN ('OPEN', 'DETECTED', 'CONFIRMING');

-- 5. 链上交易幂等账本（防重复上账 & 支持 Reorg 回滚核查）
CREATE TABLE onchain_payments (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES checkout_sessions(id),
  chain           chain_id NOT NULL,
  tx_hash         TEXT NOT NULL,
  log_index       INTEGER NOT NULL DEFAULT 0,
  block_number    BIGINT NOT NULL,
  block_hash      TEXT NOT NULL,
  payer_address   TEXT NOT NULL,
  token_address   TEXT NOT NULL,
  raw_amount      NUMERIC(78, 0) NOT NULL,
  fee_settled_onchain BOOLEAN NOT NULL DEFAULT FALSE,
  orphaned        BOOLEAN NOT NULL DEFAULT FALSE, -- 若发生区块重组被回滚则标记为 TRUE
  detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at    TIMESTAMPTZ,
  UNIQUE (chain, tx_hash, log_index)
);

-- 6. 链扫描游标表（记录父块哈希用于 Reorg 侦测）
CREATE TABLE chain_cursors (
  chain                chain_id PRIMARY KEY,
  last_block_number    BIGINT NOT NULL,
  last_block_hash      TEXT NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 7. 核心后端算法与关键代码实现

### 7.1 零浮点 `BigInt` 精度换算与直转微尾数并发分配算法

解决痛点：
1. 彻底消除 `149.01 * 1e6 = 149009999.99999997` 的 JS 浮点数灾难；
2. 解决通道 B（交易所提币直转）并发下单时的金额指纹分配，确保即使同一秒有 500 个用户向同一商户买 \$149 套餐，每个人拿到的 4 位小数尾数（`149.0001` ~ `149.4999`）也绝对互斥，且兼容 `6` 位与 `18` 位精度代币。

```typescript
// packages/core-ledger/src/amount-fingerprint.ts
import type { PoolClient } from "pg";

/**
 * 将微美元（1 USD = 1_000_000 microUsd）精确转换为任意 decimals 的代币最小单位 BigInt。
 * 例如: 149_000_000n ($149.00) ->
 *   - 6 位精度 (Base USDC): 149_000_000n
 *   - 18 位精度 (BSC USDT): 149_000_000_000_000_000_000n
 */
export function microUsdToTokenRaw(microUsd: bigint, tokenDecimals: number): bigint {
  if (microUsd <= 0n) throw new Error("Amount must be positive");
  if (tokenDecimals < 6) throw new Error("Unsupported token decimals < 6");
  const scaleFactor = 10n ** BigInt(tokenDecimals - 6);
  return microUsd * scaleFactor;
}

/**
 * 计算路由费（向下取整，保护买家与商户不因四舍五入越界）
 */
export function computeRoutingFeeRaw(totalRaw: bigint, feeBps: number): bigint {
  if (feeBps < 0 || feeBps > 200) throw new Error("Fee bps out of protocol bounds");
  return (totalRaw * BigInt(feeBps)) / 10_000n;
}

/**
 * 为通道 B（交易所直转）并发安全地锁定唯一 4 位小数尾数（步进单位 = $0.0001 = 100 microUsd）。
 * 利用数据库部分唯一索引 idx_unique_direct_transfer_fingerprint + SAVEPOINT 无锁重试。
 */
export async function lockDirectTransferFingerprint(
  db: PoolClient,
  input: {
    sessionId: string;
    chain: string;
    tokenSymbol: string;
    merchantAddress: string;
    baseAmountMicroUsd: bigint;
    tokenDecimals: number;
    feeBps: number;
  },
): Promise<{ expectedRawAmount: bigint; displayAmount: string }> {
  // 步进粒度：$0.0001 (100 microUsd)，前端展示最多 4 位小数，符合所有主流交易所提币精度上限
  const STEP_MICRO_USD = 100n;
  const MAX_SLOT = 4999; // 最大偏移 +$0.4999

  // 先查询当前活跃窗口已占用的尾数集合，减少碰撞重试次数
  const occupiedRes = await db.query<{ expected_raw_amount: string }>(
    `SELECT expected_raw_amount::text
     FROM checkout_sessions
     WHERE locked_chain = $1::chain_id
       AND locked_token = $2
       AND lower(merchant_recipient_address) = lower($3)
       AND rail = 'DIRECT_TRANSFER'
       AND (status IN ('OPEN', 'DETECTED', 'CONFIRMING') OR grace_expires_at > NOW())`,
    [input.chain, input.tokenSymbol, input.merchantAddress],
  );
  const occupied = new Set(occupiedRes.rows.map((r) => r.expected_raw_amount));

  for (let slot = 1; slot <= MAX_SLOT; slot++) {
    const candidateMicroUsd = input.baseAmountMicroUsd + BigInt(slot) * STEP_MICRO_USD;
    const expectedRaw = microUsdToTokenRaw(candidateMicroUsd, input.tokenDecimals);
    if (occupied.has(expectedRaw.toString())) continue;

    const feeRaw = computeRoutingFeeRaw(expectedRaw, input.feeBps);

    await db.query("SAVEPOINT sp_fingerprint");
    try {
      await db.query(
        `UPDATE checkout_sessions
         SET locked_chain = $1::chain_id,
             locked_token = $2,
             merchant_recipient_address = $3,
             rail = 'DIRECT_TRANSFER',
             base_raw_amount = $4::numeric,
             expected_raw_amount = $5::numeric,
             fee_raw_amount = $6::numeric
         WHERE id = $7`,
        [
          input.chain,
          input.tokenSymbol,
          input.merchantAddress,
          microUsdToTokenRaw(input.baseAmountMicroUsd, input.tokenDecimals).toString(),
          expectedRaw.toString(),
          feeRaw.toString(),
          input.sessionId,
        ],
      );
      await db.query("RELEASE SAVEPOINT sp_fingerprint");

      const whole = candidateMicroUsd / 1_000_000n;
      const frac4 = ((candidateMicroUsd % 1_000_000n) / 100n).toString().padStart(4, "0");
      return {
        expectedRawAmount: expectedRaw,
        displayAmount: `${whole.toString()}.${frac4}`,
      };
    } catch (err: unknown) {
      await db.query("ROLLBACK TO SAVEPOINT sp_fingerprint");
      // 23505 = unique_violation，并发撞槽时自动顺延尝试下一个 slot
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") {
        continue;
      }
      throw err;
    }
  }

  throw new Error("All 4,999 concurrent direct-transfer slots busy for this wallet; use Wallet Connect rail.");
}
```

---

### 7.2 EIP-712 服务端防篡改报价签名器

```typescript
// packages/core-ledger/src/quote-signer.ts
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export async function signRouterOrderQuote(input: {
  signerPrivateKey: Hex;
  chainId: number;
  routerAddress: Address;
  sessionId: string;
  merchantAddress: Address;
  tokenAddress: Address;
  totalRawAmount: bigint;
  feeRawAmount: bigint;
  deadlineUnix: bigint;
}) {
  const account = privateKeyToAccount(input.signerPrivateKey);
  const sessionBytes32 = keccak256(toBytes(input.sessionId));

  const signature = await account.signTypedData({
    domain: {
      name: "ZeroholdRouter",
      version: "1",
      chainId: input.chainId,
      verifyingContract: input.routerAddress,
    },
    types: {
      OrderQuote: [
        { name: "sessionId", type: "bytes32" },
        { name: "merchant", type: "address" },
        { name: "token", type: "address" },
        { name: "totalAmount", type: "uint256" },
        { name: "feeAmount", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "OrderQuote",
    message: {
      sessionId: sessionBytes32,
      merchant: input.merchantAddress,
      token: input.tokenAddress,
      totalAmount: input.totalRawAmount,
      feeAmount: input.feeRawAmount,
      deadline: input.deadlineUnix,
    },
  });

  return { sessionBytes32, signature };
}
```

---

### 7.3 双 RPC 容灾区块扫描与区块重组（Reorg）回滚状态机

这是支付网关最核心的心脏模块：
1. **双 RPC 自动故障转移**（`fallback([http(alchemyUrl), http(quicknodeUrl)])`）；
2. **父区块哈希链连续性校验**：每次推进 `block N` 时核对 `block.parentHash === cursor.lastBlockHash`。一旦发生链重组（Reorg），立即自动回退游标并将孤块上的未最终确认交易标记为 `orphaned = true`，重新按主链归正；
3. **一次批量扫描同时捕获通道 A（`SessionPaid`）与通道 B（活跃商户白名单 Token `Transfer`）**。

```typescript
// apps/worker-indexer/src/evm-indexer.ts
import {
  createPublicClient,
  fallback,
  http,
  parseAbiItem,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import type { Pool } from "pg";

const SESSION_PAID_EVENT = parseAbiItem(
  "event SessionPaid(bytes32 indexed sessionId, address indexed merchant, address indexed token, address payer, uint256 merchantNetAmount, uint256 platformFeeAmount)"
);
const ERC20_TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);

export class EvmChainIndexer {
  private client;

  constructor(
    private readonly db: Pool,
    private readonly chainKey: "base" | "arbitrum" | "polygon" | "bsc",
    private readonly viemChain: Chain,
    private readonly rpcUrls: [string, ...string[]],
    private readonly routerAddress: Address,
    private readonly requiredConfirmations: bigint,
  ) {
    this.client = createPublicClient({
      chain: this.viemChain,
      transport: fallback(
        this.rpcUrls.map((url) => http(url, { timeout: 8_000, retryCount: 2 })),
        { rank: true },
      ),
    });
  }

  async tick(): Promise<void> {
    const headNumber = await this.client.getBlockNumber();
    const cursor = await this.getOrInitCursor(headNumber);

    if (cursor.lastBlockNumber >= headNumber) {
      await this.promoteConfirmingSessions(headNumber);
      return;
    }

    const nextBlockNumber = cursor.lastBlockNumber + 1n;
    const nextBlock = await this.client.getBlock({ blockNumber: nextBlockNumber });

    // 核心安全检查：检测区块链浅层重组 (Chain Reorg)
    if (nextBlock.parentHash.toLowerCase() !== cursor.lastBlockHash.toLowerCase()) {
      await this.handleReorg(cursor.lastBlockNumber);
      return;
    }

    // 批量拉取最多 200 个区块的日志，兼顾实时性与 RPC 配额
    const toBlock = headNumber - nextBlockNumber > 199n ? nextBlockNumber + 199n : headNumber;
    const endBlock = toBlock === nextBlockNumber ? nextBlock : await this.client.getBlock({ blockNumber: toBlock });

    // 1. 扫描通道 A：ZeroholdRouter 合约的 SessionPaid 事件
    const routerLogs = await this.client.getLogs({
      address: this.routerAddress,
      event: SESSION_PAID_EVENT,
      fromBlock: nextBlockNumber,
      toBlock,
    });

    for (const log of routerLogs) {
      if (!log.transactionHash || log.blockNumber === null || !log.blockHash) continue;
      const totalPaid = (log.args.merchantNetAmount ?? 0n) + (log.args.platformFeeAmount ?? 0n);
      await this.recordRouterPayment({
        sessionBytes32: log.args.sessionId!,
        tokenAddress: log.args.token!.toLowerCase(),
        payerAddress: log.args.payer!.toLowerCase(),
        rawAmount: totalPaid,
        txHash: log.transactionHash.toLowerCase(),
        logIndex: log.logIndex ?? 0,
        blockNumber: log.blockNumber,
        blockHash: log.blockHash.toLowerCase(),
      });
    }

    // 2. 扫描通道 B：仅针对当前存在活跃 DIRECT_TRANSFER 订单的白名单代币与商户地址查询
    const activeTargets = await this.getActiveDirectTransferTargets();
    if (activeTargets.tokenAddresses.length > 0 && activeTargets.merchantAddresses.length > 0) {
      const transferLogs = await this.client.getLogs({
        address: activeTargets.tokenAddresses,
        event: ERC20_TRANSFER_EVENT,
        args: { to: activeTargets.merchantAddresses },
        fromBlock: nextBlockNumber,
        toBlock,
      });

      for (const log of transferLogs) {
        if (!log.transactionHash || log.blockNumber === null || !log.blockHash) continue;
        await this.matchDirectTransferPayment({
          tokenAddress: log.address.toLowerCase(),
          recipientAddress: log.args.to!.toLowerCase(),
          payerAddress: log.args.from!.toLowerCase(),
          rawAmount: log.args.value ?? 0n,
          txHash: log.transactionHash.toLowerCase(),
          logIndex: log.logIndex ?? 0,
          blockNumber: log.blockNumber,
          blockHash: log.blockHash.toLowerCase(),
        });
      }
    }

    // 更新区块游标并推进所有待确认订单的确认进度
    await this.db.query(
      `UPDATE chain_cursors
       SET last_block_number = $1, last_block_hash = $2, updated_at = NOW()
       WHERE chain = $3::chain_id`,
      [toBlock.toString(), endBlock.hash.toLowerCase(), this.chainKey],
    );

    await this.promoteConfirmingSessions(headNumber);
  }

  /**
   * 当检测到 parentHash 不连续（发生区块重组 Reorg）时：
   * 向后回退 20 个区块（或安全深度），孤立被回滚区块上的未确认支付记录并重置会话状态。
   */
  private async handleReorg(divergedAtBlock: bigint): Promise<void> {
    const safeRollbackTo = divergedAtBlock > 20n ? divergedAtBlock - 20n : 0n;
    const anchorBlock = await this.client.getBlock({ blockNumber: safeRollbackTo });

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const orphaned = await client.query<{ session_id: string }>(
        `UPDATE onchain_payments
         SET orphaned = TRUE
         WHERE chain = $1::chain_id AND block_number > $2 AND orphaned = FALSE
         RETURNING session_id`,
        [this.chainKey, safeRollbackTo.toString()],
      );

      if (orphaned.rows.length > 0) {
        const sessionIds = [...new Set(orphaned.rows.map((r) => r.session_id))];
        await client.query(
          `UPDATE checkout_sessions
           SET status = 'OPEN', confirmations = 0
           WHERE id = ANY($1::text[]) AND status IN ('DETECTED', 'CONFIRMING')`,
          [sessionIds],
        );
      }

      await client.query(
        `UPDATE chain_cursors
         SET last_block_number = $1, last_block_hash = $2, updated_at = NOW()
         WHERE chain = $3::chain_id`,
        [safeRollbackTo.toString(), anchorBlock.hash.toLowerCase(), this.chainKey],
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  private async getOrInitCursor(headNumber: bigint) {
    const res = await this.db.query<{ last_block_number: string; last_block_hash: string }>(
      `SELECT last_block_number::text, last_block_hash FROM chain_cursors WHERE chain = $1::chain_id`,
      [this.chainKey],
    );
    if (res.rows[0]) {
      return {
        lastBlockNumber: BigInt(res.rows[0].last_block_number),
        lastBlockHash: res.rows[0].last_block_hash,
      };
    }
    const headBlock = await this.client.getBlock({ blockNumber: headNumber });
    await this.db.query(
      `INSERT INTO chain_cursors (chain, last_block_number, last_block_hash)
       VALUES ($1::chain_id, $2, $3)`,
      [this.chainKey, headNumber.toString(), headBlock.hash.toLowerCase()],
    );
    return { lastBlockNumber: headNumber, lastBlockHash: headBlock.hash.toLowerCase() };
  }

  private async getActiveDirectTransferTargets(): Promise<{
    tokenAddresses: Address[];
    merchantAddresses: Address[];
  }> {
    const res = await this.db.query<{ token_address: string; recipient: string }>(
      `SELECT DISTINCT st.token_address, lower(cs.merchant_recipient_address) AS recipient
       FROM checkout_sessions cs
       JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
       WHERE cs.locked_chain = $1::chain_id
         AND cs.rail = 'DIRECT_TRANSFER'
         AND (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING') OR cs.grace_expires_at > NOW())`,
      [this.chainKey],
    );
    return {
      tokenAddresses: [...new Set(res.rows.map((r) => r.token_address as Address))],
      merchantAddresses: [...new Set(res.rows.map((r) => r.recipient as Address))],
    };
  }

  private async recordRouterPayment(p: {
    sessionBytes32: Hex;
    tokenAddress: string;
    payerAddress: string;
    rawAmount: bigint;
    txHash: string;
    logIndex: number;
    blockNumber: bigint;
    blockHash: string;
  }) {
    // 校验官方 Token 地址白名单 + 写入 onchain_payments 幂等表（ON CONFLICT DO NOTHING）
    await this.db.query(
      `WITH matched AS (
         SELECT cs.id
         FROM checkout_sessions cs
         JOIN supported_tokens st ON st.chain = $1::chain_id AND st.symbol = cs.locked_token
         WHERE cs.session_bytes32 = $2
           AND lower(st.token_address) = $3
       )
       INSERT INTO onchain_payments (
         id, session_id, chain, tx_hash, log_index, block_number, block_hash,
         payer_address, token_address, raw_amount, fee_settled_onchain
       )
       SELECT
         concat($1, ':', $4, ':', $5::text),
         matched.id, $1::chain_id, $4, $5, $6, $7, $8, $3, $9::numeric, TRUE
       FROM matched
       ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
      [
        this.chainKey,
        p.sessionBytes32,
        p.tokenAddress,
        p.txHash,
        p.logIndex,
        p.blockNumber.toString(),
        p.blockHash,
        p.payerAddress,
        p.rawAmount.toString(),
      ],
    );
  }

  private async matchDirectTransferPayment(p: {
    tokenAddress: string;
    recipientAddress: string;
    payerAddress: string;
    rawAmount: bigint;
    txHash: string;
    logIndex: number;
    blockNumber: bigint;
    blockHash: string;
  }) {
    // 精确匹配 (chain + 官方 token + 商户收款地址 + 唯一尾数金额 expected_raw_amount)
    await this.db.query(
      `WITH matched AS (
         SELECT cs.id
         FROM checkout_sessions cs
         JOIN supported_tokens st ON st.chain = cs.locked_chain AND st.symbol = cs.locked_token
         WHERE cs.locked_chain = $1::chain_id
           AND lower(st.token_address) = $2
           AND lower(cs.merchant_recipient_address) = $3
           AND cs.rail = 'DIRECT_TRANSFER'
           AND cs.expected_raw_amount = $4::numeric
           AND (cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING') OR cs.grace_expires_at > NOW())
         ORDER BY cs.created_at DESC
         LIMIT 1
       )
       INSERT INTO onchain_payments (
         id, session_id, chain, tx_hash, log_index, block_number, block_hash,
         payer_address, token_address, raw_amount, fee_settled_onchain
       )
       SELECT
         concat($1, ':', $5, ':', $6::text),
         matched.id, $1::chain_id, $5, $6, $7, $8, $9, $2, $4::numeric, FALSE
       FROM matched
       ON CONFLICT (chain, tx_hash, log_index) DO NOTHING`,
      [
        this.chainKey,
        p.tokenAddress,
        p.recipientAddress,
        p.rawAmount.toString(),
        p.txHash,
        p.logIndex,
        p.blockNumber.toString(),
        p.blockHash,
        p.payerAddress,
      ],
    );
  }

  private async promoteConfirmingSessions(headNumber: bigint) {
    // 计算每笔有效链上交易的确认数；达到 requiredConfirmations 后原子结算订单并扣减通道 B Credit（若适用）
    await this.db.query(
      `UPDATE checkout_sessions cs
       SET confirmations = LEAST(999, GREATEST(0, ($1::bigint - sub.max_block + 1)::int)),
           paid_raw_amount = sub.total_paid,
           status = CASE
             WHEN sub.total_paid >= cs.expected_raw_amount
                  AND ($1::bigint - sub.max_block + 1) >= $2::bigint THEN 'PAID'::session_status
             WHEN sub.total_paid < cs.expected_raw_amount
                  AND ($1::bigint - sub.max_block + 1) >= $2::bigint THEN 'UNDERPAID'::session_status
             ELSE 'CONFIRMING'::session_status
           END,
           paid_at = CASE
             WHEN sub.total_paid >= cs.expected_raw_amount
                  AND ($1::bigint - sub.max_block + 1) >= $2::bigint THEN COALESCE(cs.paid_at, NOW())
             ELSE cs.paid_at
           END
       FROM (
         SELECT session_id, SUM(raw_amount) AS total_paid, MAX(block_number) AS max_block
         FROM onchain_payments
         WHERE chain = $3::chain_id AND orphaned = FALSE
         GROUP BY session_id
       ) sub
       WHERE cs.id = sub.session_id
         AND cs.status IN ('OPEN', 'DETECTED', 'CONFIRMING')`,
      [headNumber.toString(), this.requiredConfirmations.toString(), this.chainKey],
    );
  }
}
```

---

### 7.4 非托管商业变现：链上直扣 + 预充算力池（Credit Tank）双轨计费

这是让平台**既不碰商户一分钱资金池，又 100% 收得到手续费**的精妙闭环：

- **通道 A（Web3 钱包一键付）**：`ZeroholdRouter` 或 Solana 原子交易已经在链上把 `0.4%` 直接分进了平台冷钱包，`fee_settled_onchain = true`，**完全不消耗商户 Credit**，即使商户 Credit 为 `0` 也永不停机！
- **通道 B（交易所提币直转）**：买家把 100% 金额直接打进了商户自己的钱包。订单变为 `PAID` 时，事务内自动从 `merchants.credit_balance_micro_usd` 扣减 `0.4%`（如 \$149 订单仅扣 `\$0.596`）；
  - 新注册商户默认赠送 **\$5 免费 Credit**（足够免费跑 **\$1,250 真实流水**，零门槛获客！）；
  - 当 Credit 低于 \$2 时发送余额预警邮件/Webhook；商户在后台用自己的钱包一键通过 `ZeroholdRouter` 充值 \$20 / \$100 Credit 秒恢复通道 B。

---

### 7.5 对齐 Stripe 规范的 Webhook 签名投递与指数退避引擎

```typescript
// packages/sdk-node/src/webhook-signature.ts
import crypto from "node:crypto";

export function signZeroholdWebhook(payload: string, secret: string, timestampUnix = Math.floor(Date.now() / 1000)) {
  const signedPayload = `${timestampUnix}.${payload}`;
  const v1 = crypto.createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  return `t=${timestampUnix},v1=${v1}`;
}

export function verifyZeroholdWebhook(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((pair) => {
      const [k, v] = pair.split("=");
      return [k?.trim(), v?.trim()];
    }),
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isFinite(timestamp) || !signature) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) return false;

  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  const a = Buffer.from(signature, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

**BullMQ 指数退避策略**：`attempts: 8`，延迟序列 `10s → 1m → 5m → 30m → 2h → 6h → 12h → 24h`；每次携带唯一幂等 `event.id`（`evt_live_xxx`），商户返回 `2xx` 即标记投递成功，控制台支持一键重放（Replay）。

---

## 8. 安全红线与风控设计

1. **假币零元购免疫**：Indexer 只信任服务端 `supported_tokens` 表硬编码的官方 USDC / USDT 合约地址，任何同名山寨 ERC-20 / SPL Token 的事件直接丢弃。
2. **报价签名密钥最小权限隔离**：后端持有的 `QUOTE_SIGNER_PRIVATE_KEY` 仅能签发“某笔订单允许通过合约向该商户已绑定地址付款”，**没有任何动用链上资产的权限**；平台收手续费的 `feeRecipient` 直接设为离线硬件冷钱包（Ledger / Safe）。
3. **商户收款地址防篡改锁**：商户在控制台首次设置或修改 `merchant_wallets.address` 时，强制校验 **TOTP 动态口令（Google Authenticator）+ 邮箱确认并触发 24 小时安全通知**，防止商户账号密码外泄被黑客偷换收款地址。
4. **免费链上 OFAC 制裁筛查**：在生成报价前调用一次 Chainalysis 免费链上预言机 `SanctionsList.isSanctioned(payerAddress)`（只读 `eth_call`，耗时 `< 30ms`，0 费用），拒绝受国际制裁的黑客地址交互，既不侵犯普通用户隐私（零 KYC），又保护商户钱包不被黑钱污染。

---

## 9. 八周分阶段工程推进计划（含里程碑验收标准）

### Phase 1（第 1–2 周）：核心协议与 Acme Cloud 内部首单闭环（吃自家狗粮）
- **研发交付**：
  - 完成 `ZeroholdRouter.sol` 编写与 Foundry 100% 分支覆盖测试（含 Fuzz 模糊测试与 Permit 抢跑模拟测试），部署至 **Base** 与 **Arbitrum** 主网并在 Basescan / Arbiscan 开源验证（Verify Contract）。
  - 完成 `core-ledger`（`BigInt` 尾数分配器 + EIP-712 签名器）与 `EvmChainIndexer`（双 RPC + Reorg 回滚）。
  - 在 **Acme Cloud** 套餐页（`/app/billing`）率先上线作为第三个支付渠道（`Pay with USDC / USDT`），打通 `pro`（\$149）与 `scale`（\$599）真实链上购买自动开通权益。
- **验收指标**：在 Base 主网用 \$1 真实 USDC 跑通“连接钱包 → 单步 Permit 原子分账 → 6 秒确认 → 自动激活套餐”以及“币安提币尾数直转 → 自动核销”全链路。

### Phase 2（第 3–4 周）：Solana 扩展 + 多租户免审 SaaS 控制台独立化
- **研发交付**：
  - 上线 **Solana USDC / USDT** 免合约原子分账与 `referencePubkey` 秒级确认模块。
  - 上线独立多租户商户后台（`apps/web-dashboard`）：邮箱/GitHub 登录 → 填钱包地址 + 绑 2FA → 秒拿 `pk_live_` / `sk_live_` API Key → 自助充值 Credit Tank → CSV 财务对账单导出。
  - 发布 `@zerohold/sdk` 至 npm，提供 Next.js App Router / Express / Python FastAPI 三套 15 行极简接入模板。
- **验收指标**：外部开发者从注册账号到在测试环境跑通第一笔 Webhook 回调总耗时 **< 5 分钟**，全程 0 人工审核。

### Phase 3（第 5–6 周）：转化率倍增器 —— 跨链无感支付与非托管自动续费订阅
- **研发交付**：
  - **跨链闪付（Any-Chain to Merchant USDC）**：收银台前端接入非托管跨链聚合路由（Relay / Across / Jupiter），买家手里只有主网 ETH 或 Solana USDT，商户只想在 Base 收干净的 USDC——买家一键签名，跨链路由自动兑成 Base USDC 打入 `ZeroholdRouter`。
  - **非托管 SaaS 周期订阅（`Permit2` / `EIP-7702` 限额代扣）**：买家首次订阅时签署带**单月最高扣款上限（`maxAmountPerPeriod`）与周期锁**的链上授权，到期由平台 Relayer 触发合约直转商户钱包（买家可随时在链上一键撤销授权，余额不足前 3 天自动发邮件提醒充值）。
- **验收指标**：跨链支付到账耗时 `< 15 秒`；月度 SaaS 订阅次月自动续费成功率显著超越传统“发邮件催手动转账”模式。

### Phase 4（第 7–8 周）：差异化护城河 —— AI Agent 原生 `HTTP 402 (x402)` 微支付网关
- **研发交付**：
  - 推出针对 AI API 与 MCP Server 开发者的 **3 行代码按次计费中间件** `withZerohold402({ priceUsd: 0.005 })`：
    - 当外部 AI Agent 调用接口未带支付凭证时，返回标准 `HTTP 402 Payment Required` 及链上微支付挑战头；
    - Agent 钱包自动在 Base / Solana 完成 \$0.005 原子付款并携带签名重试，毫秒级放行接口。
- **验收指标**：吃下传统信用卡（每笔固定手续费 \$0.30）完全无法涉足的 **AI Agent 按次微交易增量市场**，形成真正的品牌技术壁垒。
