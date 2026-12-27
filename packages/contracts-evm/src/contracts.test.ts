import { describe, expect, it } from "vitest";
import { createCustomCommon, Hardfork, Mainnet } from "@ethereumjs/common";
import { createVM } from "@ethereumjs/vm";
import { createAddressFromString, hexToBytes, bytesToHex, Account } from "@ethereumjs/util";
import {
  decodeErrorResult,
  decodeFunctionResult,
  encodeDeployData,
  encodeFunctionData,
  keccak256,
  parseSignature,
  toBytes,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { compileZeroholdContracts } from "./compile.js";

const CHAIN_ID = 8453n; // Base chainId

const SIGNER_PK: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const BUYER_PK: Hex = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ATTACKER_PK: Hex = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
const OPEN_KEEPER_PK: Hex = "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6";

const signerAccount = privateKeyToAccount(SIGNER_PK);
const buyerAccount = privateKeyToAccount(BUYER_PK);
const attackerAccount = privateKeyToAccount(ATTACKER_PK);
const openKeeperAccount = privateKeyToAccount(OPEN_KEEPER_PK);

const MERCHANT_ADDR: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const FEE_WALLET_ADDR: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

async function createBaseEvm() {
  const common = createCustomCommon({ chainId: Number(CHAIN_ID) }, Mainnet, { hardfork: Hardfork.Cancun });
  const vm = await createVM({ common });

  for (const addr of [
    buyerAccount.address,
    attackerAccount.address,
    openKeeperAccount.address,
    signerAccount.address,
    MERCHANT_ADDR,
    FEE_WALLET_ADDR,
  ]) {
    const ethAddr = createAddressFromString(addr);
    await vm.stateManager.putAccount(ethAddr, new Account(0n, 10n ** 20n));
  }

  let currentTimestamp = 1_750_000_000n;

  async function deploy(
    abi: Abi,
    bytecode: Hex,
    args: unknown[] = [],
    caller: Address = signerAccount.address,
  ): Promise<Address> {
    const deployData = encodeDeployData({ abi, bytecode, args });
    const callerAddr = createAddressFromString(caller);
    const callerAcc = (await vm.stateManager.getAccount(callerAddr)) ?? new Account();
    const res = await vm.evm.runCall({
      caller: callerAddr,
      origin: callerAddr,
      data: hexToBytes(deployData),
      gasLimit: 10_000_000n,
      block: {
        header: {
          timestamp: currentTimestamp,
          number: 100n,
          coinbase: createAddressFromString("0x0000000000000000000000000000000000000001"),
          gasLimit: 30_000_000n,
          baseFeePerGas: 1n,
          prevRandao: new Uint8Array(32),
        },
      } as never,
    });
    callerAcc.nonce += 1n;
    await vm.stateManager.putAccount(callerAddr, callerAcc);
    if (res.execResult.exceptionError || !res.createdAddress) {
      throw new Error(`Deploy failed: ${res.execResult.exceptionError?.error}`);
    }
    return res.createdAddress.toString() as Address;
  }

  async function call(
    to: Address,
    abi: Abi,
    functionName: string,
    args: unknown[] = [],
    caller: Address = buyerAccount.address,
  ) {
    const calldata = encodeFunctionData({ abi, functionName, args });
    const callerAddr = createAddressFromString(caller);
    const toAddr = createAddressFromString(to);
    const res = await vm.evm.runCall({
      caller: callerAddr,
      origin: callerAddr,
      to: toAddr,
      data: hexToBytes(calldata),
      gasLimit: 5_000_000n,
      block: {
        header: {
          timestamp: currentTimestamp,
          number: 101n,
          coinbase: createAddressFromString("0x0000000000000000000000000000000000000001"),
          gasLimit: 30_000_000n,
          baseFeePerGas: 1n,
          prevRandao: new Uint8Array(32),
        },
      } as never,
    });

    if (res.execResult.exceptionError) {
      const returnHex = bytesToHex(res.execResult.returnValue) as Hex;
      let decodedError = res.execResult.exceptionError.error;
      if (returnHex && returnHex !== "0x") {
        try {
          const errParsed = decodeErrorResult({ abi, data: returnHex });
          decodedError = errParsed.errorName;
        } catch {
          decodedError = returnHex;
        }
      }
      const err = new Error(`EVM Revert: ${decodedError}`);
      (err as { errorName?: string }).errorName = decodedError;
      throw err;
    }

    const returnHex = bytesToHex(res.execResult.returnValue) as Hex;
    const decoded =
      returnHex && returnHex !== "0x"
        ? decodeFunctionResult({ abi, functionName, data: returnHex })
        : undefined;
    return { decoded, logs: res.execResult.logs ?? [] };
  }

  async function getNativeBalance(addr: Address): Promise<bigint> {
    const acc = await vm.stateManager.getAccount(createAddressFromString(addr));
    return acc?.balance ?? 0n;
  }

  function setTimestamp(ts: bigint) {
    currentTimestamp = ts;
  }

  function getTimestamp() {
    return currentTimestamp;
  }

  return { vm, deploy, call, getNativeBalance, setTimestamp, getTimestamp };
}

const ORDER_QUOTE_TYPES = {
  OrderQuote: [
    { name: "sessionId", type: "bytes32" },
    { name: "merchant", type: "address" },
    { name: "token", type: "address" },
    { name: "totalAmount", type: "uint256" },
    { name: "feeAmount", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

const SUBSCRIPTION_MANDATE_TYPES = {
  SubscriptionMandate: [
    { name: "subscriber", type: "address" },
    { name: "merchant", type: "address" },
    { name: "token", type: "address" },
    { name: "maxAmountPerPeriod", type: "uint256" },
    { name: "periodSeconds", type: "uint256" },
    { name: "startTimestamp", type: "uint256" },
    { name: "expiryTimestamp", type: "uint256" },
    { name: "feeBps", type: "uint256" },
    { name: "feeRecipient", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

describe("ZeroholdRouter.sol & ZeroholdSubscriptionRouter.sol real EVM bytecode execution", () => {
  const artifacts = compileZeroholdContracts();
  const routerArtifact = artifacts["ZeroholdRouter"]!;
  const subRouterArtifact = artifacts["ZeroholdSubscriptionRouter"]!;
  const usdcArtifact = artifacts["MockUSDCWithPermit"]!;
  const taxArtifact = artifacts["MockDeflationaryToken"]!;
  const oracleArtifact = artifacts["MockSanctionsOracle"]!;

  it("enforces SAAS_DIRECT (0-fee) & PROTOCOL_SPLIT settlement, EIP-2612 Permit, and Mempool Front-Run Immunity", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;

    //Verify zero admin/upgrade functions exist on router ABI
    const fnNames = (routerAbi as Array<{ type: string; name?: string }>)
      .filter((x) => x.type === "function")
      .map((x) => x.name ?? "");
    expect(fnNames).not.toContain("owner");
    expect(fnNames).not.toContain("transferOwnership");
    expect(fnNames).not.toContain("pause");

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
      zeroAddress,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 1_000_000_000n]);

    // 1. SAAS_DIRECT default mode: feeAmount = 0n -> 100% direct Payer -> Merchant
    const directQuote = {
      sessionId: keccak256(toBytes("zh_cs_live_saas_direct_01")),
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount: 100_000_000n,
      feeAmount: 0n,
      deadline: evm.getTimestamp() + 1800n,
    };
    const directSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: directQuote,
    });
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 100_000_000n], buyerAccount.address);
    await evm.call(routerAddr, routerAbi, "payOrder", [directQuote, directSig], buyerAccount.address);

    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded).toBe(100_000_000n);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [FEE_WALLET_ADDR])).decoded).toBe(0n);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [routerAddr])).decoded).toBe(0n);

    // 2. PROTOCOL_SPLIT opt-in mode (0.40% = 40 bps <= 100 MAX_FEE_BPS) WITH Mempool Permit Front-Run!
    const sessionId = keccak256(toBytes("zh_cs_live_permit_frontrun_01"));
    const totalAmount = 149_000_000n;
    const feeAmount = 596_000n;
    const deadline = evm.getTimestamp() + 1800n;

    const quote = {
      sessionId,
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount,
      feeAmount,
      deadline,
    };

    const quoteSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: quote,
    });

    const permitSigHex = await buyerAccount.signTypedData({
      domain: { name: "USD Coin", version: "1", chainId: Number(CHAIN_ID), verifyingContract: usdcAddr },
      types: {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Permit",
      message: {
        owner: buyerAccount.address,
        spender: routerAddr,
        value: totalAmount,
        nonce: 0n,
        deadline,
      },
    });
    const parsedPermit = parseSignature(permitSigHex);
    const permitInput = {
      deadline,
      v: Number(parsedPermit.v ?? (parsedPermit.yParity === 0 ? 27 : 28)),
      r: parsedPermit.r,
      s: parsedPermit.s,
    };

    // MEMPOOL FRONT-RUN: Attacker broadcasts permit ahead of user
    await evm.call(
      usdcAddr,
      usdcAbi,
      "permit",
      [
        buyerAccount.address,
        routerAddr,
        totalAmount,
        permitInput.deadline,
        permitInput.v,
        permitInput.r,
        permitInput.s,
      ],
      attackerAccount.address,
    );

    await evm.call(
      routerAddr,
      routerAbi,
      "payOrderWithPermit",
      [quote, quoteSig, permitInput],
      buyerAccount.address,
    );

    const routerBalance = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [routerAddr])).decoded as bigint;
    const merchantBalance = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded as bigint;
    const feeBalance = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [FEE_WALLET_ADDR])).decoded as bigint;

    expect(routerBalance).toBe(0n);
    expect(await evm.getNativeBalance(routerAddr)).toBe(0n);
    expect(merchantBalance).toBe(248_404_000n); // 100M + 148.404M
    expect(feeBalance).toBe(596_000n);

    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [quote, quoteSig], buyerAccount.address),
    ).rejects.toThrow("SessionAlreadySettled");
  });

  it("rejects fee > 1.00% (MAX_FEE_BPS = 100), sanctioned addresses via on-chain oracle, expired quotes, and deflationary tokens", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;
    const taxAbi = taxArtifact.abi as Abi;
    const oracleAbi = oracleArtifact.abi as Abi;

    const oracleAddr = await evm.deploy(oracleAbi, oracleArtifact.bytecode, []);
    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
      oracleAddr,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);
    const taxAddr = await evm.deploy(taxAbi, taxArtifact.bytecode, []);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 500_000_000n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 500_000_000n], buyerAccount.address);

    await evm.call(taxAddr, taxAbi, "mint", [buyerAccount.address, 500_000_000n]);
    await evm.call(taxAddr, taxAbi, "approve", [routerAddr, 500_000_000n], buyerAccount.address);

    const deadline = evm.getTimestamp() + 1800n;

    // 1. 1.50% fee (150 bps > 100 MAX_FEE_BPS) MUST revert with FeeExceedsProtocolCap
    const abusiveQuote = {
      sessionId: keccak256(toBytes("zh_cs_abusive_fee")),
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount: 100_000_000n,
      feeAmount: 1_500_000n,
      deadline,
    };
    const abusiveSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: abusiveQuote,
    });
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [abusiveQuote, abusiveSig], buyerAccount.address),
    ).rejects.toThrow("FeeExceedsProtocolCap");

    // 2. On-chain sanctions oracle revert when payer is flagged
    const validQuote = {
      sessionId: keccak256(toBytes("zh_cs_sanctioned_check")),
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount: 50_000_000n,
      feeAmount: 0n,
      deadline,
    };
    const validSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: validQuote,
    });
    await evm.call(oracleAbi ? oracleAddr : zeroAddress, oracleAbi, "setSanctioned", [buyerAccount.address, true]);
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [validQuote, validSig], buyerAccount.address),
    ).rejects.toThrow("SanctionedAddress");
    await evm.call(oracleAddr, oracleAbi, "setSanctioned", [buyerAccount.address, false]);

    // 3. Deflationary tax token MUST revert with DeflationaryTokenUnsupported
    const taxQuote = {
      sessionId: keccak256(toBytes("zh_cs_tax_token")),
      merchant: MERCHANT_ADDR,
      token: taxAddr,
      totalAmount: 100_000_000n,
      feeAmount: 0n,
      deadline,
    };
    const taxSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: taxQuote,
    });
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [taxQuote, taxSig], buyerAccount.address),
    ).rejects.toThrow("DeflationaryTokenUnsupported");

    // 4. Expired quote MUST revert with QuoteExpired
    evm.setTimestamp(deadline + 1n);
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [validQuote, validSig], buyerAccount.address),
    ).rejects.toThrow("QuoteExpired");
  });

  it("executes permissionless open-keeper ZeroholdSubscriptionRouter charges, sanctions checks, single revokeMandate & cancelAllMandates", async () => {
    const evm = await createBaseEvm();
    const subAbi = subRouterArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;
    const oracleAbi = oracleArtifact.abi as Abi;

    // Verify zero privileged relayer / owner roles exist on subscription router ABI
    const subEntries = (subAbi as Array<{ type: string; name?: string }>).map((x) => x.name ?? "");
    expect(subEntries).not.toContain("relayerSigner");
    expect(subEntries).not.toContain("onlyRelayer");
    expect(subEntries).not.toContain("UnauthorizedCaller");
    expect(subEntries).not.toContain("owner");

    const oracleAddr = await evm.deploy(oracleAbi, oracleArtifact.bytecode, []);
    const subRouterAddr = await evm.deploy(subAbi, subRouterArtifact.bytecode, [oracleAddr]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 800_000_000n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [subRouterAddr, 800_000_000n], buyerAccount.address);

    // SAAS_DIRECT subscription mandate (feeBps = 0, feeRecipient = zeroAddress)
    const mandate = {
      subscriber: buyerAccount.address,
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      maxAmountPerPeriod: 149_000_000n,
      periodSeconds: 2_592_000n, // 30 days
      startTimestamp: evm.getTimestamp(),
      expiryTimestamp: evm.getTimestamp() + 365n * 86_400n,
      feeBps: 0n,
      feeRecipient: zeroAddress,
      nonce: 0n,
    };

    const subSig = await buyerAccount.signTypedData({
      domain: {
        name: "ZeroholdSubscriptionRouter",
        version: "1",
        chainId: Number(CHAIN_ID),
        verifyingContract: subRouterAddr,
      },
      types: SUBSCRIPTION_MANDATE_TYPES,
      primaryType: "SubscriptionMandate",
      message: mandate,
    });

    const mandateHash = (
      await evm.call(subRouterAddr, subAbi, "hashMandate", [mandate])
    ).decoded as Hex;

    // 1. Permissionless Open-Keeper: unprivileged third-party keeper triggers Month 1 charge!
    await evm.call(
      subRouterAddr,
      subAbi,
      "executeSubscriptionCharge",
      [mandate, subSig, 149_000_000n],
      openKeeperAccount.address,
    );

    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [subRouterAddr])).decoded).toBe(0n);
    expect(await evm.getNativeBalance(subRouterAddr)).toBe(0n);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded).toBe(149_000_000n);

    // 2. Double charge inside same 30-day window reverts with PeriodNotElapsed
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [mandate, subSig, 149_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("PeriodNotElapsed");

    // 3. Advance 30 days -> third-party attacker attempts revokeMandate -> does NOT affect subscriber!
    evm.setTimestamp(evm.getTimestamp() + 2_592_001n);
    await evm.call(subRouterAddr, subAbi, "revokeMandate", [mandateHash], attackerAccount.address);

    // Sanctioned subscriber check via oracle reverts with SanctionedAddress
    await evm.call(oracleAddr, oracleAbi, "setSanctioned", [buyerAccount.address, true]);
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [mandate, subSig, 149_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("SanctionedAddress");
    await evm.call(oracleAddr, oracleAbi, "setSanctioned", [buyerAccount.address, false]);

    // Month 2 charge succeeds via merchant self-execution
    await evm.call(
      subRouterAddr,
      subAbi,
      "executeSubscriptionCharge",
      [mandate, subSig, 149_000_000n],
      MERCHANT_ADDR,
    );

    // 4. Advance 30 days -> Subscriber calls revokeMandate(mandateHash) -> reverts with MandateIsRevoked
    evm.setTimestamp(evm.getTimestamp() + 2_592_001n);
    await evm.call(subRouterAddr, subAbi, "revokeMandate", [mandateHash], buyerAccount.address);
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [mandate, subSig, 149_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("MandateIsRevoked");

    // 5. Subscriber signs a new mandate (nonce = 0) then calls cancelAllMandates() -> reverts with MandateNonceInvalidated
    const mandate2 = { ...mandate, maxAmountPerPeriod: 49_000_000n };
    const subSig2 = await buyerAccount.signTypedData({
      domain: {
        name: "ZeroholdSubscriptionRouter",
        version: "1",
        chainId: Number(CHAIN_ID),
        verifyingContract: subRouterAddr,
      },
      types: SUBSCRIPTION_MANDATE_TYPES,
      primaryType: "SubscriptionMandate",
      message: mandate2,
    });
    await evm.call(subRouterAddr, subAbi, "cancelAllMandates", [], buyerAccount.address);
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [mandate2, subSig2, 49_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("MandateNonceInvalidated");
  });

  it("passes 30-iteration Zero-Custody Fuzz Invariant (token == 0 and ETH == 0) across single-pay & open-keeper subscription routers", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const subAbi = subRouterArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
      zeroAddress,
    ]);
    const subRouterAddr = await evm.deploy(subAbi, subRouterArtifact.bytecode, [zeroAddress]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 10n ** 18n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 10n ** 18n], buyerAccount.address);
    await evm.call(usdcAddr, usdcAbi, "approve", [subRouterAddr, 10n ** 18n], buyerAccount.address);

    let expectedMerchantTotal = 0n;
    let expectedFeeTotal = 0n;

    for (let i = 1; i <= 30; i++) {
      const amount = BigInt((i * 7919) % 50_000_000 + 10_000);
      // Fuzz feeBps in [0..100], with odd iterations testing SAAS_DIRECT (0 bps)
      const feeBps = i % 2 === 1 ? 0n : BigInt((i * 19) % 101);
      const fee = (amount * feeBps) / 10_000n;
      const deadline = evm.getTimestamp() + 3600n;

      if (i % 3 === 0) {
        const subMandate = {
          subscriber: buyerAccount.address,
          merchant: MERCHANT_ADDR,
          token: usdcAddr,
          maxAmountPerPeriod: amount,
          periodSeconds: 3600n,
          startTimestamp: evm.getTimestamp(),
          expiryTimestamp: deadline,
          feeBps,
          feeRecipient: feeBps > 0n ? FEE_WALLET_ADDR : zeroAddress,
          nonce: BigInt(i),
        };
        const subSig = await buyerAccount.signTypedData({
          domain: {
            name: "ZeroholdSubscriptionRouter",
            version: "1",
            chainId: Number(CHAIN_ID),
            verifyingContract: subRouterAddr,
          },
          types: SUBSCRIPTION_MANDATE_TYPES,
          primaryType: "SubscriptionMandate",
          message: subMandate,
        });
        await evm.call(
          subRouterAddr,
          subAbi,
          "executeSubscriptionCharge",
          [subMandate, subSig, amount],
          openKeeperAccount.address,
        );
      } else {
        const quote = {
          sessionId: keccak256(toBytes(`zh_cs_fuzz_${i}`)),
          merchant: MERCHANT_ADDR,
          token: usdcAddr,
          totalAmount: amount,
          feeAmount: fee,
          deadline,
        };
        const sig = await signerAccount.signTypedData({
          domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
          types: ORDER_QUOTE_TYPES,
          primaryType: "OrderQuote",
          message: quote,
        });
        await evm.call(routerAddr, routerAbi, "payOrder", [quote, sig], buyerAccount.address);
      }

      expectedMerchantTotal += amount - fee;
      expectedFeeTotal += fee;

      expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [routerAddr])).decoded).toBe(0n);
      expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [subRouterAddr])).decoded).toBe(0n);
      expect(await evm.getNativeBalance(routerAddr)).toBe(0n);
      expect(await evm.getNativeBalance(subRouterAddr)).toBe(0n);
    }

    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded).toBe(expectedMerchantTotal);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [FEE_WALLET_ADDR])).decoded).toBe(expectedFeeTotal);
  });

  it("supports ERC-1271 Smart Accounts (Safe Multisig / Passkey Wallets) and executeBatchSubscriptionCharges with 0 custody", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const subAbi = subRouterArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;
    const smartWalletArtifact = artifacts["MockERC1271SmartWallet"]!;
    const smartWalletAbi = smartWalletArtifact.abi as Abi;

    // Deploy an ERC-1271 Smart Account for enterprise treasury subscriber AND an ERC-1271 HSM threshold quote signer
    const smartSubscriberAddr = await evm.deploy(smartWalletAbi, smartWalletArtifact.bytecode, [
      buyerAccount.address,
    ]);
    const smartQuoteSignerAddr = await evm.deploy(smartWalletAbi, smartWalletArtifact.bytecode, [
      signerAccount.address,
    ]);

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      smartQuoteSignerAddr,
      FEE_WALLET_ADDR,
      zeroAddress,
    ]);
    const subRouterAddr = await evm.deploy(subAbi, subRouterArtifact.bytecode, [zeroAddress]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    // 1. Verify ERC-1271 threshold quoteSigner works on ZeroholdRouter
    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 200_000_000n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 200_000_000n], buyerAccount.address);
    const quote = {
      sessionId: keccak256(toBytes("zh_cs_erc1271_quote_signer_01")),
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount: 50_000_000n,
      feeAmount: 0n,
      deadline: evm.getTimestamp() + 1800n,
    };
    const quoteSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
      types: ORDER_QUOTE_TYPES,
      primaryType: "OrderQuote",
      message: quote,
    });
    await evm.call(routerAddr, routerAbi, "payOrder", [quote, quoteSig], buyerAccount.address);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded).toBe(50_000_000n);

    // 2. Verify ERC-1271 Smart Account subscriber + EOA subscriber cleared together via executeBatchSubscriptionCharges
    await evm.call(usdcAddr, usdcAbi, "mint", [smartSubscriberAddr, 500_000_000n]);
    await evm.call(
      smartSubscriberAddr,
      smartWalletAbi,
      "approveToken",
      [usdcAddr, subRouterAddr, 500_000_000n],
      buyerAccount.address,
    );
    await evm.call(usdcAddr, usdcAbi, "approve", [subRouterAddr, 150_000_000n], buyerAccount.address);

    const smartMandate = {
      subscriber: smartSubscriberAddr,
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      maxAmountPerPeriod: 250_000_000n,
      periodSeconds: 2_592_000n,
      startTimestamp: evm.getTimestamp(),
      expiryTimestamp: evm.getTimestamp() + 365n * 86_400n,
      feeBps: 25n, // 0.25% enterprise clearing split
      feeRecipient: FEE_WALLET_ADDR,
      nonce: 0n,
    };
    const eoaMandate = {
      subscriber: buyerAccount.address,
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      maxAmountPerPeriod: 100_000_000n,
      periodSeconds: 2_592_000n,
      startTimestamp: evm.getTimestamp(),
      expiryTimestamp: evm.getTimestamp() + 365n * 86_400n,
      feeBps: 0n,
      feeRecipient: zeroAddress,
      nonce: 0n,
    };

    const domain = {
      name: "ZeroholdSubscriptionRouter",
      version: "1",
      chainId: Number(CHAIN_ID),
      verifyingContract: subRouterAddr,
    };
    const smartSig = await buyerAccount.signTypedData({
      domain,
      types: SUBSCRIPTION_MANDATE_TYPES,
      primaryType: "SubscriptionMandate",
      message: smartMandate,
    });
    const eoaSig = await buyerAccount.signTypedData({
      domain,
      types: SUBSCRIPTION_MANDATE_TYPES,
      primaryType: "SubscriptionMandate",
      message: eoaMandate,
    });

    // Attacker forged signature on Smart Wallet MUST revert with InvalidSubscriberSignature
    const forgedSig = await attackerAccount.signTypedData({
      domain,
      types: SUBSCRIPTION_MANDATE_TYPES,
      primaryType: "SubscriptionMandate",
      message: smartMandate,
    });
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [smartMandate, forgedSig, 200_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("InvalidSubscriberSignature");

    // Batch open-keeper settles both ERC-1271 Smart Wallet mandate ($200) and EOA mandate ($100) atomically!
    await evm.call(
      subRouterAddr,
      subAbi,
      "executeBatchSubscriptionCharges",
      [
        [smartMandate, eoaMandate],
        [smartSig, eoaSig],
        [200_000_000n, 100_000_000n],
      ],
      openKeeperAccount.address,
    );

    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [subRouterAddr])).decoded).toBe(0n);
    // 50M + (200M - 0.5M fee) + 100M = 349.5M
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded).toBe(349_500_000n);
    expect((await evm.call(usdcAddr, usdcAbi, "balanceOf", [FEE_WALLET_ADDR])).decoded).toBe(500_000n);

    // Smart Wallet can unilaterally revoke its own mandate on-chain via callTarget
    evm.setTimestamp(evm.getTimestamp() + 2_592_001n);
    const smartMandateHash = (
      await evm.call(subRouterAddr, subAbi, "hashMandate", [smartMandate])
    ).decoded as Hex;
    const revokeData = encodeFunctionData({
      abi: subAbi,
      functionName: "revokeMandate",
      args: [smartMandateHash],
    });
    await evm.call(
      smartSubscriberAddr,
      smartWalletAbi,
      "callTarget",
      [subRouterAddr, revokeData],
      buyerAccount.address,
    );
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "executeSubscriptionCharge",
        [smartMandate, smartSig, 200_000_000n],
        openKeeperAccount.address,
      ),
    ).rejects.toThrow("MandateIsRevoked");
  });
});
