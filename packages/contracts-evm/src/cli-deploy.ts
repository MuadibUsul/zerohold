import {
  createPublicClient,
  createWalletClient,
  encodeDeployData,
  getAddress,
  http,
  keccak256,
  type Address,
  type Chain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, base, bsc, polygon } from "viem/chains";
import { compileZeroholdContracts } from "./compile.js";

type DeployChainKey = "base" | "arbitrum" | "polygon" | "bsc";

const CHAIN_CONFIG: Record<
  DeployChainKey,
  { chain: Chain; defaultRpc: string; sanctionsOracle: Address; envPrefix: string }
> = {
  base: {
    chain: base,
    defaultRpc: process.env.BASE_RPC_PRIMARY ?? "https://mainnet.base.org",
    sanctionsOracle: "0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B",
    envPrefix: "BASE",
  },
  arbitrum: {
    chain: arbitrum,
    defaultRpc: process.env.ARBITRUM_RPC_PRIMARY ?? "https://arb1.arbitrum.io/rpc",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "ARBITRUM",
  },
  polygon: {
    chain: polygon,
    defaultRpc: process.env.POLYGON_RPC_PRIMARY ?? "https://polygon-bor-rpc.publicnode.com",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "POLYGON",
  },
  bsc: {
    chain: bsc,
    defaultRpc: process.env.BSC_RPC_PRIMARY ?? "https://bsc-rpc.publicnode.com",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "BSC",
  },
};

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes("--dry-run");
  const chainArg = (
    args.find((a) => !a.startsWith("--")) ??
    process.env.DEPLOY_CHAIN ??
    "base"
  )
    .trim()
    .toLowerCase() as DeployChainKey;

  const cfg = CHAIN_CONFIG[chainArg];
  if (!cfg) {
    throw new Error(`Unsupported DEPLOY_CHAIN "${chainArg}". Expected: base | arbitrum | polygon | bsc`);
  }

  const artifacts = compileZeroholdContracts();
  const routerArtifact = artifacts.ZeroholdRouter;
  const subRouterArtifact = artifacts.ZeroholdSubscriptionRouter;
  if (!routerArtifact || !subRouterArtifact) {
    throw new Error("Failed to compile ZeroholdRouter or ZeroholdSubscriptionRouter.");
  }

  const quoteSignerAddress: Address = process.env.QUOTE_SIGNER_ADDRESS
    ? getAddress(process.env.QUOTE_SIGNER_ADDRESS)
    : process.env.QUOTE_SIGNER_PRIVATE_KEY
      ? privateKeyToAccount(process.env.QUOTE_SIGNER_PRIVATE_KEY as Hex).address
      : (() => {
          if (!isDryRun) {
            throw new Error("Set QUOTE_SIGNER_ADDRESS or QUOTE_SIGNER_PRIVATE_KEY before mainnet deployment.");
          }
          return "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as Address;
        })();

  const feeRecipient: Address = process.env.PLATFORM_EVM_FEE_WALLET
    ? getAddress(process.env.PLATFORM_EVM_FEE_WALLET)
    : "0x0000000000000000000000000000000000000000";

  const sanctionsOracle: Address = process.env.SANCTIONS_ORACLE_ADDRESS
    ? getAddress(process.env.SANCTIONS_ORACLE_ADDRESS)
    : cfg.sanctionsOracle;

  const routerDeployData = encodeDeployData({
    abi: routerArtifact.abi,
    bytecode: routerArtifact.bytecode,
    args: [quoteSignerAddress, feeRecipient, sanctionsOracle],
  });

  const subRouterDeployData = encodeDeployData({
    abi: subRouterArtifact.abi,
    bytecode: subRouterArtifact.bytecode,
    args: [sanctionsOracle],
  });

  console.log(`[zerohold/contracts-evm] Target Chain: ${cfg.chain.name} (chainId=${cfg.chain.id})`);
  console.log(`  quoteSigner     : ${quoteSignerAddress}`);
  console.log(`  feeRecipient    : ${feeRecipient}`);
  console.log(`  sanctionsOracle : ${sanctionsOracle}`);
  console.log(`  Router InitCode : ${keccak256(routerDeployData)}`);
  console.log(`  SubRouter Hash  : ${keccak256(subRouterDeployData)}`);

  if (isDryRun) {
    console.log("[zerohold/contracts-evm] --dry-run verified successfully. No transactions broadcast.");
    return;
  }

  const deployerPk = process.env.DEPLOYER_PRIVATE_KEY?.trim() as Hex | undefined;
  if (!deployerPk || !/^0x[0-9a-fA-F]{64}$/.test(deployerPk)) {
    throw new Error("DEPLOYER_PRIVATE_KEY (0x + 64 hex chars) is required to broadcast mainnet deployments.");
  }

  const account = privateKeyToAccount(deployerPk);
  const rpcUrl = process.env.DEPLOY_RPC_URL ?? cfg.defaultRpc;
  const publicClient = createPublicClient({ chain: cfg.chain, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, chain: cfg.chain, transport: http(rpcUrl) });

  console.log(`[zerohold/contracts-evm] Broadcasting from deployer ${account.address} via ${rpcUrl}…`);

  const routerTxHash = await walletClient.deployContract({
    abi: routerArtifact.abi,
    bytecode: routerArtifact.bytecode,
    args: [quoteSignerAddress, feeRecipient, sanctionsOracle],
  });
  const routerReceipt = await publicClient.waitForTransactionReceipt({ hash: routerTxHash });
  if (!routerReceipt.contractAddress) {
    throw new Error(`ZeroholdRouter deployment failed (tx=${routerTxHash})`);
  }

  const subTxHash = await walletClient.deployContract({
    abi: subRouterArtifact.abi,
    bytecode: subRouterArtifact.bytecode,
    args: [sanctionsOracle],
  });
  const subReceipt = await publicClient.waitForTransactionReceipt({ hash: subTxHash });
  if (!subReceipt.contractAddress) {
    throw new Error(`ZeroholdSubscriptionRouter deployment failed (tx=${subTxHash})`);
  }

  console.log("\n[zerohold/contracts-evm] Immutable Deployment Confirmed:");
  console.log(`${cfg.envPrefix}_ROUTER_ADDRESS=${routerReceipt.contractAddress}`);
  console.log(`${cfg.envPrefix}_SUBSCRIPTION_ROUTER_ADDRESS=${subReceipt.contractAddress}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
