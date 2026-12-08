import crypto from "node:crypto";

export interface Zerohold402Options {
  /** Per-call price in USD (e.g. 0.005 for $0.005 per AI / MCP invocation) */
  priceUsd: number;
  /** Merchant public receiving wallet on Base or Solana */
  merchantWallet?: string;
  /** Preferred settlement chain (defaults to "base") */
  chain?: "base" | "arbitrum" | "solana";
  /** Optional Zerohold secret API key + gateway URL for remote cryptographic settlement verification */
  apiKey?: string;
  apiBaseUrl?: string;
  /** Optional custom verifier callback for offline / custom agent verification */
  verifyReceipt?: (receipt: Agent402PaymentPayload) => Promise<boolean> | boolean;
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

/**
 * Helper used by AI Agents / MCP Clients to encode an x402 payment proof header after executing
 * an atomic Base / Solana micropayment.
 */
export function encodeAgent402PaymentHeader(payload: Agent402PaymentPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeAgent402PaymentHeader(headerValue: string): Agent402PaymentPayload | null {
  try {
    const json = Buffer.from(headerValue.trim(), "base64url").toString("utf8");
    const parsed = JSON.parse(json) as Agent402PaymentPayload;
    if (
      parsed.protocol !== "x402-zerohold-v1" ||
      !parsed.nonce ||
      !parsed.payerAddress ||
      !parsed.txHashOrSignature
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 3-line Web Fetch / Next.js App Router / MCP HTTP 402 micropayment gatekeeper:
 *   export const POST = withZerohold402({ priceUsd: 0.005 })(async (req) => Response.json({ answer: "..." }));
 */
export function withZerohold402(options: Zerohold402Options) {
  const priceMicroUsd = BigInt(Math.round(options.priceUsd * 1_000_000));
  if (priceMicroUsd <= 0n) {
    throw new Error("withZerohold402: priceUsd must be >= 0.000001");
  }
  const chain = options.chain ?? "base";
  const merchantWallet =
    options.merchantWallet ?? "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
  const consumedNonces = new Set<string>();

  return function wrapFetchHandler<TReq extends Request>(
    handler: (req: TReq, payment: Agent402PaymentPayload) => Promise<Response> | Response,
  ) {
    return async function gatedHandler(req: TReq): Promise<Response> {
      const paymentHeader = req.headers.get("x-zerohold-402-payment");
      const url = new URL(req.url, "http://localhost");

      if (!paymentHeader) {
        const challenge: Zerohold402Challenge = {
          protocol: "x402-zerohold-v1",
          chain,
          token: "USDC",
          priceUsd: options.priceUsd.toFixed(6).replace(/0+$/, "").replace(/\.$/, ""),
          priceMicroUsd: priceMicroUsd.toString(),
          merchantWallet,
          nonce: `x402_${crypto.randomBytes(12).toString("hex")}`,
          resource: url.pathname,
          expiresAtUnix: Math.floor(Date.now() / 1000) + 300,
        };

        return new Response(
          JSON.stringify({
            error: {
              code: "payment_required",
              message: `HTTP 402 Payment Required: pay ${challenge.priceUsd} USDC on ${chain} and retry with X-Zerohold-402-Payment header.`,
              challenge,
            },
          }),
          {
            status: 402,
            headers: {
              "content-type": "application/json",
              "www-authenticate": `Zerohold402 chain="${chain}", token="USDC", amount="${challenge.priceUsd}", recipient="${merchantWallet}"`,
              "x-zerohold-402-challenge": Buffer.from(JSON.stringify(challenge), "utf8").toString(
                "base64url",
              ),
            },
          },
        );
      }

      const decoded = decodeAgent402PaymentHeader(paymentHeader);
      if (!decoded || BigInt(decoded.priceMicroUsd) < priceMicroUsd) {
        return new Response(
          JSON.stringify({
            error: {
              code: "invalid_402_payment",
              message: "Malformed or insufficient X-Zerohold-402-Payment proof.",
            },
          }),
          { status: 402, headers: { "content-type": "application/json" } },
        );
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

      if (options.verifyReceipt) {
        const ok = await options.verifyReceipt(decoded);
        if (!ok) {
          return new Response(
            JSON.stringify({ error: { code: "unverified_402_receipt", message: "Receipt verification rejected." } }),
            { status: 402, headers: { "content-type": "application/json" } },
          );
        }
      } else if (options.apiBaseUrl && options.apiKey) {
        const verifyRes = await fetch(`${options.apiBaseUrl.replace(/\/$/, "")}/v1/x402/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${options.apiKey}`,
          },
          body: JSON.stringify({
            ...decoded,
            resourcePath: url.pathname,
            requiredMicroUsd: priceMicroUsd.toString(),
          }),
        });
        if (!verifyRes.ok) {
          return new Response(await verifyRes.text(), {
            status: 402,
            headers: { "content-type": "application/json" },
          });
        }
      }

      consumedNonces.add(decoded.nonce);
      const response = await handler(req, decoded);
      response.headers.set("x-zerohold-402-receipt", decoded.nonce);
      return response;
    };
  };
}
