import crypto from "node:crypto";

const DEFAULT_402_BLOCKED_COUNTRIES = new Set(["KP", "IR", "CU", "SY", "RU", "BY", "CN"]);
const DEFAULT_402_BLOCKED_REGIONS = new Set([
  "US-NY",
  "UA-43",
  "UA-14",
  "UA-09",
  "RU-CR",
  "CRIMEA",
  "DNR",
  "LNR",
]);

export interface Zerohold402Options {
  /** Per-call price in USD (e.g. 0.005 for $0.005 per AI / MCP invocation) */
  priceUsd: number;
  /** Merchant public receiving wallet on Base or Solana */
  merchantWallet?: string;
  /** Preferred settlement chain (defaults to "base") */
  chain?: "base" | "arbitrum" | "solana";
  /** Zerohold merchant API key (zh_mk_...) + gateway URL for remote settlement verification */
  apiKey?: string;
  apiBaseUrl?: string;
  /** Custom cryptographic receipt verifier callback (one of verifyReceipt, verifySessionPass, or apiKey+apiBaseUrl is REQUIRED) */
  verifyReceipt?: (receipt: Agent402PaymentPayload) => Promise<boolean> | boolean;
  /**
   * Optional sub-2ms pre-funded Agent Session Pass verifier (`X-Zerohold-402-Session: zh_x402_pass_...`).
   * Allows 1 on-chain USDC settlement to power thousands of zero-gas, sub-millisecond MCP/API tool calls.
   */
  verifySessionPass?: (input: {
    sessionToken: string;
    requiredMicroUsd: bigint;
    resourcePath: string;
  }) => Promise<{ allowed: boolean; payerAddress?: string; remainingMicroUsd?: string; reason?: string }>;
  /**
   * Optional pre-proof compliance screener invoked BEFORE validating payment proofs or unlocking resources.
   * Returning `{ allowed: false }` immediately yields `403 Forbidden`.
   */
  screenPayer?: (
    payerAddress: string,
    chain: "base" | "arbitrum" | "solana",
  ) => Promise<{ allowed: boolean; reason?: string }>;
  /** Terms of Service URL emitted in HTTP 402 `Link` header (`rel="terms-of-service"`). */
  termsUrl?: string;
  /** Require `X-Zerohold-Terms-Accept: v1` header when submitting payment proofs (default true). */
  requireTermsAcceptHeader?: boolean;
  /** Enforce HTTP 451 Geo-IP restrictions on incoming agent calls (default true). */
  enforceGeoIp?: boolean;
  /** Optional HMAC secret for stateless challenge verification across multi-node clusters */
  challengeSecret?: string;
}

export interface Zerohold402Challenge {
  protocol: "x402-zerohold-v1";
  chain: "base" | "arbitrum" | "solana";
  token: "USDC";
  priceUsd: string;
  priceMicroUsd: string;
  merchantWallet: string;
  nonce: string;
  resource: string;
  termsUrl: string;
  requiredTermsHeader: "X-Zerohold-Terms-Accept: v1";
  supportsSessionPass?: boolean;
  sessionPassHeader?: "X-Zerohold-402-Session";
  expiresAtUnix: number;
}

export interface Agent402PaymentPayload {
  protocol: "x402-zerohold-v1";
  nonce: string;
  chain: "base" | "arbitrum" | "solana";
  payerAddress: string;
  priceMicroUsd: string;
  txHashOrSignature: string;
  timestampUnix: number;
}

export function encodeAgent402PaymentHeader(payload: Agent402PaymentPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/**
 * Client helper constructing compliant x402 headers (automatically injects `X-Zerohold-Terms-Accept: v1`).
 */
export function buildAgent402RequestHeaders(
  payload: Agent402PaymentPayload,
  options?: { termsVersion?: string },
): Record<string, string> {
  return {
    "x-zerohold-402-payment": encodeAgent402PaymentHeader(payload),
    "x-zerohold-terms-accept": options?.termsVersion ?? "v1",
  };
}

/**
 * Client helper constructing sub-2ms zero-gas x402 Session Pass headers (`X-Zerohold-402-Session`).
 */
export function buildAgent402SessionHeaders(
  sessionPassToken: string,
  options?: { termsVersion?: string },
): Record<string, string> {
  return {
    "x-zerohold-402-session": sessionPassToken.trim(),
    "x-zerohold-terms-accept": options?.termsVersion ?? "v1",
  };
}

export function decodeAgent402PaymentHeader(headerValue: string): Agent402PaymentPayload | null {
  try {
    const json = Buffer.from(headerValue.trim(), "base64url").toString("utf8");
    const parsed = JSON.parse(json) as Agent402PaymentPayload;
    if (
      parsed.protocol !== "x402-zerohold-v1" ||
      !parsed.nonce ||
      !parsed.payerAddress ||
      !parsed.txHashOrSignature ||
      !/^\d+$/.test(String(parsed.priceMicroUsd))
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function check402GeoHeaders(headers: Headers): Response | null {
  const blockedCountries = process.env.GEO_BLOCKED_COUNTRIES
    ? new Set(
        process.env.GEO_BLOCKED_COUNTRIES.split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
      )
    : DEFAULT_402_BLOCKED_COUNTRIES;
  const blockedRegions = process.env.GEO_BLOCKED_REGIONS
    ? new Set(
        process.env.GEO_BLOCKED_REGIONS.split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
      )
    : DEFAULT_402_BLOCKED_REGIONS;

  const rawCountry =
    headers.get("cf-ipcountry") ??
    headers.get("x-vercel-ip-country") ??
    headers.get("cloudfront-viewer-country");
  const rawRegion =
    headers.get("cf-region-code") ??
    headers.get("x-vercel-ip-country-region") ??
    headers.get("cloudfront-viewer-country-region");

  const country = rawCountry ? rawCountry.trim().toUpperCase() : null;
  const region = rawRegion ? rawRegion.trim().toUpperCase() : null;
  const composite =
    country && region ? (region.startsWith(`${country}-`) ? region : `${country}-${region}`) : region;

  if (
    (country && blockedCountries.has(country)) ||
    (composite && blockedRegions.has(composite)) ||
    (region && blockedRegions.has(region))
  ) {
    return new Response(
      JSON.stringify({
        error: {
          code: "geo_restricted_jurisdiction",
          status: 451,
          country,
          region: composite,
          message: "Service unavailable in this jurisdiction due to regional compliance restrictions.",
        },
      }),
      { status: 451, headers: { "content-type": "application/json" } },
    );
  }
  return null;
}

/**
 * Fail-closed HTTP 402 machine-to-machine micropayment gatekeeper:
 * - Enforces HTTP 451 Geo-IP restrictions.
 * - Emits `Link: <.../legal/terms>; rel="terms-of-service"` in 402 challenges and requires `X-Zerohold-Terms-Accept: v1`.
 * - Screens AI Agent payerAddress via `screenPayer` BEFORE validating payment proofs (`403 Forbidden` on failure).
 * - Signs challenge nonces with HMAC bound to `(resource, chain, merchantWallet, priceMicroUsd, expiresAtUnix)`.
 */
export function withZerohold402(options: Zerohold402Options) {
  const priceMicroUsd = BigInt(Math.round(options.priceUsd * 1_000_000));
  if (priceMicroUsd <= 0n) {
    throw new Error("withZerohold402: priceUsd must be >= 0.000001");
  }
  if (!options.verifyReceipt && !options.verifySessionPass && !(options.apiBaseUrl && options.apiKey)) {
    throw new Error(
      "withZerohold402: Fail-closed — you must configure either verifyReceipt, verifySessionPass, or apiKey + apiBaseUrl to verify on-chain settlement.",
    );
  }
  if (!options.merchantWallet && process.env.NODE_ENV === "production") {
    throw new Error("withZerohold402: merchantWallet is required in production.");
  }

  const chain = options.chain ?? "base";
  const merchantWallet =
    options.merchantWallet ?? "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
  const termsUrl = options.termsUrl ?? "https://zeroholdpay.com/legal/terms";
  const requireTermsHeader = options.requireTermsAcceptHeader ?? true;
  const enforceGeoIp = options.enforceGeoIp ?? true;
  const hmacSecret = options.challengeSecret ?? crypto.randomBytes(32).toString("hex");

  const consumedNonces = new Set<string>();
  const issuedChallenges = new Map<
    string,
    { expiresAtUnix: number; resource: string; priceMicroUsd: bigint; chain: string }
  >();

  function signChallengeNonce(
    nonceId: string,
    resource: string,
    expiresAtUnix: number,
  ): string {
    const mac = crypto
      .createHmac("sha256", hmacSecret)
      .update(`${nonceId}|${chain}|${merchantWallet}|${priceMicroUsd.toString()}|${resource}|${expiresAtUnix}`)
      .digest("hex")
      .slice(0, 24);
    return `${nonceId}.${expiresAtUnix}.${mac}`;
  }

  function verifyChallengeNonce(
    signedNonce: string,
    resource: string,
  ): { ok: boolean; reason?: string } {
    const parts = signedNonce.split(".");
    if (parts.length !== 3) {
      return { ok: false, reason: "Unrecognized or un-issued 402 challenge nonce." };
    }
    const [nonceId, expStr, mac] = parts;
    const expiresAtUnix = Number(expStr);
    if (!nonceId || !mac || !Number.isInteger(expiresAtUnix)) {
      return { ok: false, reason: "Malformed challenge nonce." };
    }
    const now = Math.floor(Date.now() / 1000);
    if (now > expiresAtUnix) {
      issuedChallenges.delete(signedNonce);
      return { ok: false, reason: "HTTP 402 payment challenge has expired." };
    }
    const expected = signChallengeNonce(nonceId, resource, expiresAtUnix);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(signedNonce, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, reason: "Challenge nonce signature mismatch for this resource." };
    }
    return { ok: true };
  }

  function pruneExpiredChallenges() {
    if (issuedChallenges.size < 500) return;
    const now = Math.floor(Date.now() / 1000);
    for (const [k, v] of issuedChallenges) {
      if (v.expiresAtUnix < now) issuedChallenges.delete(k);
    }
  }

  return function wrapFetchHandler<TReq extends Request>(
    handler: (req: TReq, payment: Agent402PaymentPayload) => Promise<Response> | Response,
  ) {
    return async function gatedHandler(req: TReq): Promise<Response> {
      if (enforceGeoIp) {
        const geoBlock = check402GeoHeaders(req.headers);
        if (geoBlock) return geoBlock;
      }

      const paymentHeader = req.headers.get("x-zerohold-402-payment");
      const sessionPassHeader = req.headers.get("x-zerohold-402-session")?.trim();
      const url = new URL(req.url, "http://localhost");

      // Fast Path: Sub-2ms Pre-Funded Non-Custodial Agent Session Pass (zh_x402_pass_...)
      if (sessionPassHeader && !paymentHeader) {
        if (requireTermsHeader) {
          const termsHeader = req.headers.get("x-zerohold-terms-accept")?.trim();
          if (termsHeader !== "v1") {
            return new Response(
              JSON.stringify({
                error: {
                  code: "terms_acceptance_required",
                  message: `Missing or unsupported X-Zerohold-Terms-Accept header (expected "v1"; see ${termsUrl}).`,
                },
              }),
              {
                status: 403,
                headers: {
                  "content-type": "application/json",
                  link: `<${termsUrl}>; rel="terms-of-service"`,
                },
              },
            );
          }
        }

        let resolvedPayer = "session_pass_agent";
        let remainingMicro = "0";
        if (options.verifySessionPass) {
          const passCheck = await options.verifySessionPass({
            sessionToken: sessionPassHeader,
            requiredMicroUsd: priceMicroUsd,
            resourcePath: url.pathname,
          });
          if (!passCheck.allowed) {
            return new Response(
              JSON.stringify({
                error: {
                  code: "invalid_or_depleted_402_session",
                  message: passCheck.reason ?? "Agent 402 session pass rejected or budget depleted.",
                },
              }),
              { status: 402, headers: { "content-type": "application/json" } },
            );
          }
          resolvedPayer = passCheck.payerAddress ?? resolvedPayer;
          remainingMicro = passCheck.remainingMicroUsd ?? remainingMicro;
        } else if (options.apiBaseUrl && options.apiKey) {
          const chargeRes = await fetch(
            `${options.apiBaseUrl.replace(/\/$/, "")}/v1/x402/sessions/charge`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${options.apiKey}`,
                "x-zerohold-terms-accept": "v1",
              },
              body: JSON.stringify({
                sessionToken: sessionPassHeader,
                requiredMicroUsd: priceMicroUsd.toString(),
                resourcePath: url.pathname,
              }),
            },
          );
          if (chargeRes.status === 403 || chargeRes.status === 451) {
            return new Response(await chargeRes.text(), {
              status: chargeRes.status,
              headers: { "content-type": "application/json" },
            });
          }
          if (!chargeRes.ok) {
            return new Response(await chargeRes.text(), {
              status: 402,
              headers: { "content-type": "application/json" },
            });
          }
          const chargeJson = (await chargeRes.json()) as {
            payer_address?: string;
            remaining_micro_usd?: string;
          };
          resolvedPayer = chargeJson.payer_address ?? resolvedPayer;
          remainingMicro = chargeJson.remaining_micro_usd ?? remainingMicro;
        } else {
          return new Response(
            JSON.stringify({
              error: {
                code: "session_pass_verifier_unconfigured",
                message: "Session pass verification is not configured on this endpoint.",
              },
            }),
            { status: 402, headers: { "content-type": "application/json" } },
          );
        }

        if (options.screenPayer && resolvedPayer !== "session_pass_agent") {
          const screenRes = await options.screenPayer(resolvedPayer, chain);
          if (!screenRes.allowed) {
            return new Response(
              JSON.stringify({
                error: {
                  code: "compliance_rejected_payer",
                  message: screenRes.reason ?? "Payer wallet rejected by compliance screening.",
                },
              }),
              { status: 403, headers: { "content-type": "application/json" } },
            );
          }
        }

        const syntheticPayload: Agent402PaymentPayload = {
          protocol: "x402-zerohold-v1",
          nonce: `sess_${crypto.randomBytes(8).toString("hex")}`,
          chain,
          payerAddress: resolvedPayer,
          priceMicroUsd: priceMicroUsd.toString(),
          txHashOrSignature: "session_pass_metered",
          timestampUnix: Math.floor(Date.now() / 1000),
        };
        const response = await handler(req, syntheticPayload);
        response.headers.set("x-zerohold-402-remaining-micro-usd", remainingMicro);
        return response;
      }

      if (!paymentHeader) {
        pruneExpiredChallenges();
        const rawNonceId = `zh_x402_${crypto.randomBytes(12).toString("hex")}`;
        const expiresAtUnix = Math.floor(Date.now() / 1000) + 300;
        const signedNonce = signChallengeNonce(rawNonceId, url.pathname, expiresAtUnix);

        issuedChallenges.set(signedNonce, {
          expiresAtUnix,
          resource: url.pathname,
          priceMicroUsd,
          chain,
        });

        const challenge: Zerohold402Challenge = {
          protocol: "x402-zerohold-v1",
          chain,
          token: "USDC",
          priceUsd: options.priceUsd.toFixed(6).replace(/0+$/, "").replace(/\.$/, ""),
          priceMicroUsd: priceMicroUsd.toString(),
          merchantWallet,
          nonce: signedNonce,
          resource: url.pathname,
          termsUrl,
          requiredTermsHeader: "X-Zerohold-Terms-Accept: v1",
          supportsSessionPass: Boolean(options.verifySessionPass || (options.apiBaseUrl && options.apiKey)),
          sessionPassHeader: "X-Zerohold-402-Session",
          expiresAtUnix,
        };

        return new Response(
          JSON.stringify({
            error: {
              code: "payment_required",
              message: `HTTP 402 Payment Required: pay ${challenge.priceUsd} USDC on ${chain} and retry with X-Zerohold-402-Payment and X-Zerohold-Terms-Accept: v1 headers.`,
              challenge,
            },
          }),
          {
            status: 402,
            headers: {
              "content-type": "application/json",
              link: `<${termsUrl}>; rel="terms-of-service"`,
              "www-authenticate": `Zerohold402 chain="${chain}", token="USDC", amount="${challenge.priceUsd}", recipient="${merchantWallet}", terms="${termsUrl}"`,
              "x-zerohold-402-challenge": Buffer.from(JSON.stringify(challenge), "utf8").toString(
                "base64url",
              ),
            },
          },
        );
      }

      if (requireTermsHeader) {
        const termsHeader = req.headers.get("x-zerohold-terms-accept")?.trim();
        if (termsHeader !== "v1") {
          return new Response(
            JSON.stringify({
              error: {
                code: "terms_acceptance_required",
                message: `Missing or unsupported X-Zerohold-Terms-Accept header (expected "v1"; see ${termsUrl}).`,
              },
            }),
            {
              status: 403,
              headers: {
                "content-type": "application/json",
                link: `<${termsUrl}>; rel="terms-of-service"`,
              },
            },
          );
        }
      }

      const decoded = decodeAgent402PaymentHeader(paymentHeader);
      if (!decoded || decoded.chain !== chain || BigInt(decoded.priceMicroUsd) < priceMicroUsd) {
        return new Response(
          JSON.stringify({
            error: {
              code: "invalid_402_payment",
              message: "Malformed, wrong-chain, or insufficient X-Zerohold-402-Payment proof.",
            },
          }),
          { status: 402, headers: { "content-type": "application/json" } },
        );
      }

      // Workstream 5.3: Screen AI Agent payerAddress BEFORE validating payment proof or unlocking resources!
      if (options.screenPayer) {
        const screenRes = await options.screenPayer(decoded.payerAddress, decoded.chain);
        if (!screenRes.allowed) {
          return new Response(
            JSON.stringify({
              error: {
                code: "compliance_rejected_payer",
                message:
                  screenRes.reason ??
                  "Payer wallet rejected by sanctions or KYT compliance screening.",
              },
            }),
            { status: 403, headers: { "content-type": "application/json" } },
          );
        }
      }

      if (consumedNonces.has(decoded.nonce)) {
        return new Response(
          JSON.stringify({
            error: {
              code: "replayed_402_nonce",
              message: "X-Zerohold-402-Payment nonce has already been consumed.",
            },
          }),
          { status: 402, headers: { "content-type": "application/json" } },
        );
      }

      const nonceCheck = verifyChallengeNonce(decoded.nonce, url.pathname);
      if (!nonceCheck.ok) {
        return new Response(
          JSON.stringify({
            error: {
              code: "invalid_402_challenge_nonce",
              message: nonceCheck.reason ?? "Invalid challenge nonce.",
            },
          }),
          { status: 402, headers: { "content-type": "application/json" } },
        );
      }

      if (options.verifyReceipt) {
        const ok = await options.verifyReceipt(decoded);
        if (!ok) {
          return new Response(
            JSON.stringify({
              error: { code: "unverified_402_receipt", message: "Receipt verification rejected." },
            }),
            { status: 402, headers: { "content-type": "application/json" } },
          );
        }
      } else if (options.apiBaseUrl && options.apiKey) {
        const verifyRes = await fetch(`${options.apiBaseUrl.replace(/\/$/, "")}/v1/x402/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${options.apiKey}`,
            "x-zerohold-terms-accept": "v1",
          },
          body: JSON.stringify({
            ...decoded,
            merchantWallet,
            resourcePath: url.pathname,
            requiredMicroUsd: priceMicroUsd.toString(),
          }),
        });
        if (verifyRes.status === 403 || verifyRes.status === 451) {
          return new Response(await verifyRes.text(), {
            status: verifyRes.status,
            headers: { "content-type": "application/json" },
          });
        }
        if (!verifyRes.ok) {
          return new Response(await verifyRes.text(), {
            status: 402,
            headers: { "content-type": "application/json" },
          });
        }
      } else {
        return new Response(
          JSON.stringify({
            error: { code: "verifier_unconfigured", message: "No x402 receipt verifier configured." },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }

      issuedChallenges.delete(decoded.nonce);
      consumedNonces.add(decoded.nonce);
      const response = await handler(req, decoded);
      response.headers.set("x-zerohold-402-receipt", decoded.nonce);
      return response;
    };
  };
}
