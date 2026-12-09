import { VersionedTransaction } from "@solana/web3.js";
import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  parseAbi,
  parseSignature,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { arbitrum, base, bsc, polygon } from "viem/chains";

export type SupportedEvmChainKey = "base" | "arbitrum" | "polygon" | "bsc";

const VIEM_CHAINS: Record<SupportedEvmChainKey, Chain> = {
  base,
  arbitrum,
  polygon,
  bsc,
};

const ADD_CHAIN_PARAMS: Record<
  SupportedEvmChainKey,
  {
    chainId: string;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    rpcUrls: string[];
    blockExplorerUrls: string[];
  }
> = {
  base: {
    chainId: "0x2105",
    chainName: "Base",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: ["https://mainnet.base.org"],
    blockExplorerUrls: ["https://basescan.org"],
  },
  arbitrum: {
    chainId: "0xa4b1",
    chainName: "Arbitrum One",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: ["https://arb1.arbitrum.io/rpc"],
    blockExplorerUrls: ["https://arbiscan.io"],
  },
  polygon: {
    chainId: "0x89",
    chainName: "Polygon PoS",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    rpcUrls: ["https://polygon-bor-rpc.publicnode.com"],
    blockExplorerUrls: ["https://polygonscan.com"],
  },
  bsc: {
    chainId: "0x38",
    chainName: "BNB Smart Chain",
    nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
    rpcUrls: ["https://bsc-rpc.publicnode.com"],
    blockExplorerUrls: ["https://bscscan.com"],
  },
};

const ERC20_PERMIT_ABI = parseAbi([
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function nonces(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function transfer(address to, uint256 value) returns (bool)",
]);

const ZEROHOLD_ROUTER_ABI = [
  {
    type: "function",
    name: "payOrder",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "quote",
        type: "tuple",
        components: [
          { name: "sessionId", type: "bytes32" },
          { name: "merchant", type: "address" },
          { name: "token", type: "address" },
          { name: "totalAmount", type: "uint256" },
          { name: "feeAmount", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { name: "quoteSignature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "payOrderWithPermit",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "quote",
        type: "tuple",
        components: [
          { name: "sessionId", type: "bytes32" },
          { name: "merchant", type: "address" },
          { name: "token", type: "address" },
          { name: "totalAmount", type: "uint256" },
          { name: "feeAmount", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      { name: "quoteSignature", type: "bytes" },
      {
        name: "permitSig",
        type: "tuple",
        components: [
          { name: "deadline", type: "uint256" },
          { name: "v", type: "uint8" },
          { name: "r", type: "bytes32" },
          { name: "s", type: "bytes32" },
        ],
      },
    ],
    outputs: [],
  },
] as const;

interface SolanaWalletProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toBase58(): string; toString(): string };
  connect(): Promise<{ publicKey: { toBase58?: () => string; toString(): string } }>;
  signAndSendTransaction(
    transaction: VersionedTransaction,
    options?: { skipPreflight?: boolean; maxRetries?: number },
  ): Promise<{ signature: string } | string>;
}

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    solana?: SolanaWalletProvider;
  }
}

export function getInjectedEvmProvider(): EIP1193Provider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

export function getInjectedSolanaProvider(): SolanaWalletProvider | null {
  if (typeof window === "undefined") return null;
  return window.phantom?.solana ?? window.solflare ?? window.solana ?? null;
}

export async function ensureEvmChain(
  provider: EIP1193Provider,
  chainKey: SupportedEvmChainKey,
): Promise<void> {
  const target = ADD_CHAIN_PARAMS[chainKey];
  const currentHex = (await provider.request({ method: "eth_chainId" })) as string;
  if (currentHex.toLowerCase() === target.chainId.toLowerCase()) {
    return;
  }
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: target.chainId }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [target],
      });
      return;
    }
    throw err;
  }
}

export async function connectEvmBrowserWallet(
  chainKey: SupportedEvmChainKey,
): Promise<Address> {
  const provider = getInjectedEvmProvider();
  if (!provider) {
    throw new Error(
      "No EVM Web3 wallet detected. Install MetaMask, Rabby, or Coinbase Wallet, or switch to the Exchange QR / Direct Transfer tab.",
    );
  }
  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const first = accounts?.[0];
  if (!first) {
    throw new Error("Wallet connection canceled or no account selected.");
  }
  await ensureEvmChain(provider, chainKey);
  return getAddress(first);
}

export async function connectSolanaBrowserWallet(): Promise<string> {
  const provider = getInjectedSolanaProvider();
  if (!provider) {
    throw new Error(
      "No Solana Web3 wallet detected. Install Phantom or Solflare, or switch to the Exchange QR / Direct Transfer tab.",
    );
  }
  const res = await provider.connect();
  const pk = res?.publicKey ?? provider.publicKey;
  if (!pk) {
    throw new Error("Solana wallet connection canceled.");
  }
  return typeof pk.toBase58 === "function" ? pk.toBase58() : pk.toString();
}

export async function executeEvmRouterPayment(params: {
  chainKey: SupportedEvmChainKey;
  payerAddress: Address;
  routerAddress: Address;
  tokenAddress: Address;
  supportsEip2612Permit: boolean;
  quoteSignature: Hex;
  quote: {
    sessionId: Hex;
    merchant: Address;
    token: Address;
    totalAmount: string;
    feeAmount: string;
    deadline: string;
  };
}): Promise<{ txHash: Hex; mode: "PERMIT_1_CLICK" | "APPROVE_AND_PAY" }> {
  const provider = getInjectedEvmProvider();
  if (!provider) {
    throw new Error("No EVM browser wallet available.");
  }

  await ensureEvmChain(provider, params.chainKey);
  const viemChain = VIEM_CHAINS[params.chainKey];
  const publicClient = createPublicClient({
    chain: viemChain,
    transport: custom(provider),
  });
  const walletClient = createWalletClient({
    account: params.payerAddress,
    chain: viemChain,
    transport: custom(provider),
  });

  const orderQuoteTuple = {
    sessionId: params.quote.sessionId,
    merchant: getAddress(params.quote.merchant),
    token: getAddress(params.quote.token),
    totalAmount: BigInt(params.quote.totalAmount),
    feeAmount: BigInt(params.quote.feeAmount),
    deadline: BigInt(params.quote.deadline),
  };

  if (params.supportsEip2612Permit) {
    const currentAllowance = await publicClient
      .readContract({
        address: getAddress(params.tokenAddress),
        abi: ERC20_PERMIT_ABI,
        functionName: "allowance",
        args: [params.payerAddress, getAddress(params.routerAddress)],
      })
      .catch(() => 0n);

    if (currentAllowance < orderQuoteTuple.totalAmount) {
      const [tokenName, tokenVersion, permitNonce] = await Promise.all([
        publicClient
          .readContract({
            address: getAddress(params.tokenAddress),
            abi: ERC20_PERMIT_ABI,
            functionName: "name",
          })
          .catch(() => "USD Coin"),
        publicClient
          .readContract({
            address: getAddress(params.tokenAddress),
            abi: ERC20_PERMIT_ABI,
            functionName: "version",
          })
          .catch(() => "2"),
        publicClient.readContract({
          address: getAddress(params.tokenAddress),
          abi: ERC20_PERMIT_ABI,
          functionName: "nonces",
          args: [params.payerAddress],
        }),
      ]);

      const permitDeadline = orderQuoteTuple.deadline;
      const permitSignatureHex = await walletClient.signTypedData({
        account: params.payerAddress,
        domain: {
          name: tokenName,
          version: tokenVersion,
          chainId: viemChain.id,
          verifyingContract: getAddress(params.tokenAddress),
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
          owner: params.payerAddress,
          spender: getAddress(params.routerAddress),
          value: orderQuoteTuple.totalAmount,
          nonce: permitNonce,
          deadline: permitDeadline,
        },
      });

      const parsedSig = parseSignature(permitSignatureHex);
      const vNum = Number(parsedSig.v ?? (parsedSig.yParity === 0 ? 27n : 28n));

      const txHash = await walletClient.writeContract({
        account: params.payerAddress,
        chain: viemChain,
        address: getAddress(params.routerAddress),
        abi: ZEROHOLD_ROUTER_ABI,
        functionName: "payOrderWithPermit",
        args: [
          orderQuoteTuple,
          params.quoteSignature,
          {
            deadline: permitDeadline,
            v: vNum,
            r: parsedSig.r,
            s: parsedSig.s,
          },
        ],
      });

      return { txHash, mode: "PERMIT_1_CLICK" };
    }
  }

  // Standard 2-step ERC-20 allowance + payOrder path
  const allowance = await publicClient.readContract({
    address: getAddress(params.tokenAddress),
    abi: ERC20_PERMIT_ABI,
    functionName: "allowance",
    args: [params.payerAddress, getAddress(params.routerAddress)],
  });

  if (allowance < orderQuoteTuple.totalAmount) {
    const approveHash = await walletClient.writeContract({
      account: params.payerAddress,
      chain: viemChain,
      address: getAddress(params.tokenAddress),
      abi: ERC20_PERMIT_ABI,
      functionName: "approve",
      args: [getAddress(params.routerAddress), orderQuoteTuple.totalAmount],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash, confirmations: 1 });
  }

  const txHash = await walletClient.writeContract({
    account: params.payerAddress,
    chain: viemChain,
    address: getAddress(params.routerAddress),
    abi: ZEROHOLD_ROUTER_ABI,
    functionName: "payOrder",
    args: [orderQuoteTuple, params.quoteSignature],
  });

  return { txHash, mode: "APPROVE_AND_PAY" };
}

/**
 * Zero-router 1-click ERC-20 transfer for SAAS_DIRECT (0 bps) mode when no on-chain
 * Router contract is deployed on the target EVM network yet.
 */
export async function executeEvmDirectTransferPayment(params: {
  chainKey: SupportedEvmChainKey;
  payerAddress: Address;
  tokenAddress: Address;
  merchantAddress: Address;
  rawAmount: string;
}): Promise<{ txHash: Hex; mode: "DIRECT_ERC20_TRANSFER" }> {
  const provider = getInjectedEvmProvider();
  if (!provider) {
    throw new Error("No EVM browser wallet available.");
  }

  await ensureEvmChain(provider, params.chainKey);
  const viemChain = VIEM_CHAINS[params.chainKey];

  const walletClient = createWalletClient({
    account: params.payerAddress,
    chain: viemChain,
    transport: custom(provider),
  });

  const txHash = await walletClient.writeContract({
    account: params.payerAddress,
    chain: viemChain,
    address: getAddress(params.tokenAddress),
    abi: ERC20_PERMIT_ABI,
    functionName: "transfer",
    args: [getAddress(params.merchantAddress), BigInt(params.rawAmount)],
  });

  return { txHash, mode: "DIRECT_ERC20_TRANSFER" };
}

export async function executeSolanaAtomicPayment(params: {
  serializedTransactionBase64: string;
}): Promise<{ signature: string }> {
  const provider = getInjectedSolanaProvider();
  if (!provider) {
    throw new Error("No Solana browser wallet available.");
  }

  const binaryStr = atob(params.serializedTransactionBase64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  const vtx = VersionedTransaction.deserialize(bytes);
  const signedResult = await provider.signAndSendTransaction(vtx, {
    skipPreflight: false,
    maxRetries: 3,
  });

  const signature =
    typeof signedResult === "string" ? signedResult : signedResult.signature;
  return { signature };
}
