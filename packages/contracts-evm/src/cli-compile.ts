import { compileZeroholdContracts } from "./compile.js";

const artifacts = compileZeroholdContracts();
console.log(
  `[zerohold/contracts-evm] Compiled Solidity 0.8.24 contracts: ${Object.keys(artifacts).join(", ")}`,
);
