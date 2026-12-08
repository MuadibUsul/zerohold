import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const solc = require("solc") as {
  compile: (input: string, callbacks?: { import: (importPath: string) => { contents?: string; error?: string } }) => string;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = __dirname;
const ARTIFACTS_DIR = path.resolve(__dirname, "../artifacts");

export interface CompiledContractArtifact {
  contractName: string;
  abi: readonly unknown[];
  bytecode: `0x${string}`;
  deployedBytecode: `0x${string}`;
}

function resolveSolidityImport(importPath: string): { contents?: string; error?: string } {
  const candidates = [
    path.resolve(SRC_DIR, importPath),
    path.resolve(__dirname, "../node_modules", importPath),
    path.resolve(__dirname, "../../../node_modules", importPath),
  ];
  try {
    const resolvedFromRequire = require.resolve(importPath);
    candidates.unshift(resolvedFromRequire);
  } catch {
    // ignore if not directly resolvable via node module exports
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return { contents: fs.readFileSync(candidate, "utf8") };
    }
  }
  return { error: `Solidity import not found: ${importPath}` };
}

export function compileZeroholdContracts(): Record<string, CompiledContractArtifact> {
  const sources: Record<string, { content: string }> = {
    "ZeroholdRouter.sol": {
      content: fs.readFileSync(path.join(SRC_DIR, "ZeroholdRouter.sol"), "utf8"),
    },
    "ZeroholdSubscriptionRouter.sol": {
      content: fs.readFileSync(path.join(SRC_DIR, "ZeroholdSubscriptionRouter.sol"), "utf8"),
    },
    "mocks/MockTokens.sol": {
      content: fs.readFileSync(path.join(SRC_DIR, "mocks/MockTokens.sol"), "utf8"),
    },
  };

  const input = {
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
  };

  const rawOutput = solc.compile(JSON.stringify(input), {
    import: resolveSolidityImport,
  });
  const parsed = JSON.parse(rawOutput) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts: Record<
      string,
      Record<
        string,
        {
          abi: unknown[];
          evm: { bytecode: { object: string }; deployedBytecode: { object: string } };
        }
      >
    >;
  };

  const fatalErrors = (parsed.errors ?? []).filter((e) => e.severity === "error");
  if (fatalErrors.length > 0) {
    throw new Error(
      `Solidity compilation failed:\n${fatalErrors.map((e) => e.formattedMessage).join("\n")}`,
    );
  }

  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  const result: Record<string, CompiledContractArtifact> = {};

  for (const fileContracts of Object.values(parsed.contracts)) {
    for (const [contractName, data] of Object.entries(fileContracts)) {
      const artifact: CompiledContractArtifact = {
        contractName,
        abi: data.abi,
        bytecode: `0x${data.evm.bytecode.object}`,
        deployedBytecode: `0x${data.evm.deployedBytecode.object}`,
      };
      result[contractName] = artifact;
      fs.writeFileSync(
        path.join(ARTIFACTS_DIR, `${contractName}.json`),
        JSON.stringify(artifact, null, 2),
        "utf8",
      );
    }
  }

  return result;
}
