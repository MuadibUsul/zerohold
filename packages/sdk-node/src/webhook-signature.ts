import crypto from "node:crypto";

export interface ZeroholdWebhookEvent<TData = Record<string, unknown>> {
  id: string;
  object: "event";
  api_version: "2026-12-01";
  created: number;
  type:
    | "checkout.session.completed"
    | "checkout.session.underpaid"
    | "checkout.session.expired"
    | "checkout.session.compliance_hold"
    | "credit.balance.low"
    | "subscription.charged"
    | string;
  data: {
    object: TData;
  };
}

export function signZeroholdWebhook(
  payload: string,
  secret: string,
  timestampUnix = Math.floor(Date.now() / 1000),
): string {
  const signedPayload = `${timestampUnix}.${payload}`;
  const v1 = crypto.createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  return `t=${timestampUnix},v1=${v1}`;
}

export function verifyZeroholdWebhook(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader || !secret) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((pair) => {
      const idx = pair.indexOf("=");
      if (idx === -1) return ["", ""];
      return [pair.slice(0, idx).trim(), pair.slice(idx + 1).trim()];
    }),
  ) as Record<string, string | undefined>;

  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isFinite(timestamp) || !signature || !/^[0-9a-fA-F]{64}$/.test(signature)) {
    return false;
  }

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const a = Buffer.from(signature, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function constructZeroholdWebhookEvent<TData = Record<string, unknown>>(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds = 300,
): ZeroholdWebhookEvent<TData> {
  if (!verifyZeroholdWebhook(rawBody, signatureHeader, secret, toleranceSeconds)) {
    throw new Error("ZeroholdSignatureVerificationError: Webhook signature verification failed");
  }
  return JSON.parse(rawBody) as ZeroholdWebhookEvent<TData>;
}
