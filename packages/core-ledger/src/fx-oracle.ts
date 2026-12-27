import {
  getCurrencySpec,
  SUPPORTED_PRESENTMENT_CURRENCIES,
  type SupportedCurrencyCode,
} from "./multi-currency.js";

const DEFAULT_FX_FEED_URL = "https://open.er-api.com/v6/latest/USD";
const FX_FETCH_TIMEOUT_MS = 3500;

export interface LiveFxSnapshot {
  ratesMicroUsdPerMajor: Record<SupportedCurrencyCode, bigint>;
  source: "LIVE_FEED" | "REFERENCE_FALLBACK";
  spreadBps: number;
  updatedAt: string;
}

let cachedSnapshot: LiveFxSnapshot | null = null;

function resolveSpreadBps(explicit?: number): number {
  const raw =
    explicit !== undefined
      ? explicit
      : process.env.FX_SPREAD_BPS !== undefined && process.env.FX_SPREAD_BPS.trim() !== ""
        ? Number(process.env.FX_SPREAD_BPS)
        : 0;
  if (!Number.isFinite(raw) || raw < -500 || raw > 1000) {
    return 0;
  }
  return Math.trunc(raw);
}

function buildDefaultRatesMap(): Record<SupportedCurrencyCode, bigint> {
  const codes = Object.keys(SUPPORTED_PRESENTMENT_CURRENCIES) as SupportedCurrencyCode[];
  const out = {} as Record<SupportedCurrencyCode, bigint>;
  for (const code of codes) {
    out[code] = SUPPORTED_PRESENTMENT_CURRENCIES[code].defaultFxMicroUsdPerMajor;
  }
  return out;
}

function buildReferenceFallbackSnapshot(spreadBps = 0): LiveFxSnapshot {
  return {
    ratesMicroUsdPerMajor: buildDefaultRatesMap(),
    source: "REFERENCE_FALLBACK",
    spreadBps,
    updatedAt: new Date().toISOString(),
  };
}

function cloneSnapshot(snapshot: LiveFxSnapshot): LiveFxSnapshot {
  return {
    ratesMicroUsdPerMajor: { ...snapshot.ratesMicroUsdPerMajor },
    source: snapshot.source,
    spreadBps: snapshot.spreadBps,
    updatedAt: snapshot.updatedAt,
  };
}

/**
 * Fetches live USD base FX rates from a commercial JSON feed (default 3500ms timeout)
 * and converts each supported presentment currency into exact integer micro-USD per 1 major unit:
 *   microUsdPerMajor = round((1_000_000 / rate) * (10_000 + spreadBps) / 10_000)
 * USD is strictly invariant at 1_000_000n.
 * On any HTTP, timeout, or schema error, gracefully falls back to REFERENCE_FALLBACK.
 */
export async function refreshLiveFxRates(options?: {
  feedUrl?: string;
  spreadBps?: number;
  fetchImpl?: typeof fetch;
}): Promise<LiveFxSnapshot> {
  const feedUrl = (options?.feedUrl ?? process.env.FX_FEED_URL ?? DEFAULT_FX_FEED_URL).trim();
  const spreadBps = resolveSpreadBps(options?.spreadBps);
  const fetchFn = options?.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FX_FETCH_TIMEOUT_MS);

  try {
    const response = await fetchFn(feedUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      const fallback = buildReferenceFallbackSnapshot(spreadBps);
      cachedSnapshot = fallback;
      return cloneSnapshot(fallback);
    }

    const payload = (await response.json()) as {
      rates?: Record<string, unknown>;
      conversion_rates?: Record<string, unknown>;
    };
    const rawRates = payload?.rates ?? payload?.conversion_rates;
    if (!rawRates || typeof rawRates !== "object") {
      const fallback = buildReferenceFallbackSnapshot(spreadBps);
      cachedSnapshot = fallback;
      return cloneSnapshot(fallback);
    }

    const nextRates = buildDefaultRatesMap();
    nextRates.USD = 1_000_000n;

    const codes = Object.keys(SUPPORTED_PRESENTMENT_CURRENCIES) as SupportedCurrencyCode[];
    let parsedCount = 0;

    for (const code of codes) {
      if (code === "USD") continue;
      const candidate = rawRates[code];
      if (typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0) {
        const microFloat = ((1_000_000 / candidate) * (10_000 + spreadBps)) / 10_000;
        const microRounded = Math.round(microFloat);
        if (Number.isFinite(microRounded) && microRounded >= 1) {
          nextRates[code] = BigInt(microRounded);
          parsedCount += 1;
        }
      }
    }

    if (parsedCount === 0) {
      const fallback = buildReferenceFallbackSnapshot(spreadBps);
      cachedSnapshot = fallback;
      return cloneSnapshot(fallback);
    }

    const liveSnapshot: LiveFxSnapshot = {
      ratesMicroUsdPerMajor: nextRates,
      source: "LIVE_FEED",
      spreadBps,
      updatedAt: new Date().toISOString(),
    };
    cachedSnapshot = liveSnapshot;
    return cloneSnapshot(liveSnapshot);
  } catch {
    const fallback = buildReferenceFallbackSnapshot(spreadBps);
    cachedSnapshot = fallback;
    return cloneSnapshot(fallback);
  } finally {
    clearTimeout(timer);
  }
}

export function getActiveFxSnapshot(): LiveFxSnapshot {
  if (!cachedSnapshot) {
    return buildReferenceFallbackSnapshot(resolveSpreadBps());
  }
  return cloneSnapshot(cachedSnapshot);
}

export function getEffectiveFxMicroUsd(currency: SupportedCurrencyCode): bigint {
  const spec = getCurrencySpec(currency);
  if (spec.code === "USD") {
    return 1_000_000n;
  }
  const snapshot = getActiveFxSnapshot();
  return snapshot.ratesMicroUsdPerMajor[spec.code] ?? spec.defaultFxMicroUsdPerMajor;
}

export function resetFxOracleCache(): void {
  cachedSnapshot = null;
}
