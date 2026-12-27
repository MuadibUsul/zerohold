"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";

interface SessionItem {
  id: string;
  url: string;
  client_reference_id: string | null;
  customer_email: string | null;
  description: string | null;
  invoice_number?: string | null;
  presentment_currency?: string;
  presentment_display?: string;
  receipt_available?: boolean;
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

interface CryptoReceiptResponse {
  verified: boolean;
  receipt: {
    id: string;
    invoice_number: string;
    session_id: string;
    line_summary: string;
    merchant: { id: string; name: string; recipient_wallet: string };
    payer: { wallet_address: string | null; email: string | null };
    presentment: { currency: string; formatted_amount: string; fx_rate_micro_usd: string };
    settlement: {
      chain: string;
      token: string;
      rail: string;
      tx_hash: string;
      confirmations: number;
      required_confirmations: number;
      settled_token_amount: string;
      gross_usd: string;
      tax_usd: string;
      fee_routing_mode: string;
      protocol_fee_usd: string;
      net_merchant_usd: string;
      paid_at: string;
    };
    cryptographic_proof: {
      sha256_digest: string;
      attestation_signature: string;
    };
  };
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
  const [exportingCsv, setExportingCsv] = useState(false);

  // Cryptographic Settlement Receipt Modal
  const [activeReceipt, setActiveReceipt] = useState<CryptoReceiptResponse | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);

  // 1-Click Dynamic AML Blacklist Action
  const [blacklistingSessionId, setBlacklistingSessionId] = useState<string | null>(null);
  const [blacklistBanner, setBlacklistBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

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

  async function inspectCryptoReceipt(sessionId: string) {
    setLoadingReceiptId(sessionId);
    try {
      const res = await apiFetch<CryptoReceiptResponse>(`/v1/checkout/sessions/${sessionId}/receipt`);
      setActiveReceipt(res);
    } finally {
      setLoadingReceiptId(null);
    }
  }

  function downloadReceiptJson() {
    if (!activeReceipt) return;
    const blob = new Blob([JSON.stringify(activeReceipt, null, 2)], { type: "application/json" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeReceipt.receipt.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  }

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

  async function handleQuickBlacklistPayer(s: SessionItem) {
    if (!s.payer_address) return;
    setBlacklistingSessionId(s.id);
    setBlacklistBanner(null);
    try {
      await apiFetch("/v1/compliance/denylist", {
        method: "POST",
        body: JSON.stringify({
          address: s.payer_address,
          chain: "ANY",
          category: "MANUAL_AML_BLOCK",
          reason: "Flagged from session " + s.id,
        }),
      });
      setBlacklistBanner({
        type: "ok",
        text: `⛔ Blacklisted payer ${s.payer_address} across ANY chain (MANUAL_AML_BLOCK · Flagged from session ${s.id}).`,
      });
    } catch (err: unknown) {
      setBlacklistBanner({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBlacklistingSessionId(null);
    }
  }

  async function downloadAuthenticatedCsv() {
    setExportingCsv(true);
    try {
      const res = await fetch(`${API_URL}/v1/checkout/sessions/export.csv`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `zerohold-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            Multi-Currency Ledger &amp; Cryptographic Receipts
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            SHA-256 attested tax invoices (<code className="font-mono text-zh-emeraldDark">zh_rcpt_</code>), KYT quarantine suppression, ERP CSV export, and refund audit.
          </p>
        </div>

        <button
          type="button"
          disabled={exportingCsv}
          onClick={downloadAuthenticatedCsv}
          className="inline-flex items-center gap-2 rounded-full bg-white hover:bg-zh-canvas border border-zh-border text-zh-obsidian font-semibold text-xs px-4 py-2.5 shadow-sm transition"
        >
          <span>{exportingCsv ? "Exporting CSV…" : "⬇ Export CSV Financial Statement"}</span>
        </button>
      </div>

      {refundMessage && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
          {refundMessage}
        </div>
      )}

      {blacklistBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs border flex items-center justify-between gap-3 ${
            blacklistBanner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          <span>{blacklistBanner.text}</span>
          <button
            type="button"
            onClick={() => setBlacklistBanner(null)}
            className="font-bold opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-zh-border rounded-xl p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            "ALL",
            "PAID",
            "COMPLIANCE_HOLD",
            "COMPLIANCE_QUARANTINED",
            "CONFIRMING",
            "DETECTED",
            "OPEN",
            "UNDERPAID",
            "EXPIRED",
          ].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 font-mono text-[11px] font-semibold transition ${
                statusFilter === st
                  ? "bg-zh-obsidian text-white"
                  : "text-zh-slate hover:bg-zh-canvas"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <select
          value={chainFilter}
          onChange={(e) => setChainFilter(e.target.value)}
          className="rounded-lg border border-zh-border px-3 py-1.5 text-xs font-semibold text-zh-obsidian bg-zh-canvas"
        >
          <option value="ALL">All Chains</option>
          <option value="base">Base</option>
          <option value="arbitrum">Arbitrum</option>
          <option value="solana">Solana</option>
          <option value="polygon">Polygon</option>
          <option value="bsc">BNB Chain</option>
        </select>
      </div>

      {/* Financial Table */}
      <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-zh-canvas border-b border-zh-border text-[11px] uppercase tracking-wider text-zh-muted">
                <th className="py-3.5 px-4 font-semibold">Presentment &amp; Settlement</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold">Network / Rail</th>
                <th className="py-3.5 px-4 font-semibold">Invoice &amp; Session</th>
                <th className="py-3.5 px-4 font-semibold">On-Chain Tx Hash</th>
                <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zh-border">
              {sessions.map((s) => (
                <tr key={s.id} className="hover:bg-zh-canvas/50">
                  <td className="py-3.5 px-4 font-mono tabular-nums">
                    <div className="font-bold text-zh-obsidian">
                      {s.presentment_display ?? `$${s.amount_usd} USD`}
                    </div>
                    <div className="text-[11px] text-zh-emeraldDark">
                      {s.expected_display_amount} {s.locked_token ?? "USDC"}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                        s.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : s.status === "COMPLIANCE_HOLD"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : s.status === "COMPLIANCE_QUARANTINED"
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : s.status === "UNDERPAID"
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-slate-100 text-zh-slate"
                      }`}
                    >
                      {s.status} ({s.confirmations}/{s.required_confirmations})
                    </span>
                    {s.compliance_hold_reason && (
                      <div
                        className={`mt-1 text-[10.5px] max-w-[230px] leading-snug ${
                          s.status === "COMPLIANCE_HOLD" ? "text-amber-800" : "text-rose-700"
                        }`}
                      >
                        {s.compliance_hold_reason} (Webhook suppressed)
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-semibold uppercase text-zh-obsidian">
                      {s.locked_chain ?? "—"} · {s.locked_token ?? "—"}
                    </div>
                    <div className="text-[11px] text-zh-muted">{s.rail ?? "Awaiting selection"}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-zh-obsidian">
                      {s.description ?? s.client_reference_id ?? "Direct Session"}
                      {s.invoice_number && (
                        <span className="ml-1.5 font-mono text-[10.5px] text-zh-emeraldDark">
                          [{s.invoice_number}]
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-zh-muted">{s.id}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-zh-slate">
                    {s.tx_hash ? `${s.tx_hash.slice(0, 14)}…` : "—"}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2.5 whitespace-nowrap">
                    {s.status === "PAID" && (
                      <button
                        type="button"
                        onClick={() => inspectCryptoReceipt(s.id)}
                        className="rounded-md bg-zh-emeraldSoft border border-emerald-200 px-2 py-1 font-mono text-[10.5px] font-semibold text-zh-emeraldDark hover:bg-emerald-100 transition"
                      >
                        {loadingReceiptId === s.id ? "Loading…" : "✓ Crypto Receipt"}
                      </button>
                    )}
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-zh-emeraldDark hover:underline">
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
                        className="font-semibold text-zh-slate hover:text-zh-obsidian"
                      >
                        Refund
                      </button>
                    )}
                    {s.payer_address && (
                      <button
                        type="button"
                        disabled={blacklistingSessionId === s.id}
                        onClick={() => handleQuickBlacklistPayer(s)}
                        title={`Instantly blacklist ${s.payer_address} across all chains`}
                        className="rounded-md border border-rose-200 bg-rose-50/70 hover:bg-rose-100 px-2 py-1 font-mono text-[10.5px] font-semibold text-rose-700 transition disabled:opacity-50"
                      >
                        {blacklistingSessionId === s.id ? "Blocking…" : "⛔ Blacklist"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cryptographic Settlement Receipt & Tax Invoice Modal */}
      {activeReceipt && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-2xl bg-white border border-zh-border p-6 shadow-zh-elevated space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-zh-border pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-zh-emeraldDark text-[11px] uppercase">
                    Cryptographic Settlement Receipt
                  </span>
                  {activeReceipt.verified && (
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                      ✓ HMAC-SHA256 Verified
                    </span>
                  )}
                </div>
                <div className="text-base font-bold text-zh-obsidian mt-1">
                  Invoice {activeReceipt.receipt.invoice_number}
                </div>
                <div className="font-mono text-[11px] text-zh-muted">{activeReceipt.receipt.id}</div>
              </div>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="text-zh-muted hover:text-zh-obsidian font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-zh-canvas border border-zh-border p-3.5 font-mono">
              <div>
                <div className="text-[10.5px] text-zh-muted">Presentment Amount</div>
                <div className="text-sm font-bold text-zh-obsidian">
                  {activeReceipt.receipt.presentment.formatted_amount}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-zh-muted">Direct On-Chain Settlement</div>
                <div className="text-sm font-bold text-zh-emeraldDark">
                  {activeReceipt.receipt.settlement.settled_token_amount}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-zh-muted">Network &amp; Finality</div>
                <div className="text-zh-obsidian uppercase">
                  {activeReceipt.receipt.settlement.chain} ({activeReceipt.receipt.settlement.confirmations}/{activeReceipt.receipt.settlement.required_confirmations} blocks)
                </div>
              </div>
              <div>
                <div className="text-[10.5px] text-zh-muted">Net to Merchant Wallet</div>
                <div className="text-zh-obsidian font-semibold">
                  ${activeReceipt.receipt.settlement.net_merchant_usd} USD
                </div>
              </div>
            </div>

            <div className="space-y-2 font-mono text-[11px]">
              <div>
                <div className="text-zh-muted">Merchant Direct Treasury Address:</div>
                <div className="text-zh-obsidian break-all">{activeReceipt.receipt.merchant.recipient_wallet}</div>
              </div>
              <div>
                <div className="text-zh-muted">On-Chain Transaction Hash:</div>
                <div className="text-zh-obsidian break-all">{activeReceipt.receipt.settlement.tx_hash}</div>
              </div>
              <div className="rounded-xl bg-zh-obsidian text-slate-200 p-3 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-emerald-400">
                  Tamper-Evident Cryptographic Proof (zerohold.receipt.v3)
                </div>
                <div className="break-all text-[10.5px]">
                  <span className="text-slate-400">SHA-256: </span>
                  {activeReceipt.receipt.cryptographic_proof.sha256_digest}
                </div>
                <div className="break-all text-[10.5px] text-emerald-300">
                  <span className="text-slate-400">Attestation: </span>
                  {activeReceipt.receipt.cryptographic_proof.attestation_signature}
                </div>
              </div>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={downloadReceiptJson}
                className="flex-1 rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
              >
                ⬇ Download Signed JSON Receipt (ERP)
              </button>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="rounded-xl border border-zh-border px-4 py-2.5 font-semibold text-zh-obsidian"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Non-Custodial Refund Modal */}
      {refundModalSession && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border p-6 shadow-zh-elevated">
            <h3 className="text-base font-bold text-zh-obsidian mb-2">
              Record Non-Custodial Refund (/v1/refunds/record)
            </h3>
            <p className="text-xs text-zh-slate mb-4">
              Because Zerohold holds 0 merchant funds, send the refund directly from your wallet to the buyer and register the transaction hash here for reconciliation.
            </p>
            <form onSubmit={submitRefundRecord} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Buyer Recipient Address</label>
                <input
                  required
                  value={refundRecipient}
                  onChange={(e) => setRefundRecipient(e.target.value)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">On-Chain Refund Tx Hash</label>
                <input
                  required
                  value={refundTxHash}
                  onChange={(e) => setRefundTxHash(e.target.value)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Reason</label>
                <input
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Customer requested cancellation"
                  className="w-full rounded-lg border border-zh-border px-3 py-2"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
                >
                  Verify &amp; Record Refund
                </button>
                <button
                  type="button"
                  onClick={() => setRefundModalSession(null)}
                  className="rounded-xl border border-zh-border px-4 py-2.5 font-semibold"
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
