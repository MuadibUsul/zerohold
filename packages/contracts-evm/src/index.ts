import { parseAbi } from "viem";

export { compileZeroholdContracts, type CompiledContractArtifact } from "./compile.js";

export const ZEROHOLD_ROUTER_ABI = parseAbi([
  "function MAX_FEE_BPS() external view returns (uint256)",
  "function BPS_DENOMINATOR() external view returns (uint256)",
  "function quoteSigner() external view returns (address)",
  "function feeRecipient() external view returns (address)",
  "function settledSessions(bytes32 sessionId) external view returns (bool)",
  "function payOrder((bytes32 sessionId, address merchant, address token, uint256 totalAmount, uint256 feeAmount, uint256 deadline) quote, bytes quoteSignature) external",
  "function payOrderWithPermit((bytes32 sessionId, address merchant, address token, uint256 totalAmount, uint256 feeAmount, uint256 deadline) quote, bytes quoteSignature, (uint256 deadline, uint8 v, bytes32 r, bytes32 s) permitSig) external",
  "event SessionPaid(bytes32 indexed sessionId, address indexed merchant, address indexed token, address payer, uint256 merchantNetAmount, uint256 platformFeeAmount)",
  "error QuoteExpired()",
  "error SessionAlreadySettled()",
  "error InvalidRecipient()",
  "error FeeExceedsProtocolCap()",
  "error InvalidQuoteSignature()",
  "error DeflationaryTokenUnsupported()",
]);
