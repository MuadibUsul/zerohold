"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

interface CreditEntry {
  id: string;
  session_id: string | null;
  delta_usd: string;
  balance_after_usd: string;
  entry_type: string;
  note: string;
  tx_hash: string | null;
  created_at: string;
}

interface CreditData {
  credit_balance_usd: string;
  rail_b_gmv_capacity_usd: string;
  low_balance_alert: boolean;
  fee_bps: number;
  entries: CreditEntry[];
}

export default function DashboardCreditTankPage() {
  const [data, setData] = useState<CreditData | null>(null);
  const [loadingTopup, setLoadingTopup] = useState<string | null>(null);

  const loadCredits = useCallback(async () => {
    const res = await apiFetch<CreditData>("/v1/credits");
    setData(res);
  }, []);

  useEffect(() => {
    loadCredits().catch(() => {});
  }, [loadCredits]);

  async function handleTopUp(amountUsd: string) {
    setLoadingTopup(amountUsd);
    try {
      await apiFetch("/v1/credits/topup", {
        method: "POST",
        body: JSON.stringify({ amount_usd: amountUsd }),
      });
      await loadCredits();
    } finally {
      setLoadingTopup(null);
    }
  }

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stripe-ink">
          Credit Tank (Dual-Rail Non-Custodial Billing)
        </h1>
        <p className="text-xs text-stripe-muted mt-0.5">
          How Zerohold collects a 0.4% tech fee while never touching 1 cent of your incoming customer revenue pool.
        </p>
      </div>

      {/* Dual-Rail Economics Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-2xl bg-white border border-stripe-border p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-stripe-muted">
                Available Credit Balance
              </span>
              {data?.low_balance_alert ? (
                <span className="rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-0.5">
                  ⚠ Below $2.00 Threshold
                </span>
              ) : (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold px-2.5 py-0.5">
                  Rail B Healthy
                </span>
              )}
            </div>
            <div className="text-4xl font-bold tabular-nums text-stripe-ink mt-1">
              ${data?.credit_balance_usd ?? "5.00"}
            </div>
            <p className="text-xs text-stripe-slate mt-2">
              Covers <strong className="tabular-nums text-stripe-ink">${data?.rail_b_gmv_capacity_usd ?? "1,250.00"}</strong> in future Binance / OKX direct withdrawal orders at 0.40%.
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-stripe-border flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={loadingTopup !== null}
              onClick={() => handleTopUp("20.00")}
              className="rounded-xl bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-semibold text-xs px-4 py-2.5 transition shadow-sm"
            >
              {loadingTopup === "20.00" ? "Settling…" : "+ Top Up $20 USDC ($5,000 GMV)"}
            </button>
            <button
              type="button"
              disabled={loadingTopup !== null}
              onClick={() => handleTopUp("100.00")}
              className="rounded-xl bg-stripe-ink hover:bg-slate-800 text-white font-semibold text-xs px-4 py-2.5 transition shadow-sm"
            >
              {loadingTopup === "100.00" ? "Settling…" : "+ Top Up $100 USDC ($25,000 GMV)"}
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl bg-white border border-stripe-border p-6 shadow-sm space-y-3.5 text-xs">
          <h2 className="text-sm font-bold text-stripe-ink">Dual-Rail Settlement Mechanics</h2>
          <div className="rounded-xl bg-stripe-canvas border border-stripe-border p-3.5">
            <div className="font-bold text-stripe-ink mb-1">
              ⚡ Rail A (Web3 Wallet 1-Click Permit / Solana Atomic)
            </div>
            <p className="text-stripe-slate leading-relaxed">
              <code className="text-stripe-blurple">ZeroholdRouter.sol</code> atomically splits 99.6% to your wallet and 0.4% to Zerohold&apos;s cold wallet on-chain. <strong>Consumes $0.00 Credit Tank</strong>—stays 100% online forever even if Credit balance is $0!
            </p>
          </div>
          <div className="rounded-xl bg-stripe-canvas border border-stripe-border p-3.5">
            <div className="font-bold text-stripe-ink mb-1">
              🏦 Rail B (Exchange QR / Binance .0001 Direct Transfer)
            </div>
            <p className="text-stripe-slate leading-relaxed">
              Buyer withdraws 100% of the order straight into your cold wallet. When finalized (<code className="text-emerald-700">PAID</code>), 0.4% (e.g. $0.596 on a $149 sale) is deducted from your Credit Tank.
            </p>
          </div>
        </div>
      </div>

      {/* Credit Tank Audit Ledger */}
      <div className="rounded-2xl bg-white border border-stripe-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-stripe-border">
          <h3 className="text-sm font-bold text-stripe-ink">Credit Tank Ledger Entries</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-stripe-canvas border-b border-stripe-border text-[11px] uppercase tracking-wider text-stripe-muted">
                <th className="py-3 px-5 font-semibold">Type</th>
                <th className="py-3 px-5 font-semibold">Delta (USD)</th>
                <th className="py-3 px-5 font-semibold">Balance After</th>
                <th className="py-3 px-5 font-semibold">Note / Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stripe-border tabular-nums">
              {(data?.entries ?? []).map((e) => (
                <tr key={e.id}>
                  <td className="py-3.5 px-5 font-mono text-[11px] font-semibold text-stripe-ink">
                    {e.entry_type}
                  </td>
                  <td
                    className={`py-3.5 px-5 font-bold ${
                      e.delta_usd.startsWith("-") ? "text-amber-700" : "text-emerald-700"
                    }`}
                  >
                    {e.delta_usd.startsWith("-") ? e.delta_usd : `+${e.delta_usd}`}
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-stripe-ink">
                    ${e.balance_after_usd}
                  </td>
                  <td className="py-3.5 px-5 text-stripe-slate">{e.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
