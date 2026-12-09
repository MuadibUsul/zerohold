"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

interface OverviewData {
  metrics: {
    gross_volume_usd: string;
    net_merchant_volume_usd: string;
    routing_fees_usd: string;
    saved_vs_cards_usd: string;
    paid_count: number;
    total_count: number;
    chain_breakdown: Array<{ chain: string; volume_usd: string; share_pct: number }>;
    rail_counts: Record<string, number>;
  };
  sessions: Array<{
    id: string;
    url: string;
    description: string | null;
    customer_email: string | null;
    amount_usd: string;
    expected_display_amount: string;
    locked_chain: string | null;
    locked_token: string | null;
    rail: string | null;
    status: string;
    created_at: string;
  }>;
}

interface MerchantMe {
  merchant: {
    name: string;
    email: string;
    fee_bps: number;
    fee_routing_mode?: string;
    credit_balance_usd: string;
    remaining_rail_b_gmv_usd: string;
    low_credit_warning: boolean;
  };
}

export default function DashboardOverviewPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [me, setMe] = useState<MerchantMe | null>(null);

  useEffect(() => {
    apiFetch<OverviewData>("/v1/checkout/sessions").then(setOverview).catch(() => {});
    apiFetch<MerchantMe>("/v1/merchants/me").then(setMe).catch(() => {});
  }, []);

  const feeMode = me?.merchant.fee_routing_mode ?? "SAAS_DIRECT";
  const feeBps = me?.merchant.fee_bps ?? 0;
  const merchantSharePct = ((10000 - feeBps) / 100).toFixed(2);

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            {me?.merchant.name ?? "Merchant"} Overview
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            Settled funds transfer directly to your bound public cold wallets with 0% protocol custody ({feeMode} mode).
          </p>
        </div>
        <Link
          href="/dashboard/payments"
          className="text-xs font-semibold text-zh-emeraldDark hover:underline"
        >
          Export CSV Reconciliation Statement →
        </Link>
      </div>

      {/* 4 Precision Minimalist KPI Capsules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Gross Cleared Volume</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-obsidian mt-1.5">
            ${overview?.metrics.gross_volume_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-emeraldDark font-medium mt-1">
            {overview?.metrics.paid_count ?? 0} finalized on-chain orders
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Direct to Cold Wallet ({merchantSharePct}%)</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-obsidian mt-1.5">
            ${overview?.metrics.net_merchant_volume_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            On-chain split fee: ${overview?.metrics.routing_fees_usd ?? "0.00"} ({(feeBps / 100).toFixed(2)}%)
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Margin Recovered vs. Cards</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-emeraldDark mt-1.5">
            +${overview?.metrics.saved_vs_cards_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            vs. 2.9% + $0.30 legacy card rail
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Fee Mode &amp; Credit Tank</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-1.5">
            ${me?.merchant.credit_balance_usd ?? "5.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            {feeMode === "SAAS_DIRECT"
              ? "Unlimited CEX Direct (SAAS_DIRECT · 0 bps)"
              : `$${me?.merchant.remaining_rail_b_gmv_usd ?? "1,250.00"} CEX Direct capacity`}
          </div>
        </div>
      </div>

      {/* Volume Sparkline & Chain Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-zh-muted">
                Direct-to-Wallet Settlement Velocity
              </div>
              <div className="text-sm font-semibold text-zh-obsidian mt-0.5">
                Immutable Zero-Admin Router + Direct Fingerprint Telemetry
              </div>
            </div>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 text-zh-emeraldDark px-2.5 py-1 font-mono text-[11px] font-semibold">
              Live Ledger
            </span>
          </div>

          <svg viewBox="0 0 520 150" className="w-full h-36 overflow-visible">
            <defs>
              <linearGradient id="zhAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <path
              d="M0,125 L65,112 L130,98 L195,104 L260,72 L325,64 L390,38 L455,44 L520,18 L520,145 L0,145 Z"
              fill="url(#zhAreaGrad)"
            />
            <path
              d="M0,125 L65,112 L130,98 L195,104 L260,72 L325,64 L390,38 L455,44 L520,18"
              fill="none"
              stroke="#059669"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>

          <div className="mt-3 pt-3 border-t border-zh-border flex flex-wrap gap-5 text-xs text-zh-slate">
            <div>
              Rail A (EVM Permit Router):{" "}
              <strong className="font-mono tabular-nums text-zh-obsidian">
                {overview?.metrics.rail_counts.ROUTER_CONTRACT ?? 0}
              </strong>
            </div>
            <div>
              Solana Direct SPL:{" "}
              <strong className="font-mono tabular-nums text-zh-obsidian">
                {overview?.metrics.rail_counts.SOLANA_ATOMIC ?? 0}
              </strong>
            </div>
            <div>
              Rail B (CEX .xxxx Direct):{" "}
              <strong className="font-mono tabular-nums text-zh-obsidian">
                {overview?.metrics.rail_counts.DIRECT_TRANSFER ?? 0}
              </strong>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white border border-zh-border p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-zh-muted mb-1">
              Volume by Network
            </div>
            <p className="text-xs text-zh-slate mb-5">
              Official whitelisted USDC/USDT contracts only
            </p>

            <div className="space-y-4">
              {(overview?.metrics.chain_breakdown ?? []).map((cb) => (
                <div key={cb.chain}>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="uppercase text-zh-obsidian">{cb.chain}</span>
                    <span className="font-mono tabular-nums text-zh-slate">
                      ${cb.volume_usd} ({cb.share_pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-zh-canvas overflow-hidden">
                    <div
                      className="h-full bg-zh-emerald rounded-full"
                      style={{ width: `${Math.max(8, cb.share_pct)}%` }}
                    />
                  </div>
                </div>
              ))}
              {(overview?.metrics.chain_breakdown?.length ?? 0) === 0 && (
                <div className="text-xs text-zh-muted py-6 text-center">
                  No settled sessions for this workspace yet. Create a Checkout Session to test!
                </div>
              )}
            </div>
          </div>

          <Link
            href="/dashboard/wallets"
            className="mt-5 inline-flex items-center text-xs font-semibold text-zh-emeraldDark hover:underline"
          >
            Configure Payout Wallets &amp; TOTP 2FA →
          </Link>
        </div>
      </div>

      {/* Recent Checkout Sessions Table */}
      <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zh-border flex items-center justify-between">
          <h2 className="text-sm font-bold text-zh-obsidian">Recent Checkout Sessions</h2>
          <Link
            href="/dashboard/payments"
            className="text-xs font-semibold text-zh-emeraldDark hover:underline"
          >
            View all &amp; Export CSV →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-zh-canvas border-b border-zh-border text-zh-muted uppercase tracking-wider text-[11px]">
                <th className="py-3 px-5 font-semibold">Amount</th>
                <th className="py-3 px-5 font-semibold">Status</th>
                <th className="py-3 px-5 font-semibold">Chain &amp; Rail</th>
                <th className="py-3 px-5 font-semibold">Session / Description</th>
                <th className="py-3 px-5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zh-border">
              {(overview?.sessions ?? []).slice(0, 6).map((s) => (
                <tr key={s.id} className="hover:bg-zh-canvas/50 transition">
                  <td className="py-3.5 px-5 font-mono font-bold tabular-nums text-zh-obsidian">
                    ${s.amount_usd}
                    {s.rail === "DIRECT_TRANSFER" && (
                      <div className="text-[10px] font-mono text-zh-emeraldDark font-normal">
                        {s.expected_display_amount} {s.locked_token}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                        s.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : s.status === "COMPLIANCE_QUARANTINED" || s.status === "COMPLIANCE_HOLD"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : s.status === "OPEN"
                              ? "bg-slate-100 text-zh-slate"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-zh-slate">
                    {s.locked_chain ? (
                      <span className="font-medium uppercase">
                        {s.locked_chain} · {s.locked_token}{" "}
                        <span className="text-zh-muted text-[11px]">({s.rail})</span>
                      </span>
                    ) : (
                      <span className="text-zh-muted">Unselected</span>
                    )}
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="font-medium text-zh-obsidian">
                      {s.description ?? "Checkout Session"}
                    </div>
                    <div className="font-mono text-[11px] text-zh-muted">{s.id}</div>
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <a
                      href={s.url}
                      className="font-semibold text-zh-emeraldDark hover:underline"
                    >
                      Checkout →
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
