import {
  keccak256,
  toBytes,
  verifyTypedData,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const ORDER_QUOTE_EIP712_TYPES = {
  OrderQuote: [
    { name: "sessionId", type: "bytes32" },
    { name: "merchant", type: "address" },
    { name: "token", type: "address" },
    { name: "totalAmount", type: "uint256" },
    { name: "feeAmount", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export function computeSessionBytes32(sessionId: string): Hex {
  return keccak256(toBytes(sessionId));
}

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
}): Promise<{
  sessionBytes32: Hex;
  signerAddress: Address;
  signature: Hex;
  quote: {
    sessionId: Hex;
    merchant: Address;
    token: Address;
    totalAmount: bigint;
    feeAmount: bigint;
    deadline: bigint;
  };
}> {
  if (input.feeRawAmount * 10_000n > input.totalRawAmount * 100n) {
    throw new Error("Fee exceeds protocol hard cap of 100 bps (1.00%)");
  }

  const account = privateKeyToAccount(input.signerPrivateKey);
  const sessionBytes32 = computeSessionBytes32(input.sessionId);

  const quote = {
    sessionId: sessionBytes32,
    merchant: input.merchantAddress,
    token: input.tokenAddress,
    totalAmount: input.totalRawAmount,
    feeAmount: input.feeRawAmount,
    deadline: input.deadlineUnix,
  };

  const signature = await account.signTypedData({
    domain: {
      name: "ZeroholdRouter",
      version: "1",
      chainId: input.chainId,
      verifyingContract: input.routerAddress,
    },
    types: ORDER_QUOTE_EIP712_TYPES,
    primaryType: "OrderQuote",
    message: quote,
  });

  return {
    sessionBytes32,
    signerAddress: account.address,
    signature,
    quote,
  };
}

export async function verifyRouterOrderQuote(input: {
  expectedSigner: Address;
  chainId: number;
  routerAddress: Address;
  quote: {
    sessionId: Hex;
    merchant: Address;
    token: Address;
    totalAmount: bigint;
    feeAmount: bigint;
    deadline: bigint;
  };
  signature: Hex;
}): Promise<boolean> {
  return verifyTypedData({
    address: input.expectedSigner,
    domain: {
      name: "ZeroholdRouter",
      version: "1",
      chainId: input.chainId,
      verifyingContract: input.routerAddress,
    },
    types: ORDER_QUOTE_EIP712_TYPES,
    primaryType: "OrderQuote",
    message: input.quote,
    signature: input.signature,
  });
}
