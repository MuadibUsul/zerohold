"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

interface WebhookEventRow {
  id: string;
  session_id: string | null;
  event_type: string;
  payload_json: Record<string, unknown>;
  signature_header: string | null;
  status: string;
  attempts: number;
  max_attempts: number;
  last_http_status: number | null;
  last_error: string | null;
  created_at: string;
}

export default function DashboardDevelopersWebhooksPage() {
  const [me, setMe] = useState<{
    publishable_key: string | null;
    api_key_prefix: string;
    demo_secret_key?: string;
    webhook_url: string | null;
    webhook_secret: string;
  } | null>(null);
  const [rolledSecretKey, setRolledSecretKey] = useState<string | null>(null);
  const [webhookUrlInput, setWebhookUrlInput] = useState("");
  const [events, setEvents] = useState<WebhookEventRow[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<WebhookEventRow | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadDevelopersData = useCallback(async () => {
    const meRes = await apiFetch<{
      merchant: {
        publishable_key: string | null;
        api_key_prefix: string;
        demo_secret_key?: string;
        webhook_url: string | null;
        webhook_secret: string;
      };
    }>("/v1/merchants/me");
    setMe(meRes.merchant);
    setWebhookUrlInput(meRes.merchant.webhook_url ?? "");

    const whRes = await apiFetch<{ events: WebhookEventRow[] }>("/v1/webhooks");
    setEvents(whRes.events);
    if (whRes.events[0] && !selectedEvent) {
      setSelectedEvent(whRes.events[0]);
    }
  }, [selectedEvent]);

  useEffect(() => {
    loadDevelopersData().catch(() => {});
  }, []);

  async function handleRollKeys() {
    setBusyAction("roll");
    try {
      const res = await apiFetch<{ publishable_key: string; secret_key: string }>(
        "/v1/merchants/api-keys/roll",
        { method: "POST" },
      );
      setRolledSecretKey(res.secret_key);
      window.localStorage.setItem("zerohold_secret_key", res.secret_key);
      await loadDevelopersData();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveWebhookUrl(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("url");
    try {
      await apiFetch("/v1/webhooks/endpoint", {
        method: "POST",
        body: JSON.stringify({ webhook_url: webhookUrlInput }),
      });
      await loadDevelopersData();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTestWebhook() {
    setBusyAction("test");
    try {
      await apiFetch("/v1/webhooks/test", { method: "POST" });
      await loadDevelopersData();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReplay(eventId: string) {
    setBusyAction(eventId);
    try {
      await apiFetch(`/v1/webhooks/${eventId}/replay`, { method: "POST" });
      await loadDevelopersData();
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stripe-ink">
          Developers, API Keys & Stripe-Compatible Webhooks
        </h1>
        <p className="text-xs text-stripe-muted mt-0.5">
          SHA-256 hashed API keys, HMAC-SHA256 webhook signatures (<code className="text-stripe-blurple">t=…,v1=…</code>), and 8-tier exponential backoff (<code className="text-stripe-slate">10s → 24h</code>).
        </p>
      </div>

      {/* API Keys Card */}
      <div className="rounded-2xl bg-white border border-stripe-border p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-stripe-ink">Standard API Keys</h2>
          <button
            type="button"
            onClick={handleRollKeys}
            disabled={busyAction === "roll"}
            className="rounded-lg border border-stripe-border hover:border-stripe-blurple px-3 py-1.5 text-xs font-semibold text-stripe-ink transition"
          >
            {busyAction === "roll" ? "Rolling…" : "Roll API Key"}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl bg-stripe-canvas border border-stripe-border p-3.5">
            <div className="text-stripe-muted font-semibold mb-1">Publishable Key</div>
            <code className="font-mono text-stripe-ink break-all">
              {me?.publishable_key ?? "pk_live_..."}
            </code>
          </div>
          <div className="rounded-xl bg-stripe-canvas border border-stripe-border p-3.5">
            <div className="text-stripe-muted font-semibold mb-1">Secret Key (SHA-256 Stored)</div>
            <code className="font-mono text-stripe-blurple break-all">
              {rolledSecretKey ?? me?.demo_secret_key ?? `${me?.api_key_prefix ?? "sk_live_"}••••••••••••••••`}
            </code>
          </div>
        </div>
      </div>

      {/* Webhook Endpoint & Signing Secret */}
      <div className="rounded-2xl bg-white border border-stripe-border p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-stripe-ink">Webhook Destination & Signing Secret</h2>
            <p className="text-xs text-stripe-muted">
              Retry policy: 10s → 1m → 5m → 30m → 2h → 6h → 12h → 24h (8 attempts)
            </p>
          </div>
          <button
            type="button"
            onClick={handleSendTestWebhook}
            disabled={busyAction === "test"}
            className="rounded-full bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-semibold text-xs px-4 py-2 transition shadow-sm"
          >
            {busyAction === "test" ? "Delivering…" : "Send Signed Test Webhook"}
          </button>
        </div>

        <form onSubmit={handleSaveWebhookUrl} className="flex flex-col sm:flex-row gap-2.5 text-xs">
          <input
            value={webhookUrlInput}
            onChange={(e) => setWebhookUrlInput(e.target.value)}
            placeholder="https://your-saas.com/api/webhooks/zerohold"
            className="flex-1 rounded-lg border border-stripe-border px-3 py-2 font-mono"
          />
          <button
            type="submit"
            className="rounded-lg bg-stripe-ink text-white font-semibold px-4 py-2"
          >
            Save Endpoint
          </button>
        </form>

        <div className="text-xs text-stripe-slate">
          Signing Secret: <code className="font-mono bg-stripe-canvas px-2 py-1 rounded border border-stripe-border">{me?.webhook_secret}</code>
        </div>
      </div>

      {/* Webhook Events Delivery & Replay Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-stripe-border shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stripe-border font-bold text-xs text-stripe-ink">
            Webhook Delivery Logs (Click to inspect payload & HMAC header)
          </div>
          <div className="divide-y divide-stripe-border">
            {events.map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedEvent(ev)}
                className={`px-5 py-3.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition ${
                  selectedEvent?.id === ev.id ? "bg-indigo-50/60" : "hover:bg-stripe-canvas/60"
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        ev.status === "DELIVERED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {ev.last_http_status ?? ev.status}
                    </span>
                    <span className="font-mono font-semibold text-stripe-ink">{ev.event_type}</span>
                  </div>
                  <div className="font-mono text-[11px] text-stripe-muted mt-0.5">
                    {ev.id} · Attempt {ev.attempts}/{ev.max_attempts}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReplay(ev.id);
                  }}
                  disabled={busyAction === ev.id}
                  className="rounded-lg border border-stripe-border bg-white hover:border-stripe-blurple px-2.5 py-1 text-[11px] font-semibold text-stripe-ink"
                >
                  {busyAction === ev.id ? "Replaying…" : "↻ Replay"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-stripe-ink text-slate-200 p-5 shadow-sm text-xs space-y-3">
          <div className="font-bold text-stripe-cyan">
            Selected Event Inspector ({selectedEvent?.id ?? "None"})
          </div>
          {selectedEvent ? (
            <>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  Zerohold-Signature Header
                </div>
                <code className="block rounded-lg bg-black/40 p-2.5 font-mono text-[11px] break-all text-emerald-300">
                  {selectedEvent.signature_header ?? "Pending delivery"}
                </code>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  JSON Event Body
                </div>
                <pre className="rounded-lg bg-black/40 p-3 font-mono text-[11px] overflow-x-auto max-h-72 leading-relaxed">
                  {JSON.stringify(selectedEvent.payload_json, null, 2)}
                </pre>
              </div>
            </>
          ) : (
            <p className="text-slate-400">Select an event to inspect its HMAC signature and JSON body.</p>
          )}
        </div>
      </div>
    </div>
  );
}
