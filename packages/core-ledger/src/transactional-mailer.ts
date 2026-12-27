import crypto from "node:crypto";

const EMAIL_DISPATCH_TIMEOUT_MS = 4000;
const DEFAULT_FROM_EMAIL = "Zerohold Security <noreply@zeroholdpay.com>";

export interface SendTransactionalEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  category:
    | "WALLET_SECURITY_ALERT"
    | "API_KEY_RECOVERY_OTP"
    | "SETTLEMENT_RECEIPT"
    | "PLAN_UPGRADE";
}

export interface SendTransactionalEmailResult {
  delivered: boolean;
  provider: "RESEND_API" | "EMAIL_WEBHOOK" | "DRY_RUN_LOG";
  messageId: string | null;
  error?: string;
}

/**
 * Dispatches transactional operational & security emails (OTP recovery, treasury wallet binding alerts,
 * cryptographic settlement receipts, and SaaS plan confirmations).
 * Never throws: degrades gracefully to DRY_RUN_LOG when no external email credentials are configured.
 */
export async function sendTransactionalEmail(
  input: SendTransactionalEmailInput,
  options?: {
    resendApiKey?: string;
    fromEmail?: string;
    webhookUrl?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<SendTransactionalEmailResult> {
  const resendApiKey = (options?.resendApiKey ?? process.env.RESEND_API_KEY ?? "").trim();
  const fromEmail = (options?.fromEmail ?? process.env.EMAIL_FROM ?? DEFAULT_FROM_EMAIL).trim();
  const webhookUrl = (options?.webhookUrl ?? process.env.EMAIL_WEBHOOK_URL ?? "").trim();
  const fetchFn = options?.fetchImpl ?? fetch;

  if (resendApiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMAIL_DISPATCH_TIMEOUT_MS);
    try {
      const response = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html !== undefined ? { html: input.html } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        return {
          delivered: false,
          provider: "RESEND_API",
          messageId: null,
          error: `Resend HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 200)}` : ""}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: unknown };
      return {
        delivered: true,
        provider: "RESEND_API",
        messageId: typeof data.id === "string" ? data.id : null,
      };
    } catch (err: unknown) {
      return {
        delivered: false,
        provider: "RESEND_API",
        messageId: null,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (webhookUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMAIL_DISPATCH_TIMEOUT_MS);
    try {
      const response = await fetchFn(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: input.to,
          subject: input.subject,
          text: input.text,
          ...(input.html !== undefined ? { html: input.html } : {}),
          category: input.category,
          sent_at: new Date().toISOString(),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        return {
          delivered: false,
          provider: "EMAIL_WEBHOOK",
          messageId: null,
          error: `Email webhook HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 200)}` : ""}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as {
        id?: unknown;
        messageId?: unknown;
      };
      const msgId =
        typeof data.messageId === "string"
          ? data.messageId
          : typeof data.id === "string"
            ? data.id
            : `wh_${crypto.randomBytes(6).toString("hex")}`;
      return {
        delivered: true,
        provider: "EMAIL_WEBHOOK",
        messageId: msgId,
      };
    } catch (err: unknown) {
      return {
        delivered: false,
        provider: "EMAIL_WEBHOOK",
        messageId: null,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    delivered: false,
    provider: "DRY_RUN_LOG",
    messageId: `dryrun_${crypto.randomBytes(8).toString("hex")}`,
  };
}
