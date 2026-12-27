const OPS_ALERT_TIMEOUT_MS = 3500;

export interface OpsAlertEvent {
  severity: "WARN" | "CRITICAL";
  category:
    | "AML_QUARANTINE"
    | "AML_HOLD"
    | "INDEXER_RPC_FAILURE"
    | "WEBHOOK_TERMINAL_FAILURE";
  title: string;
  detail: string;
  merchantId?: string | null;
  sessionId?: string | null;
}

function formatOpsAlertText(event: OpsAlertEvent): string {
  const badge = event.severity === "CRITICAL" ? "[CRITICAL]" : "[WARN]";
  const lines = [
    `${badge} Zerohold Sentinel · ${event.category}`,
    event.title,
    event.detail,
  ];
  if (event.merchantId) {
    lines.push(`Merchant: ${event.merchantId}`);
  }
  if (event.sessionId) {
    lines.push(`Session: ${event.sessionId}`);
  }
  return lines.join("\n");
}

/**
 * Non-blocking real-time operational sentinel dispatcher (3.5s timeout, never throws).
 * Delivers AML quarantine/hold events, RPC failures, and terminal webhook alerts
 * to Telegram Bot API and/or Slack/PagerDuty/Feishu incident webhooks.
 */
export async function sendOpsAlert(
  event: OpsAlertEvent,
  options?: {
    telegramBotToken?: string;
    telegramChatId?: string;
    webhookUrl?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{ sent: boolean; channels: string[] }> {
  const telegramBotToken = (
    options?.telegramBotToken ??
    process.env.OPS_TELEGRAM_BOT_TOKEN ??
    ""
  ).trim();
  const telegramChatId = (
    options?.telegramChatId ??
    process.env.OPS_TELEGRAM_CHAT_ID ??
    ""
  ).trim();
  const webhookUrl = (
    options?.webhookUrl ??
    process.env.OPS_ALERT_WEBHOOK_URL ??
    ""
  ).trim();
  const fetchFn = options?.fetchImpl ?? fetch;

  const text = formatOpsAlertText(event);
  const channels: string[] = [];
  const tasks: Array<Promise<void>> = [];

  if (telegramBotToken && telegramChatId) {
    tasks.push(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OPS_ALERT_TIMEOUT_MS);
        try {
          const res = await fetchFn(
            `https://api.telegram.org/bot${telegramBotToken}/sendMessage`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: telegramChatId,
                text,
                disable_web_page_preview: true,
              }),
              signal: controller.signal,
            },
          );
          if (res.ok) {
            channels.push("telegram");
          }
        } catch {
          // Never throw from operational sentinel dispatcher
        } finally {
          clearTimeout(timer);
        }
      })(),
    );
  }

  if (webhookUrl) {
    tasks.push(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OPS_ALERT_TIMEOUT_MS);
        try {
          const res = await fetchFn(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text,
              severity: event.severity,
              category: event.category,
              title: event.title,
              detail: event.detail,
              merchant_id: event.merchantId ?? null,
              session_id: event.sessionId ?? null,
              timestamp: new Date().toISOString(),
            }),
            signal: controller.signal,
          });
          if (res.ok) {
            channels.push("webhook");
          }
        } catch {
          // Never throw from operational sentinel dispatcher
        } finally {
          clearTimeout(timer);
        }
      })(),
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  return {
    sent: channels.length > 0,
    channels,
  };
}
