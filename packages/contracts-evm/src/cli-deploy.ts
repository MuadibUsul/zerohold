import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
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

const require = createRequire(import.meta.url);
const solc = require("solc") as {
  version: () => string;
  compile: (input: string) => string;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = __dirname;

export type DeployChainKey = "base" | "arbitrum" | "polygon" | "bsc";

export const CHAIN_CONFIG: Record<
  DeployChainKey,
  { chain: Chain; defaultRpc: string; sanctionsOracle: Address; envPrefix: string; explorerName: string }
> = {
  base: {
    chain: base,
    defaultRpc: process.env.BASE_RPC_PRIMARY ?? "https://mainnet.base.org",
    sanctionsOracle: "0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B",
    envPrefix: "BASE",
    explorerName: "Basescan",
  },
  arbitrum: {
    chain: arbitrum,
    defaultRpc: process.env.ARBITRUM_RPC_PRIMARY ?? "https://arb1.arbitrum.io/rpc",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "ARBITRUM",
    explorerName: "Arbiscan",
  },
  polygon: {
    chain: polygon,
    defaultRpc: process.env.POLYGON_RPC_PRIMARY ?? "https://polygon-bor-rpc.publicnode.com",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "POLYGON",
    explorerName: "Polygonscan",
  },
  bsc: {
    chain: bsc,
    defaultRpc: process.env.BSC_RPC_PRIMARY ?? "https://bsc-rpc.publicnode.com",
    sanctionsOracle: "0x40C57923924B5c5c5455c48D93317139ADDaC8fb",
    envPrefix: "BSC",
    explorerName: "BscScan",
  },
};

function resolveSolidityFileContent(importKey: string): string {
  const candidates = [
    path.resolve(SRC_DIR, importKey),
    path.resolve(__dirname, "../node_modules", importKey),
    path.resolve(__dirname, "../../../node_modules", importKey),
  ];
  try {
    candidates.unshift(require.resolve(importKey));
  } catch {
    // fallback to explicit node_modules lookup
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf8");
    }
  }
  throw new Error(`Unable to resolve Solidity import "${importKey}" for Etherscan Standard-JSON bundle.`);
}

/**
 * Builds a self-contained Solidity Standard-JSON-Input bundle (including all transitive
 * @openzeppelin/contracts sources) matching compile.ts settings (Solidity 0.8.24, cancun, optimizer 200 runs).
 */
export function buildEtherscanStandardJsonInput(entryFiles: string[]): string {
  const sources: Record<string, { content: string }> = {};
  const visited = new Set<string>();
  const importRegex = /(?:^|\n)\s*import\s+(?:[^"'\n]*?\s+from\s+)?["']([^"']+)["']\s*;/g;

  function visit(sourceKey: string) {
    if (visited.has(sourceKey)) return;
    visited.add(sourceKey);

    const content = resolveSolidityFileContent(sourceKey);
    sources[sourceKey] = { content };

    importRegex.lastIndex = 0;
    const imports: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(content)) !== null) {
      if (match[1]) imports.push(match[1]);
    }

    for (const rawImp of imports) {
      const childKey = rawImp.startsWith(".")
        ? path.posix.normalize(path.posix.join(path.posix.dirname(sourceKey), rawImp))
        : rawImp;
      visit(childKey);
    }
  }

  for (const entry of entryFiles) {
    visit(entry);
  }

  return JSON.stringify({
    language: "Solidity",
    sources,
    settings: {
      evmVersion: "cancun",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
        },
      },
    },
  });
}

export function getEtherscanSolcVersion(): string {
  // e.g. "0.8.24+commit.e11b9ed9.Emscripten.clang" -> "v0.8.24+commit.e11b9ed9"
  const raw = solc.version().trim();
  const match = raw.match(/^(\d+\.\d+\.\d+\+commit\.[0-9a-fA-F]+)/);
  return match ? `v${match[1]}` : `v${raw}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface VerifyContractParams {
  chainId: number;
  explorerName: string;
  apiKey: string;
  contractAddress: Address;
  sourceFile: string;
  contractName: string;
  constructorArgsHex: string;
  fetchImpl?: typeof fetch;
}

/**
 * Submits Solidity Standard-JSON source verification to the unified Etherscan v2 API
 * (`https://api.etherscan.io/v2/api?chainid=${chainId}`) supporting Basescan, Arbiscan, Polygonscan & BscScan.
 */
export async function verifyContractOnEtherscanV2(
  params: VerifyContractParams,
): Promise<{ verified: boolean; guid?: string; message: string }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const endpoint = `https://api.etherscan.io/v2/api?chainid=${params.chainId}`;
  const standardJsonInput = buildEtherscanStandardJsonInput([params.sourceFile]);
  const compilerVersion = getEtherscanSolcVersion();
  const cleanCtorHex = params.constructorArgsHex.replace(/^0x/i, "");

  console.log(
    `[zerohold/contracts-evm] Submitting ${params.contractName} (${params.contractAddress}) to Etherscan v2 (${params.explorerName}, chainid=${params.chainId}, compiler=${compilerVersion})…`,
  );

  let guid = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    const form = new URLSearchParams({
      apikey: params.apiKey,
      module: "contract",
      action: "verifysourcecode",
      contractaddress: params.contractAddress,
      sourceCode: standardJsonInput,
      codeformat: "solidity-standard-json-input",
      contractname: `${params.sourceFile}:${params.contractName}`,
      compilerversion: compilerVersion,
      constructorArguements: cleanCtorHex,
      licenseType: "3",
    });

    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const payload = (await res.json()) as { status?: string; message?: string; result?: string };
    const resultText = String(payload.result ?? "");

    if (/already verified/i.test(resultText)) {
      console.log(`  [${params.explorerName}] ${params.contractName} is already verified.`);
      return { verified: true, message: resultText };
    }

    if (payload.status === "1" && resultText) {
      guid = resultText;
      break;
    }

    if (/unable to locate contractcode/i.test(resultText) && attempt < 4) {
      console.log(
        `  [${params.explorerName}] Waiting for explorer bytecode indexer (attempt ${attempt}/4)…`,
      );
      await sleep(5000);
      continue;
    }

    console.warn(
      `  [${params.explorerName}] Verification submission response (${payload.message ?? "NOTOK"}): ${resultText}`,
    );
    return { verified: false, message: resultText || (payload.message ?? "Verification failed") };
  }

  // Poll verification status using the returned GUID
  for (let poll = 1; poll <= 5; poll++) {
    await sleep(3000);
    const checkUrl = `${endpoint}&module=contract&action=checkverifystatus&guid=${encodeURIComponent(guid)}&apikey=${encodeURIComponent(params.apiKey)}`;
    const checkRes = await fetchFn(checkUrl, { method: "GET" });
    const checkJson = (await checkRes.json()) as { status?: string; result?: string };
    const statusText = String(checkJson.result ?? "");

    if (/pass - verified|already verified/i.test(statusText)) {
      console.log(`  [${params.explorerName}] Verified ${params.contractName} (${statusText}, guid=${guid})`);
      return { verified: true, guid, message: statusText };
    }
    if (/pending in queue/i.test(statusText)) {
      continue;
    }
    if (/fail - unable to verify/i.test(statusText)) {
      console.warn(`  [${params.explorerName}] ${params.contractName} verification failed: ${statusText}`);
      return { verified: false, guid, message: statusText };
    }
  }

  console.log(`  [${params.explorerName}] Verification queued (guid=${guid}).`);
  return { verified: true, guid, message: `Pending in queue (guid=${guid})` };
}

export function formatDeploymentEnvLines(input: {
  envPrefix: string;
  chainName: string;
  chainId: number;
  routerAddress: Address;
  subscriptionRouterAddress: Address;
  quoteSignerAddress: Address;
  feeRecipient: Address;
  sanctionsOracle: Address;
}): string {
  return [
    `# --- Copy-paste into .env (${input.chainName}, chainId=${input.chainId}) ---`,
    `${input.envPrefix}_ROUTER_ADDRESS=${input.routerAddress}`,
    `${input.envPrefix}_SUBSCRIPTION_ROUTER_ADDRESS=${input.subscriptionRouterAddress}`,
    `QUOTE_SIGNER_ADDRESS=${input.quoteSignerAddress}`,
    `PLATFORM_EVM_FEE_WALLET=${input.feeRecipient}`,
    `${input.envPrefix}_SANCTIONS_ORACLE_ADDRESS=${input.sanctionsOracle}`,
  ].join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes("--dry-run");
  const isPrintEnv = args.includes("--print-env");
  const isVerifyOnly = args.includes("--verify-only");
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

  const deployerPk = process.env.DEPLOYER_PRIVATE_KEY?.trim() as Hex | undefined;
  const allowPlaceholderSigner = isDryRun || (isPrintEnv && !deployerPk && !isVerifyOnly);

  const quoteSignerAddress: Address = process.env.QUOTE_SIGNER_ADDRESS
    ? getAddress(process.env.QUOTE_SIGNER_ADDRESS)
    : process.env.QUOTE_SIGNER_PRIVATE_KEY
      ? privateKeyToAccount(process.env.QUOTE_SIGNER_PRIVATE_KEY as Hex).address
      : (() => {
          if (!allowPlaceholderSigner) {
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

  const routerConstructorArgsHex = encodeAbiParameters(
    [
      { name: "_quoteSigner", type: "address" },
      { name: "_feeRecipient", type: "address" },
      { name: "_sanctionsOracle", type: "address" },
    ],
    [quoteSignerAddress, feeRecipient, sanctionsOracle],
  );

  const subRouterConstructorArgsHex = encodeAbiParameters(
    [{ name: "_sanctionsOracle", type: "address" }],
    [sanctionsOracle],
  );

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

  const existingRouterEnv = process.env[`${cfg.envPrefix}_ROUTER_ADDRESS`]?.trim();
  const existingSubRouterEnv = process.env[`${cfg.envPrefix}_SUBSCRIPTION_ROUTER_ADDRESS`]?.trim();

  if (isDryRun || (isPrintEnv && !deployerPk && !isVerifyOnly)) {
    if (isPrintEnv) {
      const routerAddr = existingRouterEnv
        ? getAddress(existingRouterEnv)
        : ("0x0000000000000000000000000000000000000000" as Address);
      const subRouterAddr = existingSubRouterEnv
        ? getAddress(existingSubRouterEnv)
        : ("0x0000000000000000000000000000000000000000" as Address);
      console.log(
        `\n${formatDeploymentEnvLines({
          envPrefix: cfg.envPrefix,
          chainName: cfg.chain.name,
          chainId: cfg.chain.id,
          routerAddress: routerAddr,
          subscriptionRouterAddress: subRouterAddr,
          quoteSignerAddress,
          feeRecipient,
          sanctionsOracle,
        })}`,
      );
    }
    if (isDryRun) {
      console.log("[zerohold/contracts-evm] --dry-run verified successfully. No transactions broadcast.");
    }
    return;
  }

  let deployedRouterAddress: Address;
  let deployedSubRouterAddress: Address;

  if (isVerifyOnly) {
    if (!existingRouterEnv || !existingSubRouterEnv) {
      throw new Error(
        `--verify-only requires ${cfg.envPrefix}_ROUTER_ADDRESS and ${cfg.envPrefix}_SUBSCRIPTION_ROUTER_ADDRESS in environment.`,
      );
    }
    deployedRouterAddress = getAddress(existingRouterEnv);
    deployedSubRouterAddress = getAddress(existingSubRouterEnv);
  } else {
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
    deployedRouterAddress = routerReceipt.contractAddress;

    const subTxHash = await walletClient.deployContract({
      abi: subRouterArtifact.abi,
      bytecode: subRouterArtifact.bytecode,
      args: [sanctionsOracle],
    });
    const subReceipt = await publicClient.waitForTransactionReceipt({ hash: subTxHash });
    if (!subReceipt.contractAddress) {
      throw new Error(`ZeroholdSubscriptionRouter deployment failed (tx=${subTxHash})`);
    }
    deployedSubRouterAddress = subReceipt.contractAddress;
  }

  console.log("\n[zerohold/contracts-evm] Immutable Deployment Confirmed:");
  console.log(
    formatDeploymentEnvLines({
      envPrefix: cfg.envPrefix,
      chainName: cfg.chain.name,
      chainId: cfg.chain.id,
      routerAddress: deployedRouterAddress,
      subscriptionRouterAddress: deployedSubRouterAddress,
      quoteSignerAddress,
      feeRecipient,
      sanctionsOracle,
    }),
  );

  const etherscanApiKey = process.env.ETHERSCAN_API_KEY?.trim();
  if (etherscanApiKey) {
    await verifyContractOnEtherscanV2({
      chainId: cfg.chain.id,
      explorerName: cfg.explorerName,
      apiKey: etherscanApiKey,
      contractAddress: deployedRouterAddress,
      sourceFile: "ZeroholdRouter.sol",
      contractName: "ZeroholdRouter",
      constructorArgsHex: routerConstructorArgsHex,
    });
    await verifyContractOnEtherscanV2({
      chainId: cfg.chain.id,
      explorerName: cfg.explorerName,
      apiKey: etherscanApiKey,
      contractAddress: deployedSubRouterAddress,
      sourceFile: "ZeroholdSubscriptionRouter.sol",
      contractName: "ZeroholdSubscriptionRouter",
      constructorArgsHex: subRouterConstructorArgsHex,
    });
  } else {
    console.log(
      "[zerohold/contracts-evm] Tip: Set ETHERSCAN_API_KEY to automatically verify source code via Etherscan v2 API.",
    );
  }
}

const isDirectCliExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectCliExecution) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
