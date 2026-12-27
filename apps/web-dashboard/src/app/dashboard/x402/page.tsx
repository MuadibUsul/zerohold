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

interface X402AgentSessionRow {
  id: string;
  payer_address: string;
  chain: string;
  funding_tx_hash: string;
  initial_micro_usd: string;
  remaining_micro_usd: string;
  calls_count: number;
  status: string;
  expires_at: string;
}

export default function DashboardSubscriptionsAndX402Page() {
  const [subs, setSubs] = useState<SubscriptionRow[]>([]);
  const [receipts, setReceipts] = useState<X402ReceiptRow[]>([]);
  const [agentSessions, setAgentSessions] = useState<X402AgentSessionRow[]>([]);
  const [subPlan, setSubPlan] = useState("Enterprise Safe Multisig Auto-Renew");
  const [subAmount, setSubAmount] = useState("249.00");
  const [subWallet, setSubWallet] = useState("0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
  const [testing402, setTesting402] = useState(false);
  const [testingBurst, setTestingBurst] = useState(false);

  const loadAll = useCallback(async () => {
    const sRes = await apiFetch<{ subscriptions: SubscriptionRow[] }>("/v1/subscriptions");
    setSubs(sRes.subscriptions);
    const xRes = await apiFetch<{ receipts: X402ReceiptRow[] }>("/v1/x402/receipts");
    setReceipts(xRes.receipts);
    const sessRes = await apiFetch<{ sessions: X402AgentSessionRow[] }>("/v1/x402/sessions").catch(
      () => ({ sessions: [] }),
    );
    setAgentSessions(sessRes.sessions);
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
        customer_email: "treasury@enterprise-safe.ai",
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

  async function triggerSub2msSessionBurst() {
    setTestingBurst(true);
    try {
      await fetch(`${API_URL}/v1/demo/x402-session-burst`, {
        method: "POST",
        credentials: "include",
      });
      await loadAll();
    } finally {
      setTestingBurst(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            ERC-1271 Smart Mandates &amp; Sub-2ms x402 Agent Passes
          </h1>
          <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-zh-emeraldDark">
            SignatureChecker + Session Pass v3
          </span>
        </div>
        <p className="text-xs text-zh-muted mt-0.5">
          Universal EOA + <code className="text-zh-emeraldDark">ERC-1271</code> Safe/Passkey recurring billing (<code className="font-mono">executeBatchSubscriptionCharges</code>) and zero-gas pre-funded HTTP 402 AI agent streams.
        </p>
      </div>

      {/* Sub-2ms Pre-Funded x402 Agent Session Passes */}
      <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-zh-obsidian">
              High-Frequency x402 Agent Session Passes (<code className="font-mono text-xs text-zh-emeraldDark">zh_x402_sess_</code>)
            </h2>
            <p className="text-xs text-zh-slate">
              1 direct on-chain USDC settlement into your cold wallet mints a SHA-256 bearer pass powering 1,000+ sub-2ms zero-gas MCP calls.
            </p>
          </div>
          <button
            type="button"
            disabled={testingBurst}
            onClick={triggerSub2msSessionBurst}
            className="rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs px-4 py-2 transition"
          >
            {testingBurst ? "Streaming 3 Calls…" : "⚡ Simulate $1.00 Pass + 3x Sub-2ms Burst"}
          </button>
        </div>

        {agentSessions.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {agentSessions.slice(0, 4).map((sess) => {
              const initUsd = Number(sess.initial_micro_usd) / 1_000_000;
              const remUsd = Number(sess.remaining_micro_usd) / 1_000_000;
              return (
                <div key={sess.id} className="rounded-xl bg-zh-canvas border border-zh-border p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-zh-obsidian">{sess.id}</div>
                    <div className="font-mono text-[11px] text-zh-muted mt-0.5">
                      Payer: {sess.payer_address.slice(0, 12)}… · {sess.calls_count} calls metered
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-zh-emeraldDark">
                      ${remUsd.toFixed(3)} / ${initUsd.toFixed(2)}
                    </div>
                    <span className="text-[10px] uppercase font-semibold text-zh-slate">{sess.status}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl bg-zh-canvas border border-zh-border/80 px-4 py-3 text-xs text-zh-muted">
            No active x402 Session Passes yet. Click <strong>Simulate $1.00 Pass + 3x Sub-2ms Burst</strong> (in Sandbox) or call <code className="font-mono">POST /v1/x402/sessions</code>.
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Permissionless Open-Keeper Recurring Subscriptions (EOA + ERC-1271) */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-zh-obsidian">
            ERC-1271 &amp; EOA Open-Keeper Mandates (ZeroholdSubscriptionRouter)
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
              <label className="block font-semibold mb-1">
                Subscriber Address (EOA, Safe Multisig, or Passkey Smart Account)
              </label>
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
              + Authorize ERC-1271 / EIP-712 SubscriptionMandate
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
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-zh-obsidian">
                Real-Time x402 Metering Ledger
              </h2>
              <p className="text-xs text-zh-muted">
                Single-tx proofs &amp; sub-2ms Session Pass deductions ($0.005/call)
              </p>
            </div>
            <button
              type="button"
              disabled={testing402}
              onClick={triggerLiveAgent402Call}
              className="rounded-full bg-white hover:bg-zh-canvas border border-zh-border text-zh-obsidian font-semibold text-xs px-3.5 py-1.5 transition"
            >
              {testing402 ? "Executing…" : "Single-Tx Proof"}
            </button>
          </div>

          <div className="divide-y divide-zh-border max-h-[340px] overflow-y-auto">
            {receipts.map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-mono font-semibold text-zh-obsidian">{r.resource_path}</div>
                  <div className="font-mono text-[11px] text-zh-muted">
                    {r.nonce.includes(":call_") ? "⚡ Session Pass" : "⛓ On-Chain Proof"} · {r.nonce.slice(0, 20)}…
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono font-bold tabular-nums px-2.5 py-0.5 text-[11px]">
                  +${(Number(r.price_usd_micro) / 1_000_000).toFixed(3)} USDC
                </span>
              </div>
            ))}
            {receipts.length === 0 && (
              <p className="text-xs text-zh-muted py-6 text-center">
                Simulate an Agent Session Burst or Single-Tx Proof to inspect live HTTP 402 telemetry.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
