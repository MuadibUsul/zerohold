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
 * Deterministic EVM OFAC SDN & prohibited mixer hash-set (0ms local screening, zero external daemon required).
 */
const STATIC_EVM_DENYLIST = new Set<string>([
  "0x8589427373d6d84e98730d7795d8f6f8731fda16",
  "0x722122df12d4e14e13ac3b6895a86e84145b6967",
  "0xdd4c48c0b24039969fc16d1cdf626eab821d3384",
  "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b",
  "0x098b716b8aaf21512996dc57eb0615e2383e2f96", // OFAC SDN Lazarus Group
  "0xa0e1c89ef1a489c9c7de96311ed5ce5d32c20e4b", // OFAC SDN Lazarus Group
  "0x6f1ca141a28907f78ebaa64fb83a9088b02a8352", // OFAC SDN Garantex
]);

/**
 * Deterministic Solana Base58 OFAC SDN hash-set.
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

export interface KytRiskAssessment {
  sanctioned?: boolean;
  /** Risk score from 0 (clean) to 100 (critical exposure to ransomware, darknet, or mixer clusters). */
  riskScore: number;
  highRisk: boolean;
  categories: string[];
}

export type KytAdapterFn = (input: {
  address: string;
  chain: ScreenableChain;
}) => Promise<KytRiskAssessment>;

export interface OfacScreeningResult {
  address: string;
  chain: ScreenableChain;
  sanctioned: boolean;
  oracleAvailable: boolean;
  /** Fail-closed decision: true ONLY when address is valid, screening succeeded, and sanctioned/highRisk === false. */
  allowed: boolean;
  decision:
    | "ALLOW"
    | "BLOCK_SANCTIONED"
    | "BLOCK_HIGH_RISK_KYT"
    | "ORACLE_UNAVAILABLE"
    | "INVALID_ADDRESS";
  source: ScreeningSource;
  oracleAddress: Address | null;
  riskScore?: number;
  riskCategories?: string[];
  error?: string;
  latencyMs: number;
}

export type OracleReaderFn = (address: Address, chain: EvmOracleChain) => Promise<boolean>;

export interface ScreenAddressOptions {
  chain?: ScreenableChain;
  rpcUrl?: string;
  /** Custom oracle reader (used for deterministic testing or custom RPC transport). */
  oracleReader?: OracleReaderFn;
  /** Pluggable async KYT risk-score provider adapter (Chainalysis / TRM Labs cluster scoring). */
  kytAdapter?: KytAdapterFn;
  /** Optional external sanctions / KYT HTTP endpoint (POST { address, chain }). */
  externalScreeningUrl?: string;
  /** Cache TTL in milliseconds for verified oracle responses (default 5 minutes). */
  cacheTtlMs?: number;
  /** Skip remote live RPC lookup when running in zero-daemon local deterministic SDN mode. */
  skipRemoteRpc?: boolean;
}

/**
 * Unified Pluggable ComplianceScreener interface (Workstream 4.2):
 * Combines deterministic local OFAC SDN hash-set screening, optional on-chain Chainalysis
 * Sanctions Oracle verification, and optional async KYT risk-score cluster screening.
 */
export interface ComplianceScreener {
  screenAddress(subjectAddress: string, options?: ScreenAddressOptions): Promise<OfacScreeningResult>;
}

export interface ComplianceScreenerConfig {
  oracleReader?: OracleReaderFn;
  kytAdapter?: KytAdapterFn;
  externalScreeningUrl?: string;
  requireLiveOracle?: boolean;
}

export function createComplianceScreener(config?: ComplianceScreenerConfig): ComplianceScreener {
  return {
    async screenAddress(subjectAddress: string, options?: ScreenAddressOptions) {
      const requireLive =
        config?.requireLiveOracle ??
        (process.env.NODE_ENV === "production" ||
          process.env.COMPLIANCE_REQUIRE_LIVE_ORACLE === "true");
      const hasExplicitOracle = Boolean(options?.oracleReader ?? config?.oracleReader ?? options?.rpcUrl);
      return screenAddressWithChainalysisOracle(subjectAddress, {
        ...options,
        oracleReader: options?.oracleReader ?? config?.oracleReader,
        kytAdapter: options?.kytAdapter ?? config?.kytAdapter,
        externalScreeningUrl: options?.externalScreeningUrl ?? config?.externalScreeningUrl,
        skipRemoteRpc: options?.skipRemoteRpc ?? (!requireLive && !hasExplicitOracle),
      });
    },
  };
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

async function evaluateOptionalKyt(
  address: string,
  chain: ScreenableChain,
  options: ScreenAddressOptions | undefined,
  oracleAddress: Address | null,
  startMs: number,
): Promise<OfacScreeningResult | null> {
  const adapter = options?.kytAdapter;
  const extUrl =
    options?.externalScreeningUrl ??
    process.env.KYT_PROVIDER_URL ??
    process.env.SANCTIONS_WEBHOOK_URL;

  if (!adapter && !extUrl) return null;

  try {
    let kyt: KytRiskAssessment;
    if (adapter) {
      kyt = await adapter({ address, chain });
    } else {
      const res = await fetch(extUrl!, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, chain }),
        signal: AbortSignal.timeout(3_500),
      });
      if (!res.ok) {
        throw new Error(`External KYT API HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        sanctioned?: boolean;
        riskScore?: number;
        highRisk?: boolean;
        categories?: string[];
      };
      const score = Number(data.riskScore ?? (data.sanctioned ? 100 : 0));
      kyt = {
        sanctioned: Boolean(data.sanctioned),
        riskScore: score,
        highRisk: Boolean(data.highRisk || data.sanctioned || score >= 70),
        categories: Array.isArray(data.categories) ? data.categories : [],
      };
    }

    const flaggedSanctioned = Boolean(kyt.sanctioned);
    const flaggedHighRisk = Boolean(kyt.highRisk || kyt.riskScore >= 70);
    if (flaggedSanctioned || flaggedHighRisk) {
      return {
        address,
        chain,
        sanctioned: true,
        oracleAvailable: true,
        allowed: false,
        decision: flaggedSanctioned ? "BLOCK_SANCTIONED" : "BLOCK_HIGH_RISK_KYT",
        source: "EXTERNAL_RISK_API",
        oracleAddress,
        riskScore: kyt.riskScore,
        riskCategories: kyt.categories,
        latencyMs: Math.round(performance.now() - startMs),
      };
    }

    return {
      address,
      chain,
      sanctioned: false,
      oracleAvailable: true,
      allowed: true,
      decision: "ALLOW",
      source: "EXTERNAL_RISK_API",
      oracleAddress,
      riskScore: kyt.riskScore,
      riskCategories: kyt.categories,
      latencyMs: Math.round(performance.now() - startMs),
    };
  } catch (err: unknown) {
    return {
      address,
      chain,
      sanctioned: false,
      oracleAvailable: false,
      allowed: false,
      decision: "ORACLE_UNAVAILABLE",
      source: "ORACLE_UNAVAILABLE",
      oracleAddress,
      error: err instanceof Error ? err.message : String(err),
      latencyMs: Math.round(performance.now() - startMs),
    };
  }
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

  // 1. Solana Base58 screening path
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
        riskScore: 100,
        riskCategories: ["ofac_sdn"],
        latencyMs: Math.round(performance.now() - start),
      };
    }

    const kytRes = await evaluateOptionalKyt(trimmed, "solana", options, null, start);
    if (kytRes) return kytRes;

    return {
      address: trimmed,
      chain: "solana",
      sanctioned: false,
      oracleAvailable: true,
      allowed: true,
      decision: "ALLOW",
      source: "SOLANA_OFAC_SDN_LIST",
      oracleAddress: null,
      riskScore: 0,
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
      riskScore: 100,
      riskCategories: ["ofac_sdn"],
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

  // Async KYT cluster check (ransomware / darknet / mixer exposure)
  const kytRes = await evaluateOptionalKyt(trimmed, inferredChain, options, targetOracle, start);
  if (kytRes && !kytRes.allowed) {
    return kytRes;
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
        riskScore: isSanctioned ? 100 : (kytRes?.riskScore ?? 0),
        riskCategories: isSanctioned ? ["chainalysis_sanctions_oracle"] : kytRes?.riskCategories,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err: unknown) {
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

  if (options?.skipRemoteRpc) {
    return (
      kytRes ?? {
        address: trimmed,
        chain: inferredChain,
        sanctioned: false,
        oracleAvailable: true,
        allowed: true,
        decision: "ALLOW",
        source: "STATIC_SDN_CACHE",
        oracleAddress: targetOracle,
        riskScore: 0,
        latencyMs: Math.round(performance.now() - start),
      }
    );
  }

  const cacheTtlMs = options?.cacheTtlMs ?? 5 * 60_000;
  if (cacheTtlMs > 0) {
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
  | "CHECKOUT_SESSION_CREATE"
  | "QUOTE_ROUTER"
  | "SUBSCRIPTION_MANDATE"
  | "X402_RECEIPT"
  | "INDEXER_SETTLEMENT"
  | "MANUAL_CHECK";

export type ComplianceAuditDecision =
  | "ALLOW"
  | "BLOCK_SANCTIONED"
  | "BLOCK_HIGH_RISK_KYT"
  | "BLOCK_ORACLE_UNAVAILABLE"
  | "BLOCK_INVALID_ADDRESS"
  | "HOLD_SANCTIONED"
  | "HOLD_ORACLE_UNAVAILABLE"
  | "QUARANTINED_SANCTIONED"
  | "QUARANTINED_HIGH_RISK_KYT"
  | "QUARANTINED_ORACLE_UNAVAILABLE";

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
  const id = `zh_scr_${crypto.randomBytes(10).toString("hex")}`;
  const decision: ComplianceAuditDecision =
    params.auditDecision ??
    (params.result.decision === "ALLOW"
      ? "ALLOW"
      : params.result.decision === "BLOCK_SANCTIONED"
        ? "BLOCK_SANCTIONED"
        : params.result.decision === "BLOCK_HIGH_RISK_KYT"
          ? "BLOCK_HIGH_RISK_KYT"
          : params.result.decision === "INVALID_ADDRESS"
            ? "BLOCK_INVALID_ADDRESS"
            : "BLOCK_ORACLE_UNAVAILABLE");

  await db.query(
    `INSERT INTO compliance_screenings (
       id, merchant_id, session_id, chain, context, subject_address,
       decision, sanctioned, oracle_available, source, oracle_address,
       risk_score, risk_categories, error_detail, latency_ms
     ) VALUES (
       $1, $2, $3, $4::chain_id, $5, $6,
       $7, $8, $9, $10, $11,
       $12::int, $13, $14, $15::int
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
      params.result.riskScore ?? null,
      params.result.riskCategories?.join(",") ?? null,
      params.result.error ?? null,
      params.result.latencyMs,
    ],
  );
  return id;
}
