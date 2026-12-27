import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { formatTokenRaw, microUsdToTokenRaw } from "./amount-fingerprint.js";
import { SUPPORTED_PRESENTMENT_CURRENCIES } from "./multi-currency.js";
import { computeSessionBytes32 } from "./quote-signer.js";

export interface CrossChainIntentQuoteInput {
  sessionId: string;
  originChain: string;
  originToken?: string;
  destinationChain: "base" | "arbitrum" | "polygon" | "bsc";
  destinationChainId: number;
  destinationTokenSymbol: string;
  destinationTokenAddress: string;
  destinationDecimals: number;
  routerAddress: string;
  merchantAddress: string;
  totalRawAmount: bigint;
  feeRawAmount: bigint;
  quoteDeadlineUnix: bigint;
  quoteSignature: string;
}

export interface CrossChainIntentQuote {
  enabled: true;
  intent_id: string;
  standard: "ERC-7683";
  provider: string;
  spoke_pool_address: string;
  origin_chain: string;
  origin_asset: string;
  origin_input_raw: string;
  origin_input_display: string;
  destination_chain: string;
  destination_chain_id: number;
  destination_token: string;
  destination_output_raw: string;
  destination_output_display: string;
  bridge_slippage_bps: number;
  estimated_fill_seconds: number;
  fill_deadline_unix: number;
  erc7683_order_hash: string;
  target_router_address: string;
  target_router_calldata: string;
  route_note: string;
}

/**
 * Official Across Protocol SpokePool v3 deployments on EVM networks + Relay Solana Depository.
 */
export const ACROSS_SPOKE_POOL_V3_BY_CHAIN: Record<string, Address> = {
  ethereum: "0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5",
  optimism: "0x6f26Bf09B1C792e3228e5467807a900A503c0281",
  base: "0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64",
  arbitrum: "0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A",
  polygon: "0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096",
  bsc: "0x4e8E101924eDE233C13e2D8622DC8aED2872d505",
};

export const RELAY_SOLANA_DEPOSITORY_ADDRESS =
  "FG3fA9sTW7P4vK7rU5xN9mK3qW8zP2vX6cR4tY8nB5m";

/** Deterministic reference ETH/USD rate in micro-USD ($3,200.00 = 3,200,000,000 micro-USD). */
export const REFERENCE_ETH_PRICE_MICRO_USD = 3_200_000_000n;

export const ZEROHOLD_ROUTER_PAY_ORDER_ABI = parseAbi([
  "function payOrder((bytes32 sessionId, address merchant, address token, uint256 totalAmount, uint256 feeAmount, uint256 deadline) quote, bytes quoteSignature) external",
]);

const ERC7683_ORDER_TYPEHASH = keccak256(
  toBytes(
    "ERC7683CrossChainOrder(string spokePoolAddress,bytes32 sessionBytes32,string originChain,string originAsset,uint256 originInputRaw,uint256 destinationChainId,address targetRouter,address destinationToken,address merchant,uint256 destinationOutputRaw,uint256 feeRawAmount,uint256 fillDeadlineUnix,bytes targetRouterCalldata)",
  ),
);

function normalizeEvmAddress(raw: string, fieldName: string): Address {
  const trimmed = raw.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    throw new Error(`Invalid EVM ${fieldName}: "${raw}"`);
  }
  return getAddress(trimmed.toLowerCase() as Address);
}

function parseOriginSpec(
  originChainInput: string,
  originTokenInput: string | undefined,
  fallbackTokenSymbol: string,
): {
  originChain: string;
  originAsset: string;
  originDecimals: number;
  estimatedFillSeconds: number;
  provider: string;
  spokePoolAddress: string;
  fallbackDestinationChain?: "base" | "arbitrum" | "polygon" | "bsc";
} {
  const cleaned = originChainInput.trim().toLowerCase();
  if (!cleaned) {
    throw new Error("originChain is required");
  }
  const parts = cleaned.split("-").filter(Boolean);
  const originChain = parts[0] ?? cleaned;
  const parsedTokenFromSlug = parts.length > 1 ? parts.slice(1).join("-") : undefined;
  const originAsset = (
    originTokenInput?.trim() ||
    parsedTokenFromSlug ||
    fallbackTokenSymbol
  )
    .trim()
    .toUpperCase();

  const originDecimals =
    originAsset === "ETH" || originAsset === "WETH" || originChain === "bsc" ? 18 : 6;

  if (originChain === "solana") {
    return {
      originChain,
      originAsset,
      originDecimals: 6,
      estimatedFillSeconds: 11,
      provider: "Relay Depository (ERC-7683)",
      spokePoolAddress: RELAY_SOLANA_DEPOSITORY_ADDRESS,
    };
  }

  const spokePool = ACROSS_SPOKE_POOL_V3_BY_CHAIN[originChain];
  const estimatedFillSeconds =
    originChain === "optimism" || originChain === "arbitrum" || originChain === "base" ? 7 : 9;

  return {
    originChain,
    originAsset,
    originDecimals,
    estimatedFillSeconds,
    provider: "Across Protocol v3 (ERC-7683)",
    spokePoolAddress: spokePool ?? "",
  };
}

function scaleRawToMicroUnit(rawAmount: bigint, decimals: number): bigint {
  if (decimals === 6) return rawAmount;
  if (decimals > 6) {
    const divisor = 10n ** BigInt(decimals - 6);
    return (rawAmount + divisor - 1n) / divisor;
  }
  return rawAmount * 10n ** BigInt(6 - decimals);
}

/**
 * Builds a deterministic, non-custodial ERC-7683 Cross-Chain Intent Quote with real ABI-encoded
 * `ZeroholdRouter.payOrder(OrderQuote, bytes)` execution calldata for Across SpokePool v3 / Relay solvers.
 * Zero protocol custody: solver fills destination liquidity and atomically invokes `ZeroholdRouter.payOrder`
 * directly into the merchant's treasury address.
 */
export function buildCrossChainIntentQuote(
  input: CrossChainIntentQuoteInput,
): CrossChainIntentQuote {
  if (input.totalRawAmount <= 0n) {
    throw new Error("totalRawAmount must be positive");
  }
  if (input.feeRawAmount < 0n || input.feeRawAmount > input.totalRawAmount) {
    throw new Error("Invalid feeRawAmount");
  }

  const destSymbol = input.destinationTokenSymbol.trim().toUpperCase();
  const routerAddr = normalizeEvmAddress(input.routerAddress, "routerAddress");
  const merchantAddr = normalizeEvmAddress(input.merchantAddress, "merchantAddress");
  const destTokenAddr = normalizeEvmAddress(
    input.destinationTokenAddress,
    "destinationTokenAddress",
  );
  const normalizedSig = (
    input.quoteSignature.trim().startsWith("0x")
      ? input.quoteSignature.trim()
      : `0x${input.quoteSignature.trim()}`
  ) as Hex;

  const parsedOrigin = parseOriginSpec(input.originChain, input.originToken, destSymbol);
  const spokePoolAddress =
    parsedOrigin.spokePoolAddress ||
    ACROSS_SPOKE_POOL_V3_BY_CHAIN[input.destinationChain] ||
    ACROSS_SPOKE_POOL_V3_BY_CHAIN.base!;

  const sessionBytes32 = computeSessionBytes32(input.sessionId);

  const targetRouterCalldata = encodeFunctionData({
    abi: ZEROHOLD_ROUTER_PAY_ORDER_ABI,
    functionName: "payOrder",
    args: [
      {
        sessionId: sessionBytes32,
        merchant: merchantAddr,
        token: destTokenAddr,
        totalAmount: input.totalRawAmount,
        feeAmount: input.feeRawAmount,
        deadline: input.quoteDeadlineUnix,
      },
      normalizedSig,
    ],
  });

  // Compute required origin input amount with deterministic integer math (zero floats)
  const destMicroToken = scaleRawToMicroUnit(input.totalRawAmount, input.destinationDecimals);
  const eurFxMicroUsd = SUPPORTED_PRESENTMENT_CURRENCIES.EUR.defaultFxMicroUsdPerMajor; // 1_085_000n

  let bridgeSlippageBps: number;
  let originInputRaw: bigint;
  let originInputDisplay: string;

  if (parsedOrigin.originAsset === "ETH" || parsedOrigin.originAsset === "WETH") {
    bridgeSlippageBps = 6;
    const destMicroUsd =
      destSymbol === "EURC"
        ? (destMicroToken * eurFxMicroUsd + 500_000n) / 1_000_000n
        : destMicroToken;
    const grossMicroUsd = (destMicroUsd * 10_006n + 9_999n) / 10_000n;
    originInputRaw =
      (grossMicroUsd * 10n ** 18n + REFERENCE_ETH_PRICE_MICRO_USD - 1n) /
      REFERENCE_ETH_PRICE_MICRO_USD;
    originInputDisplay = `${formatTokenRaw(originInputRaw, 18, 4, 6)} ${parsedOrigin.originAsset}`;
  } else {
    bridgeSlippageBps = 4;
    if (
      parsedOrigin.originAsset === destSymbol &&
      parsedOrigin.originDecimals === input.destinationDecimals
    ) {
      originInputRaw = (input.totalRawAmount * 10_004n + 9_999n) / 10_000n;
    } else {
      const destMicroUsd =
        destSymbol === "EURC"
          ? (destMicroToken * eurFxMicroUsd + 500_000n) / 1_000_000n
          : destMicroToken;
      const originMicroToken =
        parsedOrigin.originAsset === "EURC"
          ? (destMicroUsd * 1_000_000n + 542_500n) / eurFxMicroUsd
          : destMicroUsd;
      const grossOriginMicro = (originMicroToken * 10_004n + 9_999n) / 10_000n;
      originInputRaw = microUsdToTokenRaw(
        grossOriginMicro > 0n ? grossOriginMicro : 1n,
        parsedOrigin.originDecimals,
      );
    }
    originInputDisplay = `${formatTokenRaw(originInputRaw, parsedOrigin.originDecimals, 2, 4)} ${parsedOrigin.originAsset}`;
  }

  const destinationOutputDisplay = `${formatTokenRaw(input.totalRawAmount, input.destinationDecimals, 2, 4)} ${destSymbol}`;
  const fillDeadlineUnix = Number(input.quoteDeadlineUnix);

  const erc7683OrderHash = keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "string" },
        { type: "bytes32" },
        { type: "string" },
        { type: "string" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "address" },
        { type: "address" },
        { type: "address" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "bytes" },
      ],
      [
        ERC7683_ORDER_TYPEHASH,
        spokePoolAddress,
        sessionBytes32,
        parsedOrigin.originChain,
        parsedOrigin.originAsset,
        originInputRaw,
        BigInt(input.destinationChainId),
        routerAddr,
        destTokenAddr,
        merchantAddr,
        input.totalRawAmount,
        input.feeRawAmount,
        input.quoteDeadlineUnix,
        targetRouterCalldata,
      ],
    ),
  );

  const intentId = `zh_intent_${erc7683OrderHash.slice(2, 18)}`;

  return {
    enabled: true,
    intent_id: intentId,
    standard: "ERC-7683",
    provider: parsedOrigin.provider,
    spoke_pool_address: spokePoolAddress,
    origin_chain: parsedOrigin.originChain,
    origin_asset: parsedOrigin.originAsset,
    origin_input_raw: originInputRaw.toString(),
    origin_input_display: originInputDisplay,
    destination_chain: input.destinationChain,
    destination_chain_id: input.destinationChainId,
    destination_token: destSymbol,
    destination_output_raw: input.totalRawAmount.toString(),
    destination_output_display: destinationOutputDisplay,
    bridge_slippage_bps: bridgeSlippageBps,
    estimated_fill_seconds: parsedOrigin.estimatedFillSeconds,
    fill_deadline_unix: fillDeadlineUnix,
    erc7683_order_hash: erc7683OrderHash,
    target_router_address: routerAddr,
    target_router_calldata: targetRouterCalldata,
    route_note: `ERC-7683 solver escrows ${originInputDisplay} on ${parsedOrigin.originChain.toUpperCase()} (${spokePoolAddress.slice(0, 10)}…) and atomically executes ZeroholdRouter.payOrder() for ${destinationOutputDisplay} on ${input.destinationChain.toUpperCase()} with 0% gateway custody.`,
  };
}
