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
  configured_fee_bps?: number;
  fee_routing_mode?: "SAAS_DIRECT" | "PROTOCOL_SPLIT";
  max_protocol_fee_bps?: number;
  treasury_recipient?: string | null;
  is_demo_sandbox?: boolean;
  entries: CreditEntry[];
}

export default function DashboardCreditTankPage() {
  const [data, setData] = useState<CreditData | null>(null);
  const [loadingTopup, setLoadingTopup] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [topupAmountInput, setTopupAmountInput] = useState("50.00");
  const [topupChainInput, setTopupChainInput] = useState<"base" | "arbitrum" | "polygon" | "bsc">("base");
  const [topupTxHashInput, setTopupTxHashInput] = useState("");
  const [topupStatus, setTopupStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadCredits = useCallback(async () => {
    const res = await apiFetch<CreditData>("/v1/credits");
    setData(res);
  }, []);

  useEffect(() => {
    loadCredits().catch(() => {});
  }, [loadCredits]);

  async function handleSetFeeMode(mode: "SAAS_DIRECT" | "PROTOCOL_SPLIT") {
    setSwitchingMode(true);
    setTopupStatus(null);
    try {
      await apiFetch("/v1/merchants/fee-mode", {
        method: "POST",
        body: JSON.stringify({
          fee_routing_mode: mode,
          fee_bps: mode === "PROTOCOL_SPLIT" ? 40 : 0,
        }),
      });
      setTopupStatus({
        type: "ok",
        text:
          mode === "SAAS_DIRECT"
            ? "Switched to SAAS_DIRECT mode (0.00% on-chain fee · 100% direct Payer → Merchant)."
            : "Switched to opt-in PROTOCOL_SPLIT mode (0.40% atomic split · hard-capped <= 1.00%).",
      });
      await loadCredits();
    } catch (err: unknown) {
      setTopupStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSwitchingMode(false);
    }
  }

  async function handleVerifiedOnchainTopUp(e: React.FormEvent) {
    e.preventDefault();
    setLoadingTopup("onchain");
    setTopupStatus(null);
    try {
      await apiFetch("/v1/credits/topup", {
        method: "POST",
        body: JSON.stringify({
          amount_usd: topupAmountInput,
          chain: topupChainInput,
          tx_hash: topupTxHashInput.trim(),
        }),
      });
      setTopupTxHashInput("");
      setTopupStatus({ type: "ok", text: "On-chain ERC-20 transfer receipt verified & credited." });
      await loadCredits();
    } catch (err: unknown) {
      setTopupStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoadingTopup(null);
    }
  }

  async function handleSandboxSimulateTopUp(amountUsd: string) {
    setLoadingTopup(amountUsd);
    setTopupStatus(null);
    try {
      await apiFetch("/v1/demo/simulate-credit-topup", {
        method: "POST",
        body: JSON.stringify({ amount_usd: amountUsd }),
      });
      setTopupStatus({
        type: "ok",
        text: `Sandbox demo top-up (+$${amountUsd}) applied to Acme Cloud demo workspace.`,
      });
      await loadCredits();
    } catch (err: unknown) {
      setTopupStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoadingTopup(null);
    }
  }

  const activeMode = data?.fee_routing_mode ?? "SAAS_DIRECT";

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            Fee Routing Mode &amp; SaaS Credit Tank
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            Decouple flat SaaS revenue from on-chain fund transmission (`SAAS_DIRECT` default · 0 bps) or opt into `PROTOCOL_SPLIT` (&lt;= 100 bps cap).
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-white border border-zh-border p-1 text-xs">
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => handleSetFeeMode("SAAS_DIRECT")}
            className={`rounded-lg px-3.5 py-1.5 font-mono font-semibold transition ${
              activeMode === "SAAS_DIRECT"
                ? "bg-zh-obsidian text-white"
                : "text-zh-slate hover:text-zh-obsidian"
            }`}
          >
            SAAS_DIRECT (0 bps)
          </button>
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => handleSetFeeMode("PROTOCOL_SPLIT")}
            className={`rounded-lg px-3.5 py-1.5 font-mono font-semibold transition ${
              activeMode === "PROTOCOL_SPLIT"
                ? "bg-zh-obsidian text-white"
                : "text-zh-slate hover:text-zh-obsidian"
            }`}
          >
            PROTOCOL_SPLIT (40 bps)
          </button>
        </div>
      </div>

      {/* Dual-Rail Economics Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zh-muted">
                Available SaaS Metering Credit
              </span>
              {data?.low_balance_alert ? (
                <span className="rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-0.5">
                  ⚠ Below $2.00 Threshold
                </span>
              ) : (
                <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 text-zh-emeraldDark font-mono text-[10px] font-bold px-2.5 py-0.5">
                  {activeMode} Active
                </span>
              )}
            </div>
            <div className="font-mono text-4xl font-bold tabular-nums text-zh-obsidian mt-1">
              ${data?.credit_balance_usd ?? "5.00"}
            </div>
            <p className="text-xs text-zh-slate mt-2">
              {activeMode === "SAAS_DIRECT" ? (
                <>
                  On-chain fee is <strong className="font-mono text-zh-emeraldDark">0.00% (0 bps)</strong> —{" "}
                  <strong>Unlimited</strong> direct Payer → Merchant settlement with zero protocol treasury address in on-chain transactions.
                </>
              ) : (
                <>
                  Covers <strong className="font-mono tabular-nums text-zh-obsidian">${data?.rail_b_gmv_capacity_usd ?? "1,250.00"}</strong> in Binance / OKX direct withdrawal orders at {((data?.fee_bps ?? 40) / 100).toFixed(2)}%.
                </>
              )}
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-zh-border space-y-3 text-xs">
            {topupStatus && (
              <div
                className={`rounded-xl p-3 border ${
                  topupStatus.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {topupStatus.text}
              </div>
            )}

            <form onSubmit={handleVerifiedOnchainTopUp} className="space-y-2.5">
              <div className="text-[11px] text-zh-muted">
                Verify an on-chain USDC/USDT SaaS credit top-up transaction hash:
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={topupChainInput}
                  onChange={(e) => setTopupChainInput(e.target.value as typeof topupChainInput)}
                  className="rounded-lg border border-zh-border px-2.5 py-2 bg-white font-semibold"
                >
                  <option value="base">Base USDC</option>
                  <option value="arbitrum">Arbitrum USDC</option>
                  <option value="polygon">Polygon USDC</option>
                  <option value="bsc">BNB Chain USDC</option>
                </select>
                <input
                  required
                  value={topupAmountInput}
                  onChange={(e) => setTopupAmountInput(e.target.value)}
                  placeholder="50.00"
                  className="rounded-lg border border-zh-border px-3 py-2 font-mono font-semibold tabular-nums"
                />
              </div>
              <div className="flex gap-2">
                <input
                  required
                  value={topupTxHashInput}
                  onChange={(e) => setTopupTxHashInput(e.target.value)}
                  placeholder="0x... (Verified 32-byte ERC-20 Transfer tx hash)"
                  className="flex-1 rounded-lg border border-zh-border px-3 py-2 font-mono"
                />
                <button
                  type="submit"
                  disabled={loadingTopup !== null}
                  className="rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold px-4 py-2 transition shadow-sm"
                >
                  {loadingTopup === "onchain" ? "Verifying…" : "Verify & Credit"}
                </button>
              </div>
            </form>

            {data?.is_demo_sandbox && (
              <div className="pt-2 border-t border-zh-border/70 flex flex-wrap items-center gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zh-muted">
                  Demo Sandbox Only:
                </span>
                <button
                  type="button"
                  disabled={loadingTopup !== null}
                  onClick={() => handleSandboxSimulateTopUp("20.00")}
                  className="rounded-lg border border-zh-border bg-zh-canvas hover:bg-slate-100 text-zh-obsidian font-semibold text-[11px] px-3 py-1.5 transition"
                >
                  {loadingTopup === "20.00" ? "Simulating…" : "+ Simulate $20 Top-Up"}
                </button>
                <button
                  type="button"
                  disabled={loadingTopup !== null}
                  onClick={() => handleSandboxSimulateTopUp("100.00")}
                  className="rounded-lg border border-zh-border bg-zh-canvas hover:bg-slate-100 text-zh-obsidian font-semibold text-[11px] px-3 py-1.5 transition"
                >
                  {loadingTopup === "100.00" ? "Simulating…" : "+ Simulate $100 Top-Up"}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-3.5 text-xs">
          <h2 className="text-sm font-bold text-zh-obsidian">Dual Fee Routing Architecture</h2>
          <div className="rounded-xl bg-zh-canvas border border-zh-border p-3.5">
            <div className="font-bold text-zh-obsidian mb-1">
              1. SAAS_DIRECT Mode (Default · 0.00% On-Chain Fee)
            </div>
            <p className="text-zh-slate leading-relaxed">
              100% of payer funds transfer directly from <code>Payer → Merchant</code> (`feeBps = 0`). On Solana, the transaction dynamically compiles into a <strong>1-Leg Direct SPL Transfer</strong> with zero protocol treasury wallet in the transaction message. Monetized off-chain via flat SaaS plans.
            </p>
          </div>
          <div className="rounded-xl bg-zh-canvas border border-zh-border p-3.5">
            <div className="font-bold text-zh-obsidian mb-1">
              2. PROTOCOL_SPLIT Mode (Optional Opt-In · Hard Cap 1.00% / 100 bps)
            </div>
            <p className="text-zh-slate leading-relaxed">
              For merchants opting into per-transaction routing splits (e.g. <code>40 bps = 0.40%</code>), both the fee percentage and committed <code>feeRecipient</code> are displayed transparently in Hosted Checkout and committed inside the payer&apos;s EIP-712 signature.
            </p>
          </div>
        </div>
      </div>

      {/* Credit Tank Audit Ledger */}
      <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zh-border">
          <h3 className="text-sm font-bold text-zh-obsidian">Credit Tank Ledger Entries</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-zh-canvas border-b border-zh-border text-[11px] uppercase tracking-wider text-zh-muted">
                <th className="py-3 px-5 font-semibold">Type</th>
                <th className="py-3 px-5 font-semibold">Delta (USD)</th>
                <th className="py-3 px-5 font-semibold">Balance After</th>
                <th className="py-3 px-5 font-semibold">Note / Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zh-border font-mono tabular-nums">
              {(data?.entries ?? []).map((e) => (
                <tr key={e.id}>
                  <td className="py-3.5 px-5 text-[11px] font-semibold text-zh-obsidian">
                    {e.entry_type}
                  </td>
                  <td
                    className={`py-3.5 px-5 font-bold ${
                      e.delta_usd.startsWith("-") ? "text-amber-700" : "text-emerald-700"
                    }`}
                  >
                    {e.delta_usd.startsWith("-") ? e.delta_usd : `+${e.delta_usd}`}
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-zh-obsidian">
                    ${e.balance_after_usd}
                  </td>
                  <td className="py-3.5 px-5 font-sans text-zh-slate">{e.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
