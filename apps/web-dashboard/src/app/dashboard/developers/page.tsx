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
    webhook_url: string | null;
    webhook_secret_preview: string;
  } | null>(null);
  const [rolledSecretKey, setRolledSecretKey] = useState<string | null>(null);
  const [webhookUrlInput, setWebhookUrlInput] = useState("");
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [events, setEvents] = useState<WebhookEventRow[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<WebhookEventRow | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadDevelopersData = useCallback(async () => {
    const meRes = await apiFetch<{
      merchant: {
        publishable_key: string | null;
        api_key_prefix: string;
        webhook_url: string | null;
        webhook_secret_preview: string;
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
      await loadDevelopersData();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveWebhookUrl(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("url");
    setWebhookError(null);
    try {
      await apiFetch("/v1/webhooks/endpoint", {
        method: "POST",
        body: JSON.stringify({ webhook_url: webhookUrlInput }),
      });
      await loadDevelopersData();
    } catch (err: unknown) {
      setWebhookError(err instanceof Error ? err.message : String(err));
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
        <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
          Developers, Native API Keys &amp; HMAC Webhooks
        </h1>
        <p className="text-xs text-zh-muted mt-0.5">
          SHA-256 hashed <code>zh_mk_</code> keys, <code>Zerohold-Signature</code> HMAC-SHA256 headers (<code className="text-zh-emeraldDark">t=…,v1=…</code>), quarantine suppression, and 8-tier exponential backoff.
        </p>
      </div>

      {/* API Keys Card */}
      <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-zh-obsidian">Zerohold Native API Keys</h2>
          <button
            type="button"
            onClick={handleRollKeys}
            disabled={busyAction === "roll"}
            className="rounded-lg border border-zh-border hover:border-zh-obsidian px-3 py-1.5 text-xs font-semibold text-zh-obsidian transition"
          >
            {busyAction === "roll" ? "Rolling…" : "Roll API Key"}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl bg-zh-canvas border border-zh-border p-3.5">
            <div className="text-zh-muted font-semibold mb-1">Publishable Key</div>
            <code className="font-mono text-zh-obsidian break-all">
              {me?.publishable_key ?? "zh_pk_live_..."}
            </code>
          </div>
          <div className="rounded-xl bg-zh-canvas border border-zh-border p-3.5">
            <div className="text-zh-muted font-semibold mb-1">
              {rolledSecretKey ? "New Secret Key (Copy Now — Shown Once)" : "Merchant Secret Key (SHA-256 Stored)"}
            </div>
            <code className="font-mono text-zh-emeraldDark break-all">
              {rolledSecretKey ?? `${me?.api_key_prefix ?? "zh_mk_live_"}••••••••••••••••`}
            </code>
          </div>
        </div>
      </div>

      {/* Webhook Endpoint & Signing Secret */}
      <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-zh-obsidian">Webhook Destination &amp; Signing Secret</h2>
            <p className="text-xs text-zh-muted">
              Retry policy: 10s → 1m → 5m → 30m → 2h → 6h → 12h → 24h (8 attempts) · SSRF &amp; Quarantine protected
            </p>
          </div>
          <button
            type="button"
            onClick={handleSendTestWebhook}
            disabled={busyAction === "test"}
            className="rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs px-4 py-2 transition shadow-sm"
          >
            {busyAction === "test" ? "Delivering…" : "Send Signed Test Webhook"}
          </button>
        </div>

        {webhookError && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {webhookError}
          </div>
        )}

        <form onSubmit={handleSaveWebhookUrl} className="flex flex-col sm:flex-row gap-2.5 text-xs">
          <input
            value={webhookUrlInput}
            onChange={(e) => setWebhookUrlInput(e.target.value)}
            placeholder="https://your-saas.com/api/webhooks/zerohold"
            className="flex-1 rounded-lg border border-zh-border px-3 py-2 font-mono"
          />
          <button
            type="submit"
            className="rounded-lg bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold px-4 py-2 transition"
          >
            Save Endpoint
          </button>
        </form>

        <div className="text-xs text-zh-slate">
          Signing Secret (Masked after creation):{" "}
          <code className="font-mono bg-zh-canvas px-2 py-1 rounded border border-zh-border">
            {me?.webhook_secret_preview ?? "zh_whsec_••••••••"}
          </code>
        </div>
      </div>

      {/* Webhook Events Delivery & Replay Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zh-border font-bold text-xs text-zh-obsidian">
            Webhook Delivery Logs (Click to inspect payload &amp; Zerohold-Signature header)
          </div>
          <div className="divide-y divide-zh-border">
            {events.map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedEvent(ev)}
                className={`px-5 py-3.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition ${
                  selectedEvent?.id === ev.id ? "bg-zh-emeraldSoft/80" : "hover:bg-zh-canvas/60"
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        ev.status === "DELIVERED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {ev.last_http_status ?? ev.status}
                    </span>
                    <span className="font-mono font-semibold text-zh-obsidian">{ev.event_type}</span>
                  </div>
                  <div className="font-mono text-[11px] text-zh-muted mt-0.5">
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
                  className="rounded-lg border border-zh-border bg-white hover:border-zh-obsidian px-2.5 py-1 text-[11px] font-semibold text-zh-obsidian"
                >
                  {busyAction === ev.id ? "Replaying…" : "↻ Replay"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-zh-obsidian text-slate-200 p-5 shadow-sm text-xs space-y-3">
          <div className="font-mono font-bold text-emerald-400">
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
