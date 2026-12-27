import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import {
  decryptSecret,
  formatMicroUsd,
  formatPresentmentMinor,
  sendOpsAlert,
} from "@zerohold/core-ledger";
import type { DbClientLike, DbPoolLike } from "@zerohold/db";
import { signZeroholdWebhook, type ZeroholdWebhookEvent } from "@zerohold/sdk";

const BLOCKED_INTERNAL_HOSTNAMES = new Set([
  "localhost",
  "postgres",
  "redis",
  "api-gateway",
  "worker-indexer",
  "web-dashboard",
  "checkout-hosted",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  // Unwrap IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:169.254.169.254
  if (normalized.startsWith("::ffff:")) {
    const v4Part = normalized.slice(7);
    if (net.isIPv4(v4Part)) return isPrivateOrReservedIp(v4Part);
    // Hex form ::ffff:7f00:1
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v4Part);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1]!, 16);
      const lo = parseInt(hexMatch[2]!, 16);
      return isPrivateOrReservedIp(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`,
      );
    }
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    const [a = 0, b = 0] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 Cloud IMDS / link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 Docker & RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // fc00::/7 ULA
    if (
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    ) {
      return true; // fe80::/10 link-local
    }
    if (normalized.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

/**
 * SSRF Guard (HIGH-01): Validates webhook destination URLs before persistence and before delivery.
 * Blocks private RFC1918 networks, loopback, cloud metadata (169.254.169.254), internal container names,
 * non-HTTP(S) schemes, and embedded credentials. Allows the in-process demo sink ONLY when explicitly enabled
 * in non-production sandbox mode.
 */
export async function assertSafeWebhookUrl(
  rawUrl: string,
  options?: {
    allowInProcessDemoSink?: boolean;
    resolveDns?: boolean;
  },
): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid webhook URL format");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Webhook URL must not contain embedded credentials");
  }

  const isProd = process.env.NODE_ENV === "production";
  const isInProcessDemoSink =
    !isProd &&
    (options?.allowInProcessDemoSink ?? true) &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
    parsed.pathname === "/v1/demo/webhook-sink";

  if (isInProcessDemoSink) {
    return parsed.toString();
  }

  if (isProd && parsed.protocol !== "https:") {
    throw new Error("Webhook URL must use https:// in production");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Webhook URL must use https:// (or http:// in non-production)");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    BLOCKED_INTERNAL_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new Error(`SSRF Guard: Webhook destination hostname "${host}" is restricted`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`SSRF Guard: Private, loopback, or metadata IP "${host}" is forbidden`);
    }
    return parsed.toString();
  }

  if (options?.resolveDns ?? true) {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0) {
      throw new Error(`SSRF Guard: Unable to resolve webhook hostname "${host}"`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(
          `SSRF Guard: Hostname "${host}" resolved to restricted internal IP`,
        );
      }
    }
  }

  return parsed.toString();
}

/**
 * Exact 8-attempt exponential backoff schedule from engineering spec Section 7.5:
 * 10s -> 1m -> 5m -> 30m -> 2h -> 6h -> 12h -> 24h
 */
export const WEBHOOK_BACKOFF_SECONDS = [10, 60, 300, 1800, 7200, 21600, 43200, 86400] as const;

export async function enqueueSessionWebhookEvent(
  client: DbClientLike,
  input: {
    sessionId: string;
    eventType:
      | "checkout.session.completed"
      | "checkout.session.underpaid"
      | "checkout.session.expired"
      | "checkout.session.compliance_hold"
      | "checkout.session.compliance_quarantined";
  },
): Promise<string | null> {
  const res = await client.query<{
    id: string;
    merchant_id: string;
    client_reference_id: string | null;
    amount_usd_micro: string;
    locked_chain: string | null;
    locked_token: string | null;
    merchant_recipient_address: string | null;
    rail: string | null;
    expected_raw_amount: string | null;
    fee_raw_amount: string | null;
    paid_raw_amount: string;
    status: string;
    confirmations: number;
    customer_email: string | null;
    description: string | null;
    metadata_json: Record<string, unknown>;
    webhook_enqueued: boolean;
    compliance_hold_reason: string | null;
    presentment_currency: string | null;
    presentment_amount_minor: string | null;
    invoice_number: string | null;
    payment_link_id: string | null;
    paid_at: string | null;
  }>(
    `SELECT id, merchant_id, client_reference_id, amount_usd_micro::text, locked_chain::text,
            locked_token, merchant_recipient_address, rail::text, expected_raw_amount::text,
            fee_raw_amount::text, paid_raw_amount::text, status::text, confirmations,
            customer_email, description, metadata_json, webhook_enqueued, compliance_hold_reason,
            COALESCE(presentment_currency, 'USD') AS presentment_currency,
            presentment_amount_minor::text, invoice_number, payment_link_id,
            paid_at::text
     FROM checkout_sessions
     WHERE id = $1`,
    [input.sessionId],
  );

  const s = res.rows[0];
  if (!s) return null;
  // Workstream 4.3: Strictly suppress checkout.session.completed on quarantined or held sessions!
  if (
    input.eventType === "checkout.session.completed" &&
    (s.webhook_enqueued || s.status === "COMPLIANCE_QUARANTINED" || s.status === "COMPLIANCE_HOLD")
  ) {
    return null;
  }
  if (
    input.eventType === "checkout.session.compliance_hold" ||
    input.eventType === "checkout.session.compliance_quarantined"
  ) {
    const existingHold = await client.query<{ id: string }>(
      `SELECT id FROM webhook_events WHERE session_id = $1 AND event_type = $2 LIMIT 1`,
      [input.sessionId, input.eventType],
    );
    if (existingHold.rows.length > 0) return null;
  }

  const txRes = await client.query<{ tx_hash: string; payer_address: string }>(
    `SELECT tx_hash, payer_address
     FROM onchain_payments
     WHERE session_id = $1 AND orphaned = FALSE
     ORDER BY block_number DESC
     LIMIT 1`,
    [input.sessionId],
  );

  const presCurrency = s.presentment_currency ?? "USD";
  const presDisplay = s.presentment_amount_minor
    ? formatPresentmentMinor(BigInt(s.presentment_amount_minor), presCurrency)
    : `$${formatMicroUsd(BigInt(s.amount_usd_micro), 2)} USD`;

  const eventId = `zh_evt_live_${crypto.randomBytes(12).toString("hex")}`;
  const payload: ZeroholdWebhookEvent = {
    id: eventId,
    object: "event",
    api_version: "2026-12-01",
    created: Math.floor(Date.now() / 1000),
    type: input.eventType,
    data: {
      object: {
        id: s.id,
        object: "checkout.session",
        merchant_id: s.merchant_id,
        client_reference_id: s.client_reference_id,
        invoice_number: s.invoice_number,
        payment_link_id: s.payment_link_id,
        status: s.status,
        presentment_currency: presCurrency,
        presentment_display: presDisplay,
        amount_usd: formatMicroUsd(BigInt(s.amount_usd_micro), 2),
        amount_usd_micro: s.amount_usd_micro,
        chain: s.locked_chain,
        token: s.locked_token,
        rail: s.rail,
        merchant_recipient_address: s.merchant_recipient_address,
        expected_raw_amount: s.expected_raw_amount,
        fee_raw_amount: s.fee_raw_amount,
        paid_raw_amount: s.paid_raw_amount,
        confirmations: s.confirmations,
        tx_hash: txRes.rows[0]?.tx_hash ?? null,
        payer_address: txRes.rows[0]?.payer_address ?? null,
        customer_email: s.customer_email,
        description: s.description,
        compliance_hold_reason: s.compliance_hold_reason,
        metadata: s.metadata_json ?? {},
        paid_at: s.paid_at,
      },
    },
  };

  await client.query(
    `INSERT INTO webhook_events (id, merchant_id, session_id, event_type, payload_json, status, next_retry_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'PENDING', NOW())`,
    [eventId, s.merchant_id, s.id, input.eventType, JSON.stringify(payload)],
  );

  if (input.eventType === "checkout.session.completed") {
    await client.query(`UPDATE checkout_sessions SET webhook_enqueued = TRUE WHERE id = $1`, [s.id]);
  }

  return eventId;
}

export async function enqueueLowCreditWebhookEvent(
  client: DbClientLike,
  merchantId: string,
  balanceMicroUsd: bigint,
): Promise<string> {
  const eventId = `zh_evt_live_${crypto.randomBytes(12).toString("hex")}`;
  const payload: ZeroholdWebhookEvent = {
    id: eventId,
    object: "event",
    api_version: "2026-12-01",
    created: Math.floor(Date.now() / 1000),
    type: "credit.balance.low",
    data: {
      object: {
        merchant_id: merchantId,
        credit_balance_usd: formatMicroUsd(balanceMicroUsd, 2),
        credit_balance_micro_usd: balanceMicroUsd.toString(),
        threshold_usd: "2.00",
        message:
          "Credit Tank fell below $2.00. Top up via ZeroholdRouter to keep Exchange Direct Transfer (Rail B) active. Wallet Connect (Rail A) never consumes Credit.",
      },
    },
  };

  await client.query(
    `INSERT INTO webhook_events (id, merchant_id, event_type, payload_json, status, next_retry_at)
     VALUES ($1, $2, 'credit.balance.low', $3::jsonb, 'PENDING', NOW())`,
    [eventId, merchantId, JSON.stringify(payload)],
  );
  return eventId;
}

export class WebhookDeliveryEngine {
  private readonly fetchFn: typeof fetch;
  private readonly hasCustomFetch: boolean;
  private readonly workerId: string;

  constructor(
    private readonly db: DbPoolLike,
    options?: { fetchImpl?: typeof fetch; workerId?: string },
  ) {
    this.fetchFn = options?.fetchImpl ?? fetch;
    this.hasCustomFetch = Boolean(options?.fetchImpl);
    this.workerId = options?.workerId ?? `zh_whw_${crypto.randomBytes(4).toString("hex")}`;
  }

  async deliverSingleEvent(eventId: string): Promise<{
    delivered: boolean;
    status: string;
    httpStatus: number | null;
    attempts: number;
  }> {
    const res = await this.db.query<{
      id: string;
      merchant_id: string;
      session_id: string | null;
      event_type: string;
      payload_json: Record<string, unknown>;
      attempts: number;
      max_attempts: number;
      webhook_url: string | null;
      webhook_secret_encrypted: string;
    }>(
      `SELECT we.id, we.merchant_id, we.session_id, we.event_type,
              we.payload_json, we.attempts, we.max_attempts,
              m.webhook_url, m.webhook_secret_encrypted
       FROM webhook_events we
       JOIN merchants m ON m.id = we.merchant_id
       WHERE we.id = $1`,
      [eventId],
    );

    const ev = res.rows[0];
    if (!ev) {
      throw new Error(`Webhook event ${eventId} not found`);
    }

    const rawBody = JSON.stringify(ev.payload_json);
    const secret = decryptSecret(ev.webhook_secret_encrypted);
    const signatureHeader = signZeroholdWebhook(rawBody, secret);
    const attemptNum = ev.attempts + 1;

    if (!ev.webhook_url) {
      await this.db.query(
        `UPDATE webhook_events
         SET signature_header = $1, attempts = $2, status = 'FAILED',
             last_error = 'Merchant webhook_url not configured'
         WHERE id = $3`,
        [signatureHeader, attemptNum, eventId],
      );
      return { delivered: false, status: "FAILED", httpStatus: null, attempts: attemptNum };
    }

    try {
      await assertSafeWebhookUrl(ev.webhook_url, {
        allowInProcessDemoSink: process.env.NODE_ENV !== "production",
        resolveDns: !this.hasCustomFetch,
      });

      const startDeliveryMs = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const response = await this.fetchFn(ev.webhook_url, {
        method: "POST",
        redirect: "error", // HIGH-01: Never follow 30x redirects into internal metadata / RFC1918 targets
        headers: {
          "content-type": "application/json",
          "user-agent": "Zerohold-Webhook/3.0 (+https://zeroholdpay.com/webhooks)",
          "zerohold-signature": signatureHeader,
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Math.max(1, Math.round(performance.now() - startDeliveryMs));

      if (response.status >= 200 && response.status < 300) {
        await this.db.query(
          `UPDATE webhook_events
           SET status = 'DELIVERED',
               signature_header = $1,
               attempts = $2,
               last_http_status = $3,
               last_error = NULL,
               delivery_latency_ms = $5::int,
               delivered_at = NOW()
           WHERE id = $4`,
          [signatureHeader, attemptNum, response.status, eventId, latencyMs],
        );
        return {
          delivered: true,
          status: "DELIVERED",
          httpStatus: response.status,
          attempts: attemptNum,
        };
      }

      return await this.scheduleBackoffRetry(
        eventId,
        signatureHeader,
        attemptNum,
        ev.max_attempts,
        response.status,
        `HTTP ${response.status}`,
        ev.merchant_id,
        ev.session_id,
        ev.event_type,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return await this.scheduleBackoffRetry(
        eventId,
        signatureHeader,
        attemptNum,
        ev.max_attempts,
        null,
        msg,
        ev.merchant_id,
        ev.session_id,
        ev.event_type,
      );
    }
  }

  private async scheduleBackoffRetry(
    eventId: string,
    signatureHeader: string,
    attemptNum: number,
    maxAttempts: number,
    httpStatus: number | null,
    errorMessage: string,
    merchantId?: string | null,
    sessionId?: string | null,
    eventType?: string,
  ) {
    if (attemptNum >= maxAttempts) {
      await this.db.query(
        `UPDATE webhook_events
         SET status = 'FAILED', signature_header = $1, attempts = $2,
             last_http_status = $3, last_error = $4
         WHERE id = $5`,
        [signatureHeader, attemptNum, httpStatus, errorMessage, eventId],
      );
      sendOpsAlert({
        severity: "WARN",
        category: "WEBHOOK_TERMINAL_FAILURE",
        title: `Webhook ${eventId} exhausted ${attemptNum}/${maxAttempts} delivery attempts`,
        detail: `Event ${eventType ?? "webhook"} (${eventId}) entered terminal FAILED state: ${errorMessage}`,
        merchantId: merchantId ?? null,
        sessionId: sessionId ?? null,
      }).catch(() => {});
      return { delivered: false, status: "FAILED", httpStatus, attempts: attemptNum };
    }

    const backoffSeconds =
      WEBHOOK_BACKOFF_SECONDS[Math.min(attemptNum - 1, WEBHOOK_BACKOFF_SECONDS.length - 1)] ?? 86400;

    await this.db.query(
      `UPDATE webhook_events
       SET status = 'RETRYING',
           signature_header = $1,
           attempts = $2,
           last_http_status = $3,
           last_error = $4,
           next_retry_at = NOW() + ($5::text || ' seconds')::interval
       WHERE id = $6`,
      [signatureHeader, attemptNum, httpStatus, errorMessage, String(backoffSeconds), eventId],
    );
    return { delivered: false, status: "RETRYING", httpStatus, attempts: attemptNum };
  }

  /**
   * Concurrency-safe distributed webhook claiming using FOR UPDATE SKIP LOCKED.
   * Prevents multi-instance worker clusters from double-delivering the same webhook event,
   * while automatically reclaiming stale crashed leases older than 2 minutes.
   */
  async processDueWebhooks(limit = 20): Promise<number> {
    const client = await this.db.connect();
    let claimedIds: string[] = [];
    try {
      await client.query("BEGIN");
      const due = await client.query<{ id: string }>(
        `WITH due AS (
           SELECT id
           FROM webhook_events
           WHERE (status IN ('PENDING', 'RETRYING') AND next_retry_at <= NOW())
              OR (status = 'PROCESSING' AND claimed_at <= NOW() - INTERVAL '2 minutes')
           ORDER BY next_retry_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE webhook_events we
         SET status = 'PROCESSING',
             claimed_at = NOW(),
             claimed_by = $2
         FROM due
         WHERE we.id = due.id
         RETURNING we.id`,
        [limit, this.workerId],
      );
      claimedIds = due.rows.map((r) => r.id);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    for (const id of claimedIds) {
      await this.deliverSingleEvent(id);
    }
    return claimedIds.length;
  }
}
