"use client";

import { useCallback, useEffect, useState } from "react";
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
    webhook_url: string | null;
    totp_enabled: boolean;
    fee_bps: number;
    fee_routing_mode?: string;
    credit_balance_usd: string;
    remaining_rail_b_gmv_usd: string;
    low_credit_warning: boolean;
  };
  wallets: Array<{
    id: string;
    chain: string;
    address: string;
  }>;
}

export default function DashboardOverviewPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [me, setMe] = useState<MerchantMe | null>(null);

  // Inline No-Code Payment Link Generator
  const [quickAmount, setQuickAmount] = useState("49.00");
  const [quickDesc, setQuickDesc] = useState("Invoice #101");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickLink, setQuickLink] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const refreshData = useCallback(() => {
    apiFetch<OverviewData>("/v1/checkout/sessions").then(setOverview).catch(() => {});
    apiFetch<MerchantMe>("/v1/merchants/me").then(setMe).catch(() => {});
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const feeMode = me?.merchant.fee_routing_mode ?? "SAAS_DIRECT";
  const feeBps = me?.merchant.fee_bps ?? 0;
  const merchantSharePct = ((10000 - feeBps) / 100).toFixed(2);
  const walletCount = me?.wallets?.length ?? 0;
  const hasWebhook = Boolean(me?.merchant.webhook_url);
  const hasSessions = (overview?.sessions?.length ?? 0) > 0;

  async function handleInlineCreateLink(e: React.FormEvent) {
    e.preventDefault();
    setQuickBusy(true);
    setQuickError(null);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://zeroholdpay.com";
      const created = await apiFetch<{ url: string }>("/v1/checkout/sessions", {
        method: "POST",
        body: JSON.stringify({
          amount_usd: quickAmount.trim(),
          description: quickDesc.trim(),
          client_reference_id: `lnk_${Date.now().toString().slice(-6)}`,
          success_url: `${origin}/dashboard/payments`,
          cancel_url: `${origin}/dashboard`,
        }),
      });
      setQuickLink(created.url);
      refreshData();
    } catch (err: unknown) {
      setQuickError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuickBusy(false);
    }
  }

  async function copyUrl(id: string, url: string) {
    await navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            {me?.merchant.name ?? "Workspace"} Overview
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            Customer payments settle 100% directly to your bound public wallets with 0% protocol custody ({feeMode} mode).
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <Link href="/docs" className="font-semibold text-zh-slate hover:text-zh-obsidian">
            API Quickstart ↗
          </Link>
          <Link
            href="/dashboard/payments"
            className="font-semibold text-zh-emeraldDark hover:underline"
          >
            Export CSV Statement →
          </Link>
        </div>
      </div>

      {/* ACTIONABLE 3-STEP ONBOARDING CHECKLIST & INSTANT NO-CODE PAYMENT LINK GENERATOR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zh-obsidian">Quick Setup Checklist</h2>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-zh-emeraldDark">
              {walletCount > 0 ? "Ready to accept USDC/USDT" : "Bind a wallet to start"}
            </span>
          </div>

          <ul className="space-y-3 text-xs">
            <li className="flex items-start justify-between gap-3 p-3 rounded-xl bg-zh-canvas border border-zh-border/70">
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 font-bold ${walletCount > 0 ? "text-zh-emeraldDark" : "text-amber-600"}`}>
                  {walletCount > 0 ? "✓" : "1"}
                </span>
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    Public Receiving Wallets ({walletCount} bound)
                  </div>
                  <div className="text-zh-muted mt-0.5">
                    {me?.merchant.totp_enabled
                      ? "TOTP 2FA wallet lock enabled."
                      : "Enable TOTP 2FA to lock payout addresses against tampering."}
                  </div>
                </div>
              </div>
              <Link href="/dashboard/wallets" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                Manage →
              </Link>
            </li>

            <li className="flex items-start justify-between gap-3 p-3 rounded-xl bg-zh-canvas border border-zh-border/70">
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 font-bold ${hasSessions ? "text-zh-emeraldDark" : "text-zh-slate"}`}>
                  {hasSessions ? "✓" : "2"}
                </span>
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    Create a Payment Link or API Session
                  </div>
                  <div className="text-zh-muted mt-0.5">
                    Use the no-code generator on the right, or call <code className="font-mono">POST /v1/checkout/sessions</code>.
                  </div>
                </div>
              </div>
              <Link href="/docs#api-quickstart" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                API Docs →
              </Link>
            </li>

            <li className="flex items-start justify-between gap-3 p-3 rounded-xl bg-zh-canvas border border-zh-border/70">
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 font-bold ${hasWebhook ? "text-zh-emeraldDark" : "text-zh-slate"}`}>
                  {hasWebhook ? "✓" : "3"}
                </span>
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    {hasWebhook ? "HMAC Webhook Connected" : "Connect Webhook Endpoint (Optional)"}
                  </div>
                  <div className="text-zh-muted mt-0.5">
                    {hasWebhook
                      ? me?.merchant.webhook_url
                      : "Automate SaaS fulfillment when on-chain finality completes."}
                  </div>
                </div>
              </div>
              <Link href="/dashboard/developers" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                Configure →
              </Link>
            </li>
          </ul>
        </div>

        {/* INSTANT NO-CODE PAYMENT LINK GENERATOR */}
        <div className="lg:col-span-6 rounded-2xl bg-white border border-zh-border p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-bold text-zh-obsidian">Instant No-Code Payment Link</h2>
              <span className="font-mono text-[10.5px] text-zh-emeraldDark font-semibold">Wallet + Binance/OKX</span>
            </div>
            <p className="text-xs text-zh-slate mb-4">
              Generate a hosted USDC/USDT payment URL in one click and send it directly to any client or buyer.
            </p>

            {quickError && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
                {quickError}
              </div>
            )}

            <form onSubmit={handleInlineCreateLink} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-zh-muted mb-1">Amount (USD)</label>
                <input
                  required
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="49.00"
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono font-semibold tabular-nums"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-zh-muted mb-1">Description</label>
                <input
                  required
                  value={quickDesc}
                  onChange={(e) => setQuickDesc(e.target.value)}
                  placeholder="Pro Plan / Invoice #101"
                  className="w-full rounded-lg border border-zh-border px-3 py-2"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={quickBusy}
                  className="w-full rounded-lg bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2 px-3 transition disabled:opacity-60"
                >
                  {quickBusy ? "Creating…" : "Create Link"}
                </button>
              </div>
            </form>
          </div>

          {quickLink ? (
            <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-950">Shareable Checkout Link:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyUrl("quick", quickLink)}
                    className="rounded-md bg-zh-obsidian text-white font-semibold px-2.5 py-1 text-[11px]"
                  >
                    {copiedId === "quick" ? "✓ Copied" : "Copy URL"}
                  </button>
                  <a
                    href={quickLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-zh-emeraldDark hover:underline"
                  >
                    Open ↗
                  </a>
                </div>
              </div>
              <code className="block font-mono text-[11px] text-emerald-950 break-all">{quickLink}</code>
            </div>
          ) : (
            <div className="rounded-xl bg-zh-canvas border border-zh-border/80 px-3.5 py-2.5 text-[11.5px] text-zh-muted">
              Supports MetaMask, Rabby, Phantom, Coinbase Wallet, and direct Binance/OKX withdrawals across 5 chains.
            </div>
          )}
        </div>
      </div>

      {/* 4 KPI Capsules */}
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
          <div className="text-[12px] text-zh-muted">Direct to Your Wallet ({merchantSharePct}%)</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-obsidian mt-1.5">
            ${overview?.metrics.net_merchant_volume_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            Protocol split fee: ${overview?.metrics.routing_fees_usd ?? "0.00"} ({(feeBps / 100).toFixed(2)}%)
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Saved vs. 2.9% Cards</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-emeraldDark mt-1.5">
            +${overview?.metrics.saved_vs_cards_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            Zero chargebacks · instant finality
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Routing Mode</div>
          <div className="font-mono text-[24px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-2">
            {feeMode}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1.5">
            {feeMode === "SAAS_DIRECT"
              ? "0.00% on-chain fee · Unlimited CEX Direct"
              : `Credit balance: $${me?.merchant.credit_balance_usd ?? "0.00"}`}
          </div>
        </div>
      </div>

      {/* Recent Checkout Sessions & Network Distribution */}
      <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zh-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-bold text-zh-obsidian">Recent Payment Links &amp; API Sessions</h2>
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-zh-muted font-mono">
              <span>EVM Wallet: {overview?.metrics.rail_counts.ROUTER_CONTRACT ?? 0}</span>
              <span>·</span>
              <span>Solana SPL: {overview?.metrics.rail_counts.SOLANA_ATOMIC ?? 0}</span>
              <span>·</span>
              <span>Direct / CEX: {overview?.metrics.rail_counts.DIRECT_TRANSFER ?? 0}</span>
            </div>
          </div>
          <Link
            href="/dashboard/payments"
            className="text-xs font-semibold text-zh-emeraldDark hover:underline"
          >
            View all &amp; Export CSV →
          </Link>
        </div>

        {hasSessions ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-zh-canvas border-b border-zh-border text-zh-muted uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-5 font-semibold">Amount</th>
                  <th className="py-3 px-5 font-semibold">Status</th>
                  <th className="py-3 px-5 font-semibold">Network &amp; Rail</th>
                  <th className="py-3 px-5 font-semibold">Description / Session ID</th>
                  <th className="py-3 px-5 font-semibold text-right">Share / Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zh-border">
                {(overview?.sessions ?? []).slice(0, 8).map((s) => (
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
                        <span className="text-zh-muted">Buyer chooses at checkout</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-zh-obsidian">
                        {s.description ?? "Checkout Session"}
                      </div>
                      <div className="font-mono text-[11px] text-zh-muted">{s.id}</div>
                    </td>
                    <td className="py-3.5 px-5 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => copyUrl(s.id, s.url)}
                        className="font-semibold text-zh-slate hover:text-zh-obsidian"
                      >
                        {copiedId === s.id ? "✓ Copied" : "Copy Link"}
                      </button>
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-zh-emeraldDark hover:underline"
                      >
                        Open ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-10 text-center space-y-2">
            <div className="text-sm font-semibold text-zh-obsidian">No payment sessions created yet</div>
            <p className="text-xs text-zh-muted max-w-md mx-auto">
              Use the <strong>Instant No-Code Payment Link</strong> generator above to create your first shareable USDC/USDT checkout URL in one click.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
