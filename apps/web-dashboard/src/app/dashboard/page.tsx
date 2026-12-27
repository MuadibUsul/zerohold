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
    conversion_rate_pct?: number;
    active_payment_links?: number;
    chain_breakdown: Array<{ chain: string; volume_usd: string; share_pct: number }>;
    rail_counts: Record<string, number>;
  };
  sessions: Array<{
    id: string;
    url: string;
    description: string | null;
    customer_email: string | null;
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
    created_at: string;
  }>;
}

interface PaymentLinkItem {
  id: string;
  url: string;
  title: string;
  description: string | null;
  presentment_currency: string;
  presentment_display: string;
  amount_usd: string;
  active: boolean;
  total_sessions_created: number;
  created_at: string;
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

const CURRENCIES = ["USD", "EUR", "GBP", "SGD", "JPY", "HKD", "CAD", "AUD", "CHF", "AED"] as const;

export default function DashboardOverviewPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [paymentLinks, setPaymentLinks] = useState<PaymentLinkItem[]>([]);
  const [me, setMe] = useState<MerchantMe | null>(null);

  // Multi-Currency No-Code Session & Reusable Link Studio
  const [generatorKind, setGeneratorKind] = useState<"REUSABLE_LINK" | "SINGLE_SESSION">("REUSABLE_LINK");
  const [quickCurrency, setQuickCurrency] = useState<string>("USD");
  const [quickAmount, setQuickAmount] = useState("149.00");
  const [quickDesc, setQuickDesc] = useState("Enterprise AI Plan");
  const [quickInvoice, setQuickInvoice] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickLink, setQuickLink] = useState<{ url: string; label: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const refreshData = useCallback(() => {
    apiFetch<OverviewData>("/v1/checkout/sessions").then(setOverview).catch(() => {});
    apiFetch<{ payment_links: PaymentLinkItem[] }>("/v1/payment-links")
      .then((r) => setPaymentLinks(r.payment_links ?? []))
      .catch(() => {});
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

  function handleCurrencyChange(nextCurr: string) {
    setQuickCurrency(nextCurr);
    if (nextCurr === "JPY") {
      setQuickAmount("22000");
    } else if (quickAmount === "22000") {
      setQuickAmount("149.00");
    }
  }

  async function handleInlineCreateLink(e: React.FormEvent) {
    e.preventDefault();
    setQuickBusy(true);
    setQuickError(null);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://zeroholdpay.com";
      const idemKey = `ui_${generatorKind.toLowerCase()}_${Date.now()}`;
      if (generatorKind === "REUSABLE_LINK") {
        const created = await apiFetch<{ url: string; presentment_display: string }>("/v1/payment-links", {
          method: "POST",
          headers: { "idempotency-key": idemKey },
          body: JSON.stringify({
            title: quickDesc.trim(),
            amount: quickAmount.trim(),
            currency: quickCurrency,
            success_url: `${origin}/dashboard/payments`,
            cancel_url: `${origin}/dashboard`,
          }),
        });
        setQuickLink({
          url: created.url,
          label: `Reusable Multi-Buyer Link (${created.presentment_display})`,
        });
      } else {
        const created = await apiFetch<{ url: string; presentment_display?: string }>("/v1/checkout/sessions", {
          method: "POST",
          headers: { "idempotency-key": idemKey },
          body: JSON.stringify({
            amount: quickAmount.trim(),
            currency: quickCurrency,
            invoice_number: quickInvoice.trim() || undefined,
            description: quickDesc.trim(),
            client_reference_id: `inv_${Date.now().toString().slice(-6)}`,
            success_url: `${origin}/dashboard/payments`,
            cancel_url: `${origin}/dashboard`,
          }),
        });
        setQuickLink({
          url: created.url,
          label: `Single Invoice Session (${created.presentment_display ?? `${quickAmount} ${quickCurrency}`})`,
        });
      }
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
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
              {me?.merchant.name ?? "Workspace"} Clearing Console
            </h1>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2 py-0.5 font-mono text-[10px] font-semibold text-zh-emeraldDark">
              v3 Global FX
            </span>
          </div>
          <p className="text-xs text-zh-muted mt-0.5">
            10-currency presentment · 100% direct-to-treasury settlement with 0% protocol custody ({feeMode} mode).
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <Link href="/docs" className="font-semibold text-zh-slate hover:text-zh-obsidian">
            v3 API Quickstart ↗
          </Link>
          <Link
            href="/dashboard/payments"
            className="font-semibold text-zh-emeraldDark hover:underline"
          >
            Receipts &amp; CSV Statement →
          </Link>
        </div>
      </div>

      {/* ACTIONABLE 3-STEP ONBOARDING & MULTI-CURRENCY LINK / SESSION STUDIO */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zh-obsidian">Treasury Readiness</h2>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-zh-emeraldDark">
              {walletCount > 0 ? "Clearing Online" : "Bind Wallet"}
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
                    Bound Treasury Wallets ({walletCount})
                  </div>
                  <div className="text-zh-muted mt-0.5">
                    {me?.merchant.totp_enabled
                      ? "TOTP 2FA wallet tamper-lock active."
                      : "Supports EOA, Ledger, or ERC-1271 Safe Multisigs."}
                  </div>
                </div>
              </div>
              <Link href="/dashboard/wallets" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                Manage →
              </Link>
            </li>

            <li className="flex items-start justify-between gap-3 p-3 rounded-xl bg-zh-canvas border border-zh-border/70">
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 font-bold ${hasSessions || paymentLinks.length > 0 ? "text-zh-emeraldDark" : "text-zh-slate"}`}>
                  {hasSessions || paymentLinks.length > 0 ? "✓" : "2"}
                </span>
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    Multi-Currency Links &amp; Idempotent API
                  </div>
                  <div className="text-zh-muted mt-0.5">
                    Price in EUR, GBP, JPY, SGD, or USD; settle 100% in USDC, USDT, or 1:1 native EURC.
                  </div>
                </div>
              </div>
              <Link href="/docs#api-quickstart" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                Docs →
              </Link>
            </li>

            <li className="flex items-start justify-between gap-3 p-3 rounded-xl bg-zh-canvas border border-zh-border/70">
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 font-bold ${hasWebhook ? "text-zh-emeraldDark" : "text-zh-slate"}`}>
                  {hasWebhook ? "✓" : "3"}
                </span>
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    {hasWebhook ? "Skip-Locked Webhook Active" : "Connect ERP / Fulfillment Webhook"}
                  </div>
                  <div className="text-zh-muted mt-0.5 truncate max-w-[210px]">
                    {hasWebhook
                      ? me?.merchant.webhook_url
                      : "8-tier backoff + KYT quarantine circuit-breaker."}
                  </div>
                </div>
              </div>
              <Link href="/dashboard/developers" className="shrink-0 font-semibold text-zh-emeraldDark hover:underline">
                Configure →
              </Link>
            </li>
          </ul>
        </div>

        {/* MULTI-CURRENCY REUSABLE LINK & INVOICE SESSION STUDIO */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-bold text-zh-obsidian">Global Multi-Currency Checkout Studio</h2>
                <p className="text-xs text-zh-slate">
                  Mint a permanent multi-buyer product link (<code className="font-mono">zh_pl_</code>) or a single invoice session (<code className="font-mono">zh_cs_</code>).
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-zh-canvas border border-zh-border p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setGeneratorKind("REUSABLE_LINK")}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    generatorKind === "REUSABLE_LINK"
                      ? "bg-zh-obsidian text-white"
                      : "text-zh-muted hover:text-zh-obsidian"
                  }`}
                >
                  Reusable Link (zh_pl_)
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratorKind("SINGLE_SESSION")}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    generatorKind === "SINGLE_SESSION"
                      ? "bg-zh-obsidian text-white"
                      : "text-zh-muted hover:text-zh-obsidian"
                  }`}
                >
                  Single Invoice (zh_cs_)
                </button>
              </div>
            </div>

            {quickError && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
                {quickError}
              </div>
            )}

            <form onSubmit={handleInlineCreateLink} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-zh-muted mb-1">Currency</label>
                <select
                  value={quickCurrency}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  className="w-full rounded-lg border border-zh-border bg-zh-canvas px-2 py-2 font-mono font-bold text-zh-obsidian"
                >
                  {CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-zh-muted mb-1">Amount</label>
                <input
                  required
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder={quickCurrency === "JPY" ? "22000" : "149.00"}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono font-semibold tabular-nums"
                />
              </div>
              <div className={generatorKind === "SINGLE_SESSION" ? "sm:col-span-4" : "sm:col-span-4"}>
                <label className="block text-[11px] font-semibold text-zh-muted mb-1">
                  {generatorKind === "REUSABLE_LINK" ? "Product / Plan Title" : "Description / Invoice"}
                </label>
                <input
                  required
                  value={quickDesc}
                  onChange={(e) => setQuickDesc(e.target.value)}
                  placeholder="Enterprise Plan"
                  className="w-full rounded-lg border border-zh-border px-3 py-2"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={quickBusy}
                  className="w-full rounded-lg bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2 px-3 transition disabled:opacity-60"
                >
                  {quickBusy
                    ? "Minting…"
                    : generatorKind === "REUSABLE_LINK"
                      ? "Create Link"
                      : "Create Session"}
                </button>
              </div>

              {generatorKind === "SINGLE_SESSION" && (
                <div className="sm:col-span-12">
                  <input
                    value={quickInvoice}
                    onChange={(e) => setQuickInvoice(e.target.value)}
                    placeholder="Optional ERP Invoice Number (e.g. INV-2026-8841 — embedded in Cryptographic Receipt)"
                    className="w-full rounded-lg border border-zh-border px-3 py-1.5 font-mono text-[11px]"
                  />
                </div>
              )}
            </form>

            {quickCurrency === "EUR" && (
              <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-zh-emeraldSoft border border-emerald-200 px-3 py-1 text-[11px] font-medium text-zh-emeraldDark">
                <span className="font-bold">✓</span>
                <span>EUR supports 1:1 native EURC zero-FX direct settlement on Base &amp; Solana</span>
              </div>
            )}
          </div>

          {quickLink ? (
            <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-950">{quickLink.label}:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyUrl("quick", quickLink.url)}
                    className="rounded-md bg-zh-obsidian text-white font-semibold px-2.5 py-1 text-[11px]"
                  >
                    {copiedId === "quick" ? "✓ Copied" : "Copy URL"}
                  </button>
                  <a
                    href={quickLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-zh-emeraldDark hover:underline"
                  >
                    Open ↗
                  </a>
                </div>
              </div>
              <code className="block font-mono text-[11px] text-emerald-950 break-all">{quickLink.url}</code>
            </div>
          ) : (
            <div className="rounded-xl bg-zh-canvas border border-zh-border/80 px-3.5 py-2.5 text-[11.5px] text-zh-muted flex flex-wrap items-center justify-between gap-2">
              <span>Idempotency-Key protected · SHA-256 Cryptographic Receipts issued automatically on PAID.</span>
              <span className="font-mono text-zh-emeraldDark font-semibold">10 Fiat → 5 Chains</span>
            </div>
          )}
        </div>
      </div>

      {/* 4 KPI Capsules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Gross Cleared Volume (SQL Agg)</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-obsidian mt-1.5">
            ${overview?.metrics.gross_volume_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-emeraldDark font-medium mt-1">
            {overview?.metrics.paid_count ?? 0} finalized · {overview?.metrics.conversion_rate_pct ?? 0}% conversion
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Direct to Treasury ({merchantSharePct}%)</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-obsidian mt-1.5">
            ${overview?.metrics.net_merchant_volume_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            Protocol split: ${overview?.metrics.routing_fees_usd ?? "0.00"} ({(feeBps / 100).toFixed(2)}%)
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Saved vs. 2.9% Cards</div>
          <div className="font-mono text-[30px] font-normal tabular-nums tracking-[-0.03em] text-zh-emeraldDark mt-1.5">
            +${overview?.metrics.saved_vs_cards_usd ?? "0.00"}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1">
            Zero chargebacks · SHA-256 receipts
          </div>
        </div>

        <div className="rounded-[24px] zh-frosted-glass-strong p-6">
          <div className="text-[12px] text-zh-muted">Clearing Engine</div>
          <div className="font-mono text-[24px] font-normal tabular-nums tracking-[-0.03em] zh-gradient-text mt-2">
            {feeMode}
          </div>
          <div className="text-[11.5px] text-zh-muted mt-1.5">
            {paymentLinks.length} Reusable Links · {feeMode === "SAAS_DIRECT" ? "0 bps fee" : `$${me?.merchant.credit_balance_usd} tank`}
          </div>
        </div>
      </div>

      {/* Reusable Global Payment Links (zh_pl_) */}
      {paymentLinks.length > 0 && (
        <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
          <div className="px-6 py-3.5 border-b border-zh-border flex items-center justify-between">
            <h2 className="text-sm font-bold text-zh-obsidian">
              Reusable Multi-Buyer Payment Links (<code className="font-mono text-xs text-zh-emeraldDark">zh_pl_</code>)
            </h2>
            <span className="text-[11px] font-mono text-zh-muted">Spawns isolated session per buyer</span>
          </div>
          <div className="divide-y divide-zh-border text-xs">
            {paymentLinks.slice(0, 5).map((pl) => (
              <div key={pl.id} className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-zh-canvas/50">
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    {pl.title}{" "}
                    <span className="ml-1.5 font-mono text-zh-emeraldDark">{pl.presentment_display}</span>
                    {pl.presentment_currency !== "USD" && (
                      <span className="ml-1.5 font-mono text-[11px] text-zh-muted">(~${pl.amount_usd} USDC)</span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-zh-muted">
                    {pl.id} · {pl.total_sessions_created} buyer checkouts spawned
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => copyUrl(pl.id, pl.url)}
                    className="font-semibold text-zh-slate hover:text-zh-obsidian"
                  >
                    {copiedId === pl.id ? "✓ Copied" : "Copy Link"}
                  </button>
                  <a
                    href={pl.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-zh-emeraldDark hover:underline"
                  >
                    Open /p/ ↗
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Checkout Sessions */}
      <div className="rounded-2xl bg-white border border-zh-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zh-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-bold text-zh-obsidian">Recent Multi-Currency Clearing Sessions</h2>
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-zh-muted font-mono">
              <span>EVM Router: {overview?.metrics.rail_counts.ROUTER_CONTRACT ?? 0}</span>
              <span>·</span>
              <span>Solana SPL: {overview?.metrics.rail_counts.SOLANA_ATOMIC ?? 0}</span>
              <span>·</span>
              <span>CEX Direct: {overview?.metrics.rail_counts.DIRECT_TRANSFER ?? 0}</span>
            </div>
          </div>
          <Link
            href="/dashboard/payments"
            className="text-xs font-semibold text-zh-emeraldDark hover:underline"
          >
            Inspect Crypto Receipts &amp; Export CSV →
          </Link>
        </div>

        {hasSessions ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-zh-canvas border-b border-zh-border text-zh-muted uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-5 font-semibold">Presentment / USD</th>
                  <th className="py-3 px-5 font-semibold">Status</th>
                  <th className="py-3 px-5 font-semibold">Network &amp; Rail</th>
                  <th className="py-3 px-5 font-semibold">Description / Session ID</th>
                  <th className="py-3 px-5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zh-border">
                {(overview?.sessions ?? []).slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-zh-canvas/50 transition">
                    <td className="py-3.5 px-5 font-mono tabular-nums">
                      <div className="font-bold text-zh-obsidian">
                        {s.presentment_display ?? `$${s.amount_usd} USD`}
                      </div>
                      {s.presentment_currency && s.presentment_currency !== "USD" ? (
                        <div className="text-[10.5px] text-zh-muted">Locked → ${s.amount_usd} USDC</div>
                      ) : s.rail === "DIRECT_TRANSFER" ? (
                        <div className="text-[10px] text-zh-emeraldDark">
                          {s.expected_display_amount} {s.locked_token}
                        </div>
                      ) : null}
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
                        <span className="text-zh-muted">Buyer selects at checkout</span>
                      )}
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-zh-obsidian">
                        {s.description ?? "Checkout Session"}
                        {s.invoice_number && (
                          <span className="ml-2 font-mono text-[10.5px] text-zh-emeraldDark">
                            [{s.invoice_number}]
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-zh-muted">{s.id}</div>
                    </td>
                    <td className="py-3.5 px-5 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => copyUrl(s.id, s.url)}
                        className="font-semibold text-zh-slate hover:text-zh-obsidian"
                      >
                        {copiedId === s.id ? "✓ Copied" : "Copy"}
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
            <div className="text-sm font-semibold text-zh-obsidian">No clearing sessions created yet</div>
            <p className="text-xs text-zh-muted max-w-md mx-auto">
              Use the <strong>Global Multi-Currency Checkout Studio</strong> above to mint a reusable payment link or single invoice session in any of 10 currencies.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
