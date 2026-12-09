export const DEFAULT_GEO_BLOCKED_COUNTRIES = [
  "KP", // Democratic People's Republic of Korea
  "IR", // Iran
  "CU", // Cuba
  "SY", // Syria
  "RU", // Russian Federation
  "BY", // Belarus
  "CN", // Mainland China (strict domestic crypto payment enforcement exclusion)
] as const;

export const DEFAULT_GEO_BLOCKED_REGIONS = [
  "US-NY", // New York State (BitLicense jurisdiction exclusion)
  "UA-43", // Crimea
  "UA-14", // Donetsk (DNR)
  "UA-09", // Luhansk (LNR)
  "RU-CR",
  "CRIMEA",
  "DNR",
  "LNR",
] as const;

export interface GeoIpDecision {
  allowed: boolean;
  status: 200 | 451;
  country: string | null;
  region: string | null;
  compositeRegion: string | null;
  reason: string | null;
}

export interface GeoIpCheckOptions {
  blockedCountriesEnv?: string;
  blockedRegionsEnv?: string;
}

function parseCsvSet(raw: string | undefined, defaults: readonly string[]): Set<string> {
  const source =
    raw !== undefined && raw.trim().length > 0
      ? raw.split(",")
      : [...defaults];
  return new Set(
    source
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean),
  );
}

function readHeader(
  headers: Headers | Record<string, string | undefined>,
  name: string,
): string | null {
  if (typeof (headers as Headers).get === "function") {
    const val = (headers as Headers).get(name);
    return val ? val.trim() : null;
  }
  const rec = headers as Record<string, string | undefined>;
  const direct = rec[name] ?? rec[name.toLowerCase()] ?? rec[name.toUpperCase()];
  if (direct) return direct.trim();
  const lowerTarget = name.toLowerCase();
  for (const [k, v] of Object.entries(rec)) {
    if (k.toLowerCase() === lowerTarget && v) {
      return v.trim();
    }
  }
  return null;
}

/**
 * Evaluates edge/CDN geo headers (`CF-IPCountry`, `X-Vercel-IP-Country`, `CF-Region-Code`,
 * `X-Vercel-IP-Country-Region`) against configured country and region restrictions.
 * Returns HTTP 451 decision when a request originates from a restricted jurisdiction.
 */
export function evaluateGeoIpHeaders(
  headers: Headers | Record<string, string | undefined>,
  options?: GeoIpCheckOptions,
): GeoIpDecision {
  const blockedCountries = parseCsvSet(
    options?.blockedCountriesEnv ?? process.env.GEO_BLOCKED_COUNTRIES,
    DEFAULT_GEO_BLOCKED_COUNTRIES,
  );
  const blockedRegions = parseCsvSet(
    options?.blockedRegionsEnv ?? process.env.GEO_BLOCKED_REGIONS,
    DEFAULT_GEO_BLOCKED_REGIONS,
  );

  const rawCountry =
    readHeader(headers, "cf-ipcountry") ??
    readHeader(headers, "x-vercel-ip-country") ??
    readHeader(headers, "cloudfront-viewer-country") ??
    readHeader(headers, "x-geo-country");

  const rawRegion =
    readHeader(headers, "cf-region-code") ??
    readHeader(headers, "x-vercel-ip-country-region") ??
    readHeader(headers, "cloudfront-viewer-country-region") ??
    readHeader(headers, "x-geo-region");

  const country =
    rawCountry && !["XX", "T1", "UNKNOWN"].includes(rawCountry.toUpperCase())
      ? rawCountry.toUpperCase()
      : null;
  const region = rawRegion ? rawRegion.toUpperCase() : null;
  const compositeRegion =
    country && region
      ? region.startsWith(`${country}-`)
        ? region
        : `${country}-${region}`
      : region;

  if (country && blockedCountries.has(country)) {
    return {
      allowed: false,
      status: 451,
      country,
      region,
      compositeRegion,
      reason: `Jurisdiction ${country} is restricted by Zerohold regional compliance policy.`,
    };
  }

  if (
    (compositeRegion && blockedRegions.has(compositeRegion)) ||
    (region && blockedRegions.has(region))
  ) {
    const matched = compositeRegion ?? region ?? "RESTRICTED_REGION";
    return {
      allowed: false,
      status: 451,
      country,
      region,
      compositeRegion,
      reason: `Region ${matched} is restricted by Zerohold regional compliance policy.`,
    };
  }

  return {
    allowed: true,
    status: 200,
    country,
    region,
    compositeRegion,
    reason: null,
  };
}

export function renderGeoRestrictedHtmlNotice(decision: GeoIpDecision): string {
  const label = decision.compositeRegion ?? decision.country ?? "Restricted Region";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>451 Unavailable For Legal Reasons — Zerohold</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0A0F1C; color: #F8FAFC; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 520px; width: 100%; background: #111827; border: 1px solid #1E293B; border-radius: 16px; padding: 32px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45); }
    .badge { display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #10B981; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); padding: 4px 10px; border-radius: 999px; margin-bottom: 16px; }
    h1 { margin: 0 0 12px; font-size: 22px; font-weight: 600; letter-spacing: -0.02em; }
    p { margin: 0 0 14px; font-size: 14px; line-height: 1.65; color: #94A3B8; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #E2E8F0; background: #0A0F1C; padding: 2px 6px; border-radius: 6px; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">HTTP 451 · Regional Compliance Boundary</span>
    <h1>Service Unavailable in Your Jurisdiction</h1>
    <p>Zerohold non-custodial software routing interfaces are not offered in detected jurisdiction <code>${label}</code> in accordance with applicable sanctions and regional regulatory exclusions.</p>
    <p>If you believe this determination was reached in error (for example, due to VPN routing), disconnect any proxy and retry from a permitted jurisdiction.</p>
  </main>
</body>
</html>`;
}
