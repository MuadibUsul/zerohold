import crypto from "node:crypto";
import { decryptSecret, formatMicroUsd } from "@zerohold/core-ledger";
import type { DbClientLike, DbPoolLike } from "@zerohold/db";
import { signZeroholdWebhook, type ZeroholdWebhookEvent } from "@zerohold/sdk";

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
      | "checkout.session.compliance_hold";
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
    paid_at: string | null;
  }>(
    `SELECT id, merchant_id, client_reference_id, amount_usd_micro::text, locked_chain::text,
            locked_token, merchant_recipient_address, rail::text, expected_raw_amount::text,
            fee_raw_amount::text, paid_raw_amount::text, status::text, confirmations,
            customer_email, description, metadata_json, webhook_enqueued, compliance_hold_reason, paid_at::text
     FROM checkout_sessions
     WHERE id = $1`,
    [input.sessionId],
  );

  const s = res.rows[0];
  if (!s) return null;
  if (input.eventType === "checkout.session.completed" && s.webhook_enqueued) {
    return null;
  }
  if (input.eventType === "checkout.session.compliance_hold") {
    const existingHold = await client.query<{ id: string }>(
      `SELECT id FROM webhook_events WHERE session_id = $1 AND event_type = 'checkout.session.compliance_hold' LIMIT 1`,
      [input.sessionId],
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

  const eventId = `evt_live_${crypto.randomBytes(12).toString("hex")}`;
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
        status: s.status,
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
  const eventId = `evt_live_${crypto.randomBytes(12).toString("hex")}`;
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

  constructor(
    private readonly db: DbPoolLike,
    options?: { fetchImpl?: typeof fetch },
  ) {
    this.fetchFn = options?.fetchImpl ?? fetch;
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
      payload_json: Record<string, unknown>;
      attempts: number;
      max_attempts: number;
      webhook_url: string | null;
      webhook_secret_encrypted: string;
    }>(
      `SELECT we.id, we.merchant_id, we.payload_json, we.attempts, we.max_attempts,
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
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const response = await this.fetchFn(ev.webhook_url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Zerohold-Webhook/1.0 (+https://zerohold.dev/webhooks)",
          "zerohold-signature": signatureHeader,
          "stripe-signature": signatureHeader, // Dual header for 1:1 Stripe migration compatibility
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.status >= 200 && response.status < 300) {
        await this.db.query(
          `UPDATE webhook_events
           SET status = 'DELIVERED',
               signature_header = $1,
               attempts = $2,
               last_http_status = $3,
               last_error = NULL,
               delivered_at = NOW()
           WHERE id = $4`,
          [signatureHeader, attemptNum, response.status, eventId],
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
  ) {
    if (attemptNum >= maxAttempts) {
      await this.db.query(
        `UPDATE webhook_events
         SET status = 'FAILED', signature_header = $1, attempts = $2,
             last_http_status = $3, last_error = $4
         WHERE id = $5`,
        [signatureHeader, attemptNum, httpStatus, errorMessage, eventId],
      );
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

  async processDueWebhooks(limit = 20): Promise<number> {
    const due = await this.db.query<{ id: string }>(
      `SELECT id
       FROM webhook_events
       WHERE status IN ('PENDING', 'RETRYING')
         AND next_retry_at <= NOW()
       ORDER BY next_retry_at ASC
       LIMIT $1`,
      [limit],
    );
    for (const row of due.rows) {
      await this.deliverSingleEvent(row.id);
    }
    return due.rows.length;
  }
}
