"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface PublicPaymentLink {
  id: string;
  merchant_name: string;
  title: string;
  description: string | null;
  presentment_currency: string;
  presentment_display: string;
  amount_usd: string;
  active: boolean;
}

export default function HostedReusablePaymentLinkPage() {
  const params = useParams<{ linkId: string }>();
  const router = useRouter();
  const linkId = params.linkId;

  const [link, setLink] = useState<PublicPaymentLink | null>(null);
  const [customerEmail, setCustomerEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [spawning, setSpawning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!linkId) return;
    fetch(`${API_URL}/v1/payment-links/${encodeURIComponent(linkId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Payment link not found or inactive.");
        return (await res.json()) as PublicPaymentLink;
      })
      .then(setLink)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [linkId]);

  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    if (!linkId) return;
    setSpawning(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/v1/payment-links/${encodeURIComponent(linkId)}/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customer_email: customerEmail.trim() || undefined }),
      });
      const data = (await res.json()) as { session_id?: string; error?: { message?: string } };
      if (!res.ok || !data.session_id) {
        throw new Error(data.error?.message ?? "Unable to initialize checkout session.");
      }
      router.push(`/c/${data.session_id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setSpawning(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zh-canvas flex items-center justify-center p-6">
        <div className="text-sm text-zh-slate">Loading payment link…</div>
      </main>
    );
  }

  if (!link) {
    return (
      <main className="min-h-screen bg-zh-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border p-8 text-center space-y-2">
          <div className="text-lg font-semibold text-zh-obsidian">Payment Link Unavailable</div>
          <p className="text-xs text-zh-slate">{error ?? "This payment link does not exist."}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zh-canvas flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border shadow-zh-checkout p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-full bg-zh-obsidian text-white text-xs font-bold flex items-center justify-center">
              {link.merchant_name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <div className="text-sm font-semibold text-zh-obsidian">{link.merchant_name}</div>
              <div className="font-mono text-[10px] text-zh-emeraldDark font-semibold uppercase">
                0% Custody · Direct Settlement
              </div>
            </div>
          </div>
          <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-zh-emeraldDark">
            {link.presentment_currency}
          </span>
        </div>

        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zh-obsidian">{link.title}</h1>
          {link.description && (
            <p className="text-xs text-zh-slate mt-1 leading-relaxed">{link.description}</p>
          )}

          <div className="mt-4 rounded-xl bg-zh-canvas border border-zh-border p-4">
            <div className="text-[11px] font-medium text-zh-muted">Total Amount</div>
            <div className="font-mono text-3xl font-semibold tabular-nums text-zh-obsidian mt-0.5">
              {link.presentment_display}
            </div>
            {link.presentment_currency !== "USD" && (
              <div className="font-mono text-xs text-zh-emeraldDark mt-1">
                Locked integer FX → ${link.amount_usd} USDC / USDT equiv.
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleStartSession} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold text-zh-obsidian mb-1">
              Email for Cryptographic Receipt <span className="font-normal text-zh-muted">(Optional)</span>
            </label>
            <input
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="finance@yourcompany.com"
              className="w-full rounded-xl border border-zh-border px-3.5 py-2.5 text-zh-obsidian focus:outline-none focus:border-zh-emerald"
            />
          </div>

          <button
            type="submit"
            disabled={spawning}
            className="w-full rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-sm py-3.5 px-6 transition shadow-sm disabled:opacity-60"
          >
            {spawning ? "Allocating Isolated Session…" : "Select Network & Pay Directly →"}
          </button>
        </form>

        <div className="pt-3 border-t border-zh-border text-[11px] text-zh-muted text-center">
          Supports MetaMask, Rabby, Phantom, Safe Multisig &amp; Binance/OKX transfers across 5 mainnets.
        </div>
      </div>
    </main>
  );
}
