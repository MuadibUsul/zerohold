"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";

interface SessionItem {
  id: string;
  url: string;
  client_reference_id: string | null;
  customer_email: string | null;
  description: string | null;
  amount_usd: string;
  expected_display_amount: string;
  locked_chain: string | null;
  locked_token: string | null;
  rail: string | null;
  status: string;
  confirmations: number;
  required_confirmations: number;
  tx_hash: string | null;
  payer_address: string | null;
  compliance_hold_reason?: string | null;
  created_at: string;
}

export default function DashboardPaymentsPage() {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [chainFilter, setChainFilter] = useState("ALL");
  const [refundModalSession, setRefundModalSession] = useState<SessionItem | null>(null);
  const [refundTxHash, setRefundTxHash] = useState("");
  const [refundRecipient, setRefundRecipient] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [refundMessage, setRefundMessage] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    const q = new URLSearchParams({ status: statusFilter, chain: chainFilter });
    const data = await apiFetch<{ sessions: SessionItem[] }>(
      `/v1/checkout/sessions?${q.toString()}`,
    );
    setSessions(data.sessions);
  }, [statusFilter, chainFilter]);

  useEffect(() => {
    loadSessions().catch(() => {});
  }, [loadSessions]);

  async function submitRefundRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!refundModalSession) return;
    await apiFetch("/v1/refunds/record", {
      method: "POST",
      body: JSON.stringify({
        session_id: refundModalSession.id,
        chain: refundModalSession.locked_chain ?? "base",
        refund_tx_hash: refundTxHash,
        amount_usd: refundModalSession.amount_usd,
        recipient_address: refundRecipient,
        reason: refundNote,
      }),
    });
    setRefundMessage(`Recorded non-custodial refund tx ${refundTxHash.slice(0, 18)}…`);
    setRefundModalSession(null);
  }

  const activeMerchantId =
    typeof window !== "undefined"
      ? window.localStorage.getItem("zerohold_merchant_id") ?? "merch_sandbox_01"
      : "merch_sandbox_01";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stripe-ink">
            Payments & Reconciliation
          </h1>
          <p className="text-xs text-stripe-muted mt-0.5">
            Real-time multi-chain ledger with 1-click accounting CSV export & direct refund recording.
          </p>
        </div>

        <a
          href={`${API_URL}/v1/checkout/sessions/export.csv?merchant_id=${encodeURIComponent(activeMerchantId)}`}
          className="inline-flex items-center gap-2 rounded-full bg-white hover:bg-stripe-canvas border border-stripe-border text-stripe-ink font-semibold text-xs px-4 py-2.5 shadow-sm transition"
        >
          <span>⬇ Export CSV Financial Statement</span>
        </a>
      </div>

      {refundMessage && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
          {refundMessage}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-stripe-border rounded-xl p-3">
        <div className="flex flex-wrap gap-1.5">
          {["ALL", "PAID", "COMPLIANCE_HOLD", "CONFIRMING", "DETECTED", "OPEN", "UNDERPAID", "EXPIRED"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === st
                  ? "bg-stripe-blurple text-white"
                  : "text-stripe-slate hover:bg-stripe-canvas"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <select
          value={chainFilter}
          onChange={(e) => setChainFilter(e.target.value)}
          className="rounded-lg border border-stripe-border px-3 py-1.5 text-xs font-semibold text-stripe-ink bg-stripe-canvas"
        >
          <option value="ALL">All Chains</option>
          <option value="base">Base</option>
          <option value="arbitrum">Arbitrum</option>
          <option value="solana">Solana</option>
          <option value="polygon">Polygon</option>
          <option value="bsc">BNB Chain</option>
        </select>
      </div>

      {/* Tableau-grade Financial Table */}
      <div className="rounded-2xl bg-white border border-stripe-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-stripe-canvas border-b border-stripe-border text-[11px] uppercase tracking-wider text-stripe-muted">
                <th className="py-3.5 px-4 font-semibold">Amount (Exact)</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold">Network / Rail</th>
                <th className="py-3.5 px-4 font-semibold">Order & Customer</th>
                <th className="py-3.5 px-4 font-semibold">On-Chain Tx Hash</th>
                <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stripe-border">
              {sessions.map((s) => (
                <tr key={s.id} className="hover:bg-stripe-canvas/50">
                  <td className="py-3.5 px-4 tabular-nums">
                    <div className="font-bold text-stripe-ink">${s.amount_usd} USD</div>
                    <div className="font-mono text-[11px] text-stripe-blurple">
                      {s.expected_display_amount} {s.locked_token ?? "USDC"}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        s.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : s.status === "COMPLIANCE_HOLD"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : s.status === "UNDERPAID"
                              ? "bg-amber-50 text-amber-800 border border-amber-200"
                              : "bg-slate-100 text-stripe-slate"
                      }`}
                    >
                      {s.status} ({s.confirmations}/{s.required_confirmations})
                    </span>
                    {s.compliance_hold_reason && (
                      <div className="mt-1 text-[10.5px] text-rose-700 max-w-[210px] leading-snug">
                        {s.compliance_hold_reason}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-semibold uppercase text-stripe-ink">
                      {s.locked_chain ?? "—"} · {s.locked_token ?? "—"}
                    </div>
                    <div className="text-[11px] text-stripe-muted">{s.rail ?? "Awaiting selection"}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-stripe-ink">
                      {s.description ?? s.client_reference_id ?? "Direct Session"}
                    </div>
                    <div className="font-mono text-[10px] text-stripe-muted">{s.id}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-stripe-slate">
                    {s.tx_hash ? `${s.tx_hash.slice(0, 14)}…` : "—"}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-3">
                    <a href={s.url} className="font-semibold text-stripe-blurple hover:underline">
                      Open
                    </a>
                    {s.status === "PAID" && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundModalSession(s);
                          setRefundRecipient(s.payer_address ?? "0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
                          setRefundTxHash(`0xrefund_${Date.now().toString(16)}`);
                        }}
                        className="font-semibold text-stripe-slate hover:text-stripe-ink"
                      >
                        Record Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Non-Custodial Refund Modal */}
      {refundModalSession && (
        <div className="fixed inset-0 z-50 bg-stripe-ink/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-stripe-border p-6 shadow-stripe-elevated">
            <h3 className="text-base font-bold text-stripe-ink mb-2">
              Record Non-Custodial Refund (/v1/refunds/record)
            </h3>
            <p className="text-xs text-stripe-slate mb-4">
              Because Zerohold holds 0 merchant funds, send the refund directly from your wallet to the buyer and register the transaction hash here for reconciliation.
            </p>
            <form onSubmit={submitRefundRecord} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Buyer Recipient Address</label>
                <input
                  required
                  value={refundRecipient}
                  onChange={(e) => setRefundRecipient(e.target.value)}
                  className="w-full rounded-lg border border-stripe-border px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">On-Chain Refund Tx Hash</label>
                <input
                  required
                  value={refundTxHash}
                  onChange={(e) => setRefundTxHash(e.target.value)}
                  className="w-full rounded-lg border border-stripe-border px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Reason</label>
                <input
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Customer requested cancellation"
                  className="w-full rounded-lg border border-stripe-border px-3 py-2"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-stripe-blurple text-white font-semibold py-2.5"
                >
                  Verify & Record Refund
                </button>
                <button
                  type="button"
                  onClick={() => setRefundModalSession(null)}
                  className="rounded-xl border border-stripe-border px-4 py-2.5 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
