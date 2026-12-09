import { NextResponse, type NextRequest } from "next/server";

const DEFAULT_BLOCKED_COUNTRIES = [
  "KP",
  "IR",
  "CU",
  "SY",
  "RU",
  "BY",
  "CN",
];

const DEFAULT_BLOCKED_REGIONS = [
  "US-NY",
  "UA-43",
  "UA-14",
  "UA-09",
  "RU-CR",
  "CRIMEA",
  "DNR",
  "LNR",
];

function parseCsvSet(raw: string | undefined, defaults: string[]): Set<string> {
  const items = raw && raw.trim().length > 0 ? raw.split(",") : defaults;
  return new Set(items.map((x) => x.trim().toUpperCase()).filter(Boolean));
}

function renderRestrictedHtml(label: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>451 Unavailable For Legal Reasons — Zerohold Checkout</title>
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
    <h1>Checkout Unavailable in Your Jurisdiction</h1>
    <p>Zerohold non-custodial checkout routing interfaces are not offered in detected jurisdiction <code>${label}</code> in accordance with applicable sanctions and regional regulatory exclusions.</p>
    <p>If you believe this determination was reached in error (for example, due to VPN routing), disconnect any proxy and retry from a permitted jurisdiction.</p>
  </main>
</body>
</html>`;
}

export function proxy(request: NextRequest) {
  const blockedCountries = parseCsvSet(
    process.env.GEO_BLOCKED_COUNTRIES,
    DEFAULT_BLOCKED_COUNTRIES,
  );
  const blockedRegions = parseCsvSet(
    process.env.GEO_BLOCKED_REGIONS,
    DEFAULT_BLOCKED_REGIONS,
  );

  const rawCountry =
    request.headers.get("cf-ipcountry") ??
    request.headers.get("x-vercel-ip-country") ??
    request.headers.get("cloudfront-viewer-country") ??
    request.headers.get("x-geo-country");

  const rawRegion =
    request.headers.get("cf-region-code") ??
    request.headers.get("x-vercel-ip-country-region") ??
    request.headers.get("cloudfront-viewer-country-region") ??
    request.headers.get("x-geo-region");

  const country =
    rawCountry && !["XX", "T1", "UNKNOWN"].includes(rawCountry.trim().toUpperCase())
      ? rawCountry.trim().toUpperCase()
      : null;
  const region = rawRegion ? rawRegion.trim().toUpperCase() : null;
  const composite =
    country && region
      ? region.startsWith(`${country}-`)
        ? region
        : `${country}-${region}`
      : region;

  if (
    (country && blockedCountries.has(country)) ||
    (composite && blockedRegions.has(composite)) ||
    (region && blockedRegions.has(region))
  ) {
    const label = composite ?? country ?? "RESTRICTED";
    return new NextResponse(renderRestrictedHtml(label), {
      status: 451,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
