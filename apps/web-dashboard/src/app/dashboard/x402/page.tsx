"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";

interface SubscriptionRow {
  id: string;
  subscriber_address: string;
  customer_email: string | null;
  plan_name: string;
  chain: string;
  amount_usd_micro: string;
  status: string;
  current_period_end: string;
  last_charged_tx_hash: string | null;
}

interface X402ReceiptRow {
  id: string;
  resource_path: string;
  chain: string;
  payer_address: string;
  price_usd_micro: string;
  nonce: string;
  created_at: string;
}

export default function DashboardSubscriptionsAndX402Page() {
  const [subs, setSubs] = useState<SubscriptionRow[]>([]);
  const [receipts, setReceipts] = useState<X402ReceiptRow[]>([]);
  const [subPlan, setSubPlan] = useState("Acme Cloud Pro Auto-Renew");
  const [subAmount, setSubAmount] = useState("149.00");
  const [subWallet, setSubWallet] = useState("0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
  const [testing402, setTesting402] = useState(false);

  const loadAll = useCallback(async () => {
    const sRes = await apiFetch<{ subscriptions: SubscriptionRow[] }>("/v1/subscriptions");
    setSubs(sRes.subscriptions);
    const xRes = await apiFetch<{ receipts: X402ReceiptRow[] }>("/v1/x402/receipts");
    setReceipts(xRes.receipts);
  }, []);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  async function createBoundedMandate(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/v1/subscriptions", {
      method: "POST",
      body: JSON.stringify({
        plan_name: subPlan,
        amount_usd: subAmount,
        subscriber_address: subWallet,
        customer_email: "subscriber@agentic.ai",
        chain: "base",
      }),
    });
    await loadAll();
  }

  async function revokeMandate(id: string) {
    await apiFetch(`/v1/subscriptions/${id}/revoke`, { method: "POST" });
    await loadAll();
  }

  async function triggerLiveAgent402Call() {
    setTesting402(true);
    try {
      const r1 = await fetch(`${API_URL}/v1/demo/mcp-ai-inference`, { method: "POST" });
      const b1 = await r1.json();
      const challenge = b1.error.challenge;
      const proof = btoa(
        JSON.stringify({
          protocol: "x402-zerohold-v1",
          nonce: challenge.nonce,
          chain: "base",
          payerAddress: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          priceMicroUsd: challenge.priceMicroUsd,
          txHashOrSignature: `0x402mcp_${Date.now().toString(16)}`,
          timestampUnix: Math.floor(Date.now() / 1000),
        }),
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

      await fetch(`${API_URL}/v1/demo/mcp-ai-inference`, {
        method: "POST",
        headers: {
          "x-zerohold-402-payment": proof,
          "x-zerohold-terms-accept": "v1",
        },
      });
      await loadAll();
    } finally {
      setTesting402(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
          Permissionless Open-Keeper Mandates &amp; AI Agent HTTP 402
        </h1>
        <p className="text-xs text-zh-muted mt-0.5">
          Zero-relayer EIP-712 recurring mandates (<code className="text-zh-emeraldDark">maxAmountPerPeriod</code> + unconditional on-chain <code>revokeMandate()</code>) &amp; compliant x402 agent micropayments.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Permissionless Open-Keeper Recurring Subscriptions */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-zh-obsidian">
            Permissionless Recurring Mandates (ZeroholdSubscriptionRouter)
          </h2>
          <form onSubmit={createBoundedMandate} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Plan Name</label>
                <input
                  required
                  value={subPlan}
                  onChange={(e) => setSubPlan(e.target.value)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Max Per 30d Cap (USD)</label>
                <input
                  required
                  value={subAmount}
                  onChange={(e) => setSubAmount(e.target.value)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Subscriber Wallet</label>
              <input
                required
                value={subWallet}
                onChange={(e) => setSubWallet(e.target.value)}
                className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold px-4 py-2.5 transition"
            >
              + Sign Open-Keeper 30-Day SubscriptionMandate
            </button>
          </form>

          <div className="divide-y divide-zh-border pt-2">
            {subs.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-zh-obsidian">
                    {s.plan_name} · <span className="font-mono">${(Number(s.amount_usd_micro) / 1_000_000).toFixed(2)}/mo</span>
                  </div>
                  <div className="font-mono text-[11px] text-zh-muted">
                    {s.id} · {s.subscriber_address.slice(0, 14)}… · {s.status}
                  </div>
                </div>
                {s.status === "ACTIVE" && (
                  <button
                    type="button"
                    onClick={() => revokeMandate(s.id)}
                    className="rounded-lg border border-red-200 bg-red-50 text-red-700 px-2.5 py-1 text-[11px] font-semibold"
                  >
                    Revoke Mandate
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* AI Agent HTTP 402 Micropayment Receipts */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-zh-obsidian">
                AI Agent HTTP 402 (x402) Micropayment Stream
              </h2>
              <p className="text-xs text-zh-muted">
                $0.005/call · Enforces Geo-IP 451, X-Zerohold-Terms-Accept: v1 &amp; pre-proof payer screening
              </p>
            </div>
            <button
              type="button"
              disabled={testing402}
              onClick={triggerLiveAgent402Call}
              className="rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs px-4 py-2 transition"
            >
              {testing402 ? "Executing…" : "⚡ Simulate Agent Call"}
            </button>
          </div>

          <div className="divide-y divide-zh-border">
            {receipts.map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-mono font-semibold text-zh-obsidian">{r.resource_path}</div>
                  <div className="font-mono text-[11px] text-zh-muted">
                    Nonce: {r.nonce.slice(0, 18)}… · Payer: {r.payer_address.slice(0, 12)}…
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono font-bold tabular-nums px-2.5 py-0.5 text-[11px]">
                  +${(Number(r.price_usd_micro) / 1_000_000).toFixed(3)} USDC
                </span>
              </div>
            ))}
            {receipts.length === 0 && (
              <p className="text-xs text-zh-muted py-6 text-center">
                Click <strong>Simulate Agent Call</strong> to watch live HTTP 402 micropayment receipts stream in.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
