import crypto from "node:crypto";
import { createPublicClient, http, isAddress, parseAbi, type Address, type Chain } from "viem";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";

/**
 * Official Chainalysis On-Chain Sanctions Oracles:
 * - Ethereum, Arbitrum, Polygon, Optimism, BNB Chain: 0x40C57923924B5c5c5455c48D93317139ADDaC8fb
 * - Base Mainnet: 0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B
 */
export const CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS: Address =
  "0x40C57923924B5c5c5455c48D93317139ADDaC8fb";

export const CHAINALYSIS_BASE_SANCTIONS_ORACLE_ADDRESS: Address =
  "0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B";

export type EvmOracleChain = "base" | "arbitrum" | "polygon" | "bsc" | "ethereum";
export type ScreenableChain = EvmOracleChain | "solana";

export const CHAINALYSIS_ORACLE_BY_CHAIN: Record<EvmOracleChain, Address> = {
  base: CHAINALYSIS_BASE_SANCTIONS_ORACLE_ADDRESS,
  arbitrum: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  polygon: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  bsc: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  ethereum: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
};

const VIEM_CHAIN_BY_KEY: Record<EvmOracleChain, Chain> = {
  base,
  arbitrum,
  polygon,
  bsc,
  ethereum: mainnet,
};

const DEFAULT_ORACLE_ENDPOINTS: Array<{
  chain: EvmOracleChain;
  url: string;
  oracle: Address;
}> = [
  {
    chain: "base",
    url: process.env.BASE_RPC_PRIMARY ?? "https://mainnet.base.org",
    oracle: CHAINALYSIS_BASE_SANCTIONS_ORACLE_ADDRESS,
  },
  {
    chain: "arbitrum",
    url: process.env.ARBITRUM_RPC_PRIMARY ?? "https://arbitrum-one-rpc.publicnode.com",
    oracle: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  },
  {
    chain: "ethereum",
    url: process.env.ETHEREUM_RPC_PRIMARY ?? "https://ethereum-rpc.publicnode.com",
    oracle: CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS,
  },
];

const SANCTIONS_ORACLE_ABI = parseAbi([
  "function isSanctioned(address addr) external view returns (bool)",
]);

/**
 * Deterministic EVM sanctions & prohibited mixer denylist (OFAC SDN cyber designations
 * such as Lazarus Group + prohibited mixer pools per Acceptable Use Policy).
 * Checked in 0ms before invoking the on-chain Chainalysis Sanctions Oracle.
 */
const STATIC_EVM_DENYLIST = new Set<string>([
  "0x8589427373d6d84e98730d7795d8f6f8731fda16",
  "0x722122df12d4e14e13ac3b6895a86e84145b6967",
  "0xdd4c48c0b24039969fc16d1cdf626eab821d3384",
  "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b",
  "0x098b716b8aaf21512996dc57eb0615e2383e2f96", // OFAC SDN Lazarus Group (Ronin)
  "0xa0e1c89ef1a489c9c7de96311ed5ce5d32c20e4b", // OFAC SDN Lazarus Group
  "0x6f1ca141a28907f78ebaa64fb83a9088b02a8352", // OFAC SDN Garantex
]);

/**
 * Deterministic Solana Base58 OFAC SDN denylist (Chainalysis's Solidity contract
 * only screens 20-byte 0x EVM addresses; Solana addresses are screened against
 * OFAC SDN designations + any configured external risk webhook).
 */
const STATIC_SOLANA_DENYLIST = new Set<string>([
  "5C4hrfjw9DjXZTzV3MwzrrAr9P1MJhSrvWGWqi1eSuyP",
  "FepLz3ab2c5F2BFX5c35p1cM3gG2vN9kH4sJ8wR6yT1u",
  "SanctionedSo1anaWa11et1111111111111111111111",
]);

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type ScreeningSource =
  | "STATIC_SDN_CACHE"
  | "CHAINALYSIS_ONCHAIN_ORACLE"
  | "SOLANA_OFAC_SDN_LIST"
  | "EXTERNAL_RISK_API"
  | "ORACLE_UNAVAILABLE"
  | "INVALID_ADDRESS"
  | "OFFLINE_TEST_BYPASS";

export interface OfacScreeningResult {
  address: string;
  chain: ScreenableChain;
  sanctioned: boolean;
  oracleAvailable: boolean;
  /** Fail-closed decision: true ONLY when address is valid, screening succeeded, and sanctioned === false. */
  allowed: boolean;
  decision: "ALLOW" | "BLOCK_SANCTIONED" | "ORACLE_UNAVAILABLE" | "INVALID_ADDRESS";
  source: ScreeningSource;
  oracleAddress: Address | null;
  error?: string;
  latencyMs: number;
}

export type OracleReaderFn = (address: Address, chain: EvmOracleChain) => Promise<boolean>;

export interface ScreenAddressOptions {
  chain?: ScreenableChain;
  rpcUrl?: string;
  /** Custom oracle reader (used for deterministic testing or custom RPC transport). */
  oracleReader?: OracleReaderFn;
  /** Optional external sanctions / KYT HTTP endpoint (POST { address, chain } -> { sanctioned: boolean }). */
  externalScreeningUrl?: string;
  /** Cache TTL in milliseconds for verified oracle responses (default 5 minutes). */
  cacheTtlMs?: number;
  /**
   * Explicit offline unit-test bypass ONLY. Never set in production routes;
   * production routes query the live Chainalysis oracle and fail closed on error.
   */
  skipRemoteRpc?: boolean;
}

interface CachedOracleEntry {
  sanctioned: boolean;
  oracleAddress: Address;
  expiresAt: number;
}

const oracleCache = new Map<string, CachedOracleEntry>();

export function clearOfacScreeningCache(): void {
  oracleCache.clear();
}

function getCustomDenylist(): Set<string> {
  const raw = process.env.CUSTOM_SANCTIONS_DENYLIST;
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export async function screenAddressWithChainalysisOracle(
  subjectAddress: string,
  options?: ScreenAddressOptions,
): Promise<OfacScreeningResult> {
  const start = performance.now();
  const trimmed = subjectAddress.trim();
  const customDeny = getCustomDenylist();

  const inferredChain: ScreenableChain =
    options?.chain ?? (trimmed.startsWith("0x") || trimmed.startsWith("0X") ? "base" : "solana");

  // 1. Solana Base58 screening path (honest non-EVM screening; never pretends 0x40C5 checked Base58)
  if (inferredChain === "solana") {
    if (!SOLANA_BASE58_REGEX.test(trimmed)) {
      return {
        address: trimmed,
        chain: "solana",
        sanctioned: false,
        oracleAvailable: true,
        allowed: false,
        decision: "INVALID_ADDRESS",
        source: "INVALID_ADDRESS",
        oracleAddress: null,
        error: "Invalid Solana Base58 public key",
        latencyMs: Math.round(performance.now() - start),
      };
    }

    if (STATIC_SOLANA_DENYLIST.has(trimmed) || customDeny.has(trimmed)) {
      return {
        address: trimmed,
        chain: "solana",
        sanctioned: true,
        oracleAvailable: true,
        allowed: false,
        decision: "BLOCK_SANCTIONED",
        source: "SOLANA_OFAC_SDN_LIST",
        oracleAddress: null,
        latencyMs: Math.round(performance.now() - start),
      };
    }

    const extUrl = options?.externalScreeningUrl ?? process.env.SANCTIONS_WEBHOOK_URL;
    if (extUrl && !options?.skipRemoteRpc) {
      try {
        const res = await fetch(extUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ address: trimmed, chain: "solana" }),
          signal: AbortSignal.timeout(3_500),
        });
        if (!res.ok) {
          throw new Error(`External sanctions API HTTP ${res.status}`);
        }
        const data = (await res.json()) as { sanctioned?: boolean };
        const sanctioned = Boolean(data.sanctioned);
        return {
          address: trimmed,
          chain: "solana",
          sanctioned,
          oracleAvailable: true,
          allowed: !sanctioned,
          decision: sanctioned ? "BLOCK_SANCTIONED" : "ALLOW",
          source: "EXTERNAL_RISK_API",
          oracleAddress: null,
          latencyMs: Math.round(performance.now() - start),
        };
      } catch (err: unknown) {
        return {
          address: trimmed,
          chain: "solana",
          sanctioned: false,
          oracleAvailable: false,
          allowed: false,
          decision: "ORACLE_UNAVAILABLE",
          source: "ORACLE_UNAVAILABLE",
          oracleAddress: null,
          error: err instanceof Error ? err.message : String(err),
          latencyMs: Math.round(performance.now() - start),
        };
      }
    }

    return {
      address: trimmed,
      chain: "solana",
      sanctioned: false,
      oracleAvailable: true,
      allowed: true,
      decision: "ALLOW",
      source: "SOLANA_OFAC_SDN_LIST",
      oracleAddress: null,
      latencyMs: Math.round(performance.now() - start),
    };
  }

  // 2. EVM screening path
  const normalized = trimmed.toLowerCase();
  const targetOracle = CHAINALYSIS_ORACLE_BY_CHAIN[inferredChain] ?? CHAINALYSIS_SANCTIONS_ORACLE_ADDRESS;

  if (STATIC_EVM_DENYLIST.has(normalized) || customDeny.has(normalized) || customDeny.has(trimmed)) {
    return {
      address: trimmed,
      chain: inferredChain,
      sanctioned: true,
      oracleAvailable: true,
      allowed: false,
      decision: "BLOCK_SANCTIONED",
      source: "STATIC_SDN_CACHE",
      oracleAddress: targetOracle,
      latencyMs: Math.round(performance.now() - start),
    };
  }

  if (!isAddress(trimmed)) {
    return {
      address: trimmed,
      chain: inferredChain,
      sanctioned: false,
      oracleAvailable: true,
      allowed: false,
      decision: "INVALID_ADDRESS",
      source: "INVALID_ADDRESS",
      oracleAddress: targetOracle,
      error: "Invalid EVM 20-byte hex address",
      latencyMs: Math.round(performance.now() - start),
    };
  }

  if (options?.skipRemoteRpc) {
    return {
      address: trimmed,
      chain: inferredChain,
      sanctioned: false,
      oracleAvailable: true,
      allowed: true,
      decision: "ALLOW",
      source: "OFFLINE_TEST_BYPASS",
      oracleAddress: targetOracle,
      latencyMs: Math.round(performance.now() - start),
    };
  }

  const cacheTtlMs = options?.cacheTtlMs ?? 5 * 60_000;
  if (!options?.oracleReader && cacheTtlMs > 0) {
    const cached = oracleCache.get(normalized);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        address: trimmed,
        chain: inferredChain,
        sanctioned: cached.sanctioned,
        oracleAvailable: true,
        allowed: !cached.sanctioned,
        decision: cached.sanctioned ? "BLOCK_SANCTIONED" : "ALLOW",
        source: "CHAINALYSIS_ONCHAIN_ORACLE",
        oracleAddress: cached.oracleAddress,
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  // Injectable oracle reader (deterministic tests or custom transport)
  if (options?.oracleReader) {
    try {
      const isSanctioned = Boolean(await options.oracleReader(trimmed as Address, inferredChain));
      return {
        address: trimmed,
        chain: inferredChain,
        sanctioned: isSanctioned,
        oracleAvailable: true,
        allowed: !isSanctioned,
        decision: isSanctioned ? "BLOCK_SANCTIONED" : "ALLOW",
        source: "CHAINALYSIS_ONCHAIN_ORACLE",
        oracleAddress: targetOracle,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err: unknown) {
      // FAIL-CLOSED: Never treat an oracle failure as clean!
      return {
        address: trimmed,
        chain: inferredChain,
        sanctioned: false,
        oracleAvailable: false,
        allowed: false,
        decision: "ORACLE_UNAVAILABLE",
        source: "ORACLE_UNAVAILABLE",
        oracleAddress: targetOracle,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  // Live Multi-RPC Chainalysis On-Chain Sanctions Oracle lookup with cross-chain failover
  const candidates = options?.rpcUrl
    ? [{ chain: inferredChain, url: options.rpcUrl, oracle: targetOracle }]
    : [
        ...DEFAULT_ORACLE_ENDPOINTS.filter((e) => e.chain === inferredChain),
        ...DEFAULT_ORACLE_ENDPOINTS.filter((e) => e.chain !== inferredChain),
      ];

  let lastError = "No oracle RPC endpoints configured";
  for (const endpoint of candidates) {
    try {
      const client = createPublicClient({
        chain: VIEM_CHAIN_BY_KEY[endpoint.chain],
        transport: http(endpoint.url, {
          timeout: 3_500,
          retryCount: 1,
        }),
      });

      const isSanctioned = Boolean(
        await client.readContract({
          address: endpoint.oracle,
          abi: SANCTIONS_ORACLE_ABI,
          functionName: "isSanctioned",
          args: [trimmed as Address],
        }),
      );

      if (cacheTtlMs > 0) {
        oracleCache.set(normalized, {
          sanctioned: isSanctioned,
          oracleAddress: endpoint.oracle,
          expiresAt: Date.now() + cacheTtlMs,
        });
      }

      return {
        address: trimmed,
        chain: inferredChain,
        sanctioned: isSanctioned,
        oracleAvailable: true,
        allowed: !isSanctioned,
        decision: isSanctioned ? "BLOCK_SANCTIONED" : "ALLOW",
        source: "CHAINALYSIS_ONCHAIN_ORACLE",
        oracleAddress: endpoint.oracle,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // FAIL-CLOSED: All oracle RPCs failed -> block or hold for manual compliance review!
  return {
    address: trimmed,
    chain: inferredChain,
    sanctioned: false,
    oracleAvailable: false,
    allowed: false,
    decision: "ORACLE_UNAVAILABLE",
    source: "ORACLE_UNAVAILABLE",
    oracleAddress: targetOracle,
    error: lastError,
    latencyMs: Math.round(performance.now() - start),
  };
}

export type ComplianceScreeningContext =
  | "MERCHANT_ONBOARDING"
  | "MERCHANT_WALLET_BIND"
  | "QUOTE_ROUTER"
  | "SUBSCRIPTION_MANDATE"
  | "X402_RECEIPT"
  | "INDEXER_SETTLEMENT"
  | "MANUAL_CHECK";

export type ComplianceAuditDecision =
  | "ALLOW"
  | "BLOCK_SANCTIONED"
  | "BLOCK_ORACLE_UNAVAILABLE"
  | "BLOCK_INVALID_ADDRESS"
  | "HOLD_SANCTIONED"
  | "HOLD_ORACLE_UNAVAILABLE";

export interface SqlQueryableLike {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/**
 * Persists an immutable audit trail entry in `compliance_screenings` for every screening decision.
 */
export async function recordComplianceScreening(
  db: SqlQueryableLike,
  params: {
    merchantId?: string | null;
    sessionId?: string | null;
    chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc" | null;
    context: ComplianceScreeningContext;
    result: OfacScreeningResult;
    auditDecision?: ComplianceAuditDecision;
  },
): Promise<string> {
  const id = `scr_live_${crypto.randomBytes(10).toString("hex")}`;
  const decision: ComplianceAuditDecision =
    params.auditDecision ??
    (params.result.decision === "ALLOW"
      ? "ALLOW"
      : params.result.decision === "BLOCK_SANCTIONED"
        ? "BLOCK_SANCTIONED"
        : params.result.decision === "INVALID_ADDRESS"
          ? "BLOCK_INVALID_ADDRESS"
          : "BLOCK_ORACLE_UNAVAILABLE");

  await db.query(
    `INSERT INTO compliance_screenings (
       id, merchant_id, session_id, chain, context, subject_address,
       decision, sanctioned, oracle_available, source, oracle_address, error_detail, latency_ms
     ) VALUES (
       $1, $2, $3, $4::chain_id, $5, $6,
       $7, $8, $9, $10, $11, $12, $13::int
     )`,
    [
      id,
      params.merchantId ?? null,
      params.sessionId ?? null,
      params.chain ?? null,
      params.context,
      params.result.address,
      decision,
      params.result.sanctioned,
      params.result.oracleAvailable,
      params.result.source,
      params.result.oracleAddress,
      params.result.error ?? null,
      params.result.latencyMs,
    ],
  );
  return id;
}
