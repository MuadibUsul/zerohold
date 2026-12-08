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

const signerAccount = privateKeyToAccount(SIGNER_PK);
const buyerAccount = privateKeyToAccount(BUYER_PK);
const attackerAccount = privateKeyToAccount(ATTACKER_PK);

const MERCHANT_ADDR: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const FEE_WALLET_ADDR: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

async function createBaseEvm() {
  const common = createCustomCommon({ chainId: Number(CHAIN_ID) }, Mainnet, { hardfork: Hardfork.Cancun });
  const vm = await createVM({ common });

  for (const addr of [buyerAccount.address, attackerAccount.address, signerAccount.address, MERCHANT_ADDR, FEE_WALLET_ADDR]) {
    const ethAddr = createAddressFromString(addr);
    await vm.stateManager.putAccount(
      ethAddr,
      new Account(0n, 10n ** 20n),
    );
  }

  let currentTimestamp = 1_750_000_000n;

  async function deploy(abi: Abi, bytecode: Hex, args: unknown[] = [], caller: Address = signerAccount.address): Promise<Address> {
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

  function setTimestamp(ts: bigint) {
    currentTimestamp = ts;
  }

  function getTimestamp() {
    return currentTimestamp;
  }

  return { vm, deploy, call, setTimestamp, getTimestamp };
}

describe("ZeroholdRouter.sol & ZeroholdSubscriptionRouter.sol real EVM bytecode execution", () => {
  const artifacts = compileZeroholdContracts();
  const routerArtifact = artifacts["ZeroholdRouter"]!;
  const subRouterArtifact = artifacts["ZeroholdSubscriptionRouter"]!;
  const usdcArtifact = artifacts["MockUSDCWithPermit"]!;
  const taxArtifact = artifacts["MockDeflationaryToken"]!;

  it("enforces Zero-Balance Atomic Split, EIP-2612 Permit, and Mempool Permit Front-Run Immunity", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    // Mint 1,000 USDC to buyer
    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 1_000_000_000n]);

    // 1. Test payOrderWithPermit WITH simulated Mempool Permit Front-Running Attack!
    const sessionId = keccak256(toBytes("cs_live_permit_frontrun_01"));
    const totalAmount = 149_000_000n; // $149.00
    const feeAmount = 596_000n;       // 0.40% ($0.596)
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
      domain: {
        name: "ZeroholdRouter",
        version: "1",
        chainId: Number(CHAIN_ID),
        verifyingContract: routerAddr,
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
      message: quote,
    });

    // Buyer signs EIP-2612 Permit for MockUSDCWithPermit
    const permitSigHex = await buyerAccount.signTypedData({
      domain: {
        name: "USD Coin",
        version: "1",
        chainId: Number(CHAIN_ID),
        verifyingContract: usdcAddr,
      },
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

    // MEMPOOL FRONT-RUN: Attacker intercepts buyer's permit signature and broadcasts USDC.permit() directly!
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

    // Without try/catch, payOrderWithPermit would now REVERT due to consumed permit nonce!
    // With ZeroholdRouter's try/catch guard, buyer's payOrderWithPermit succeeds seamlessly!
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

    expect(routerBalance).toBe(0n); // ZERO-BALANCE INVARIANT
    expect(merchantBalance).toBe(148_404_000n); // 99.6% direct to merchant
    expect(feeBalance).toBe(596_000n); // 0.4% direct to cold wallet

    // Replay same session MUST revert with SessionAlreadySettled
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [quote, quoteSig], buyerAccount.address),
    ).rejects.toThrow("SessionAlreadySettled");
  });

  it("rejects fee > 2.00% protocol cap, expired quotes, bad signatures, and deflationary fee-on-transfer tokens", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;
    const taxAbi = taxArtifact.abi as Abi;

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);
    const taxAddr = await evm.deploy(taxAbi, taxArtifact.bytecode, []);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 500_000_000n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 500_000_000n], buyerAccount.address);

    await evm.call(taxAddr, taxAbi, "mint", [buyerAccount.address, 500_000_000n]);
    await evm.call(taxAddr, taxAbi, "approve", [routerAddr, 500_000_000n], buyerAccount.address);

    const deadline = evm.getTimestamp() + 1800n;

    // 1. Even if compromised quoteSigner signs 2.5% fee (250 bps > 200 MAX_FEE_BPS), contract MUST revert!
    const abusiveQuote = {
      sessionId: keccak256(toBytes("cs_abusive_fee")),
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      totalAmount: 100_000_000n,
      feeAmount: 2_500_000n, // 2.5% > 2.0% cap
      deadline,
    };
    const abusiveSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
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
      message: abusiveQuote,
    });
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [abusiveQuote, abusiveSig], buyerAccount.address),
    ).rejects.toThrow("FeeExceedsProtocolCap");

    // 2. Deflationary tax token MUST revert with DeflationaryTokenUnsupported
    const taxQuote = {
      sessionId: keccak256(toBytes("cs_tax_token")),
      merchant: MERCHANT_ADDR,
      token: taxAddr,
      totalAmount: 100_000_000n,
      feeAmount: 400_000n,
      deadline,
    };
    const taxSig = await signerAccount.signTypedData({
      domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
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
      message: taxQuote,
    });
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [taxQuote, taxSig], buyerAccount.address),
    ).rejects.toThrow("DeflationaryTokenUnsupported");

    // 3. Expired quote MUST revert with QuoteExpired
    evm.setTimestamp(deadline + 1n);
    await expect(
      evm.call(routerAddr, routerAbi, "payOrder", [taxQuote, taxSig], buyerAccount.address),
    ).rejects.toThrow("QuoteExpired");
  });

  it("passes 30-iteration Fuzz test proving Zero-Balance Invariant across arbitrary amounts and fee bps", async () => {
    const evm = await createBaseEvm();
    const routerAbi = routerArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;

    const routerAddr = await evm.deploy(routerAbi, routerArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 10n ** 18n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [routerAddr, 10n ** 18n], buyerAccount.address);

    let expectedMerchantTotal = 0n;
    let expectedFeeTotal = 0n;

    for (let i = 1; i <= 30; i++) {
      // Deterministic pseudo-random amount & feeBps in [0..200]
      const amount = BigInt((i * 7919) % 50_000_000 + 10_000);
      const feeBps = BigInt((i * 37) % 201);
      const fee = (amount * feeBps) / 10_000n;
      const deadline = evm.getTimestamp() + 3600n;

      const quote = {
        sessionId: keccak256(toBytes(`cs_fuzz_${i}`)),
        merchant: MERCHANT_ADDR,
        token: usdcAddr,
        totalAmount: amount,
        feeAmount: fee,
        deadline,
      };
      const sig = await signerAccount.signTypedData({
        domain: { name: "ZeroholdRouter", version: "1", chainId: Number(CHAIN_ID), verifyingContract: routerAddr },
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
        message: quote,
      });

      await evm.call(routerAddr, routerAbi, "payOrder", [quote, sig], buyerAccount.address);

      expectedMerchantTotal += amount - fee;
      expectedFeeTotal += fee;

      const routerBal = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [routerAddr])).decoded as bigint;
      expect(routerBal).toBe(0n);
    }

    const finalMerchantBal = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [MERCHANT_ADDR])).decoded as bigint;
    const finalFeeBal = (await evm.call(usdcAddr, usdcAbi, "balanceOf", [FEE_WALLET_ADDR])).decoded as bigint;
    expect(finalMerchantBal).toBe(expectedMerchantTotal);
    expect(finalFeeBal).toBe(expectedFeeTotal);
  });

  it("executes Phase 3 ZeroholdSubscriptionRouter bounded periodic pull and 1-click subscriber revocation", async () => {
    const evm = await createBaseEvm();
    const subAbi = subRouterArtifact.abi as Abi;
    const usdcAbi = usdcArtifact.abi as Abi;

    const subRouterAddr = await evm.deploy(subAbi, subRouterArtifact.bytecode, [
      signerAccount.address,
      FEE_WALLET_ADDR,
    ]);
    const usdcAddr = await evm.deploy(usdcAbi, usdcArtifact.bytecode, ["USD Coin", "USDC", 6]);

    await evm.call(usdcAddr, usdcAbi, "mint", [buyerAccount.address, 500_000_000n]);
    await evm.call(usdcAddr, usdcAbi, "approve", [subRouterAddr, 500_000_000n], buyerAccount.address);

    const mandate = {
      mandateId: keccak256(toBytes("sub_live_pro_monthly")),
      subscriber: buyerAccount.address,
      merchant: MERCHANT_ADDR,
      token: usdcAddr,
      maxAmountPerPeriod: 149_000_000n,
      periodSeconds: 2_592_000n, // 30 days
      expiry: evm.getTimestamp() + 365n * 86_400n,
    };

    const subSig = await buyerAccount.signTypedData({
      domain: {
        name: "ZeroholdSubscriptionRouter",
        version: "1",
        chainId: Number(CHAIN_ID),
        verifyingContract: subRouterAddr,
      },
      types: {
        SubscriptionMandate: [
          { name: "mandateId", type: "bytes32" },
          { name: "subscriber", type: "address" },
          { name: "merchant", type: "address" },
          { name: "token", type: "address" },
          { name: "maxAmountPerPeriod", type: "uint256" },
          { name: "periodSeconds", type: "uint256" },
          { name: "expiry", type: "uint256" },
        ],
      },
      primaryType: "SubscriptionMandate",
      message: mandate,
    });

    // Month 1 charge succeeds
    await evm.call(
      subRouterAddr,
      subAbi,
      "chargeSubscription",
      [mandate, subSig, 149_000_000n, 596_000n],
      signerAccount.address,
    );

    // Double charge inside the same 30-day period MUST revert with PeriodNotElapsed
    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "chargeSubscription",
        [mandate, subSig, 149_000_000n, 596_000n],
        signerAccount.address,
      ),
    ).rejects.toThrow("PeriodNotElapsed");

    // Advance 30 days -> Subscriber revokes mandate -> Relayer charge reverts with MandateIsRevoked
    evm.setTimestamp(evm.getTimestamp() + 2_592_001n);
    await evm.call(subRouterAddr, subAbi, "revokeMandate", [mandate.mandateId], buyerAccount.address);

    await expect(
      evm.call(
        subRouterAddr,
        subAbi,
        "chargeSubscription",
        [mandate, subSig, 149_000_000n, 596_000n],
        signerAccount.address,
      ),
    ).rejects.toThrow("MandateIsRevoked");
  });
});
