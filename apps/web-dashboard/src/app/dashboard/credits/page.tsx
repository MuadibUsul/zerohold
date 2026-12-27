"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type PlanTier = "STARTER" | "GROWTH" | "ENTERPRISE";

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

interface BillingPlanSpec {
  tier?: string;
  id?: string;
  name?: string;
  price_usd?: string;
  monthly_usd?: string;
  whitelabel_checkout?: boolean;
}

interface BillingPlansData {
  plan_tier?: string;
  current_plan?: string;
  plan_expires_at?: string | null;
  whitelabel_enabled?: boolean;
  brand_accent_color?: string | null;
  brand_logo_url?: string | null;
  treasury_wallet?: string | null;
  plans?: BillingPlanSpec[];
  tiers?: BillingPlanSpec[];
}

interface MerchantMeData {
  merchant: {
    id: string;
    name: string;
    plan_tier?: string;
    plan_expires_at?: string | null;
    whitelabel_enabled?: boolean;
    brand_accent_color?: string | null;
    brand_logo_url?: string | null;
  };
}

const PLAN_BADGE_LABELS: Record<PlanTier, string> = {
  STARTER: "STARTER · $0/mo",
  GROWTH: "GROWTH · $99/mo",
  ENTERPRISE: "ENTERPRISE · $499/mo",
};

function normalizePlanTier(raw: string | undefined | null): PlanTier {
  const upper = (raw ?? "STARTER").toUpperCase();
  if (upper === "GROWTH" || upper === "ENTERPRISE") return upper;
  return "STARTER";
}

export default function DashboardCreditTankPage() {
  const [data, setData] = useState<CreditData | null>(null);
  const [loadingTopup, setLoadingTopup] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [topupAmountInput, setTopupAmountInput] = useState("50.00");
  const [topupChainInput, setTopupChainInput] = useState<"base" | "arbitrum" | "polygon" | "bsc">("base");
  const [topupTxHashInput, setTopupTxHashInput] = useState("");
  const [topupStatus, setTopupStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Commercial SaaS Plan & White-Label Checkout Studio State
  const [currentPlan, setCurrentPlan] = useState<PlanTier>("STARTER");
  const [planExpiresAt, setPlanExpiresAt] = useState<string | null>(null);
  const [treasuryWallet, setTreasuryWallet] = useState<string | null>(null);
  const [merchantName, setMerchantName] = useState<string>("Acme Studio");
  const [targetUpgradePlan, setTargetUpgradePlan] = useState<"GROWTH" | "ENTERPRISE">("GROWTH");
  const [upgradeChain, setUpgradeChain] = useState<"base" | "arbitrum" | "polygon" | "bsc">("base");
  const [upgradeTxHash, setUpgradeTxHash] = useState("");
  const [upgradingPlan, setUpgradingPlan] = useState<"onchain" | "sandbox" | null>(null);
  const [planStatus, setPlanStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedTreasury, setCopiedTreasury] = useState(false);

  const [whitelabelEnabled, setWhitelabelEnabled] = useState(false);
  const [brandAccentColor, setBrandAccentColor] = useState("#059669");
  const [brandLogoUrl, setBrandLogoUrl] = useState("");
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingStatus, setBrandingStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadCreditsAndPlans = useCallback(async () => {
    const [creditsSettled, plansSettled, meSettled] = await Promise.allSettled([
      apiFetch<CreditData>("/v1/credits"),
      apiFetch<BillingPlansData>("/v1/billing/plans"),
      apiFetch<MerchantMeData>("/v1/merchants/me"),
    ]);

    const creditsVal = creditsSettled.status === "fulfilled" ? creditsSettled.value : null;
    const plansVal = plansSettled.status === "fulfilled" ? plansSettled.value : null;
    const meVal = meSettled.status === "fulfilled" ? meSettled.value : null;

    if (creditsVal) {
      setData(creditsVal);
    }

    const resolvedTier = normalizePlanTier(
      plansVal?.plan_tier ?? plansVal?.current_plan ?? meVal?.merchant?.plan_tier,
    );
    setCurrentPlan(resolvedTier);
    setPlanExpiresAt(plansVal?.plan_expires_at ?? meVal?.merchant?.plan_expires_at ?? null);
    setTreasuryWallet(plansVal?.treasury_wallet ?? creditsVal?.treasury_recipient ?? null);

    if (meVal?.merchant?.name) {
      setMerchantName(meVal.merchant.name);
    }

    const resolvedWhitelabel =
      plansVal?.whitelabel_enabled ?? meVal?.merchant?.whitelabel_enabled ?? false;
    setWhitelabelEnabled(Boolean(resolvedWhitelabel));

    const resolvedAccent =
      plansVal?.brand_accent_color ?? meVal?.merchant?.brand_accent_color ?? null;
    if (resolvedAccent && /^#[0-9a-fA-F]{6}$/.test(resolvedAccent)) {
      setBrandAccentColor(resolvedAccent);
    }

    const resolvedLogo = plansVal?.brand_logo_url ?? meVal?.merchant?.brand_logo_url ?? null;
    if (typeof resolvedLogo === "string") {
      setBrandLogoUrl(resolvedLogo);
    }
  }, []);

  useEffect(() => {
    loadCreditsAndPlans().catch(() => {});
  }, [loadCreditsAndPlans]);

  async function handleCopyTreasury() {
    if (!treasuryWallet) return;
    await navigator.clipboard.writeText(treasuryWallet);
    setCopiedTreasury(true);
    setTimeout(() => setCopiedTreasury(false), 1600);
  }

  async function handleOnchainPlanUpgrade(e: React.FormEvent) {
    e.preventDefault();
    setUpgradingPlan("onchain");
    setPlanStatus(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        plan_tier?: string;
        plan_expires_at?: string;
        whitelabel_enabled?: boolean;
      }>("/v1/billing/upgrade", {
        method: "POST",
        body: JSON.stringify({
          target_plan: targetUpgradePlan,
          chain: upgradeChain,
          tx_hash: upgradeTxHash.trim(),
        }),
      });
      setUpgradeTxHash("");
      setPlanStatus({
        type: "ok",
        text: `On-chain USDC settlement verified — workspace upgraded to ${res.plan_tier ?? targetUpgradePlan} (White-Label Checkout unlocked).`,
      });
      await loadCreditsAndPlans();
    } catch (err: unknown) {
      setPlanStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setUpgradingPlan(null);
    }
  }

  async function handleSimulateSandboxUpgrade() {
    setUpgradingPlan("sandbox");
    setPlanStatus(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        plan_tier?: string;
        plan_expires_at?: string;
        whitelabel_enabled?: boolean;
      }>("/v1/billing/upgrade", {
        method: "POST",
        body: JSON.stringify({
          target_plan: targetUpgradePlan,
          sandbox_simulate: true,
        }),
      });
      setPlanStatus({
        type: "ok",
        text: `Sandbox upgrade simulated — workspace activated on ${res.plan_tier ?? targetUpgradePlan} for 30 days.`,
      });
      await loadCreditsAndPlans();
    } catch (err: unknown) {
      setPlanStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setUpgradingPlan(null);
    }
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setBrandingStatus(null);
    const trimmedColor = brandAccentColor.trim();
    if (trimmedColor && !/^#[0-9a-fA-F]{6}$/.test(trimmedColor)) {
      setBrandingStatus({
        type: "err",
        text: "Brand accent color must be a 6-digit hex code such as #059669.",
      });
      return;
    }
    setSavingBranding(true);
    try {
      await apiFetch("/v1/merchants/branding", {
        method: "POST",
        body: JSON.stringify({
          whitelabel_enabled: whitelabelEnabled,
          ...(trimmedColor ? { brand_accent_color: trimmedColor } : {}),
          ...(brandLogoUrl.trim() ? { brand_logo_url: brandLogoUrl.trim() } : {}),
        }),
      });
      setBrandingStatus({
        type: "ok",
        text: whitelabelEnabled
          ? `White-Label Checkout branding saved (${trimmedColor || "#059669"}). Hosted sessions now hide Zerohold footer attribution.`
          : "Checkout branding saved (standard attribution enabled).",
      });
      await loadCreditsAndPlans();
    } catch (err: unknown) {
      setBrandingStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingBranding(false);
    }
  }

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
      await loadCreditsAndPlans();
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
      await loadCreditsAndPlans();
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
      await loadCreditsAndPlans();
    } catch (err: unknown) {
      setTopupStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoadingTopup(null);
    }
  }

  const activeMode = data?.fee_routing_mode ?? "SAAS_DIRECT";
  const isWhitelabelUnlocked = currentPlan === "GROWTH" || currentPlan === "ENTERPRISE";
  const targetPriceUsd = targetUpgradePlan === "ENTERPRISE" ? "499.00" : "99.00";
  const previewAccent = /^#[0-9a-fA-F]{6}$/.test(brandAccentColor.trim())
    ? brandAccentColor.trim()
    : "#059669";

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            SaaS Plans, White-Label Studio &amp; Fee Routing
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            Self-dogfooded USDC SaaS subscriptions, white-label hosted checkout branding, and 0 bps <code>SAAS_DIRECT</code> vs opt-in <code>PROTOCOL_SPLIT</code> routing.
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

      {/* TOP SECTION: WORKSPACE PLAN & WHITE-LABEL CHECKOUT STUDIO */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Commercial Plan Upgrade Card */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-zh-muted">
                Workspace Plan &amp; White-Label Checkout
              </span>
              <h2 className="text-base font-bold text-zh-obsidian mt-0.5">
                Commercial SaaS Subscription (Self-Dogfooded On-Chain USDC)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold border ${
                  isWhitelabelUnlocked
                    ? "bg-zh-emeraldSoft border-emerald-200 text-zh-emeraldDark"
                    : "bg-zh-canvas border-zh-border text-zh-obsidian"
                }`}
              >
                {PLAN_BADGE_LABELS[currentPlan]}
              </span>
              {isWhitelabelUnlocked && planExpiresAt && (
                <span className="rounded-full bg-zh-obsidian text-emerald-300 px-2.5 py-1 font-mono text-[10.5px] font-semibold">
                  Expires {new Date(planExpiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </span>
              )}
            </div>
          </div>

          {/* 3-Tier Commercial Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  tier: "STARTER" as const,
                  badge: "STARTER · $0/mo",
                  desc: "0 bps SAAS_DIRECT · 5 chains · Hosted Links & REST API",
                },
                {
                  tier: "GROWTH" as const,
                  badge: "GROWTH · $99/mo",
                  desc: "White-Label Checkout · Custom Hex Accent · Tax Receipts",
                },
                {
                  tier: "ENTERPRISE" as const,
                  badge: "ENTERPRISE · $499/mo",
                  desc: "Full White-Label + Logo · AML Radar Rules · Priority SLA",
                },
              ] as const
            ).map((item) => {
              const isCurrent = currentPlan === item.tier;
              return (
                <div
                  key={item.tier}
                  onClick={() => {
                    if (item.tier === "GROWTH" || item.tier === "ENTERPRISE") {
                      setTargetUpgradePlan(item.tier);
                    }
                  }}
                  className={`rounded-xl border p-3 transition ${
                    item.tier !== "STARTER" ? "cursor-pointer" : ""
                  } ${
                    isCurrent
                      ? "border-zh-emerald bg-zh-emeraldSoft/60"
                      : targetUpgradePlan === item.tier
                        ? "border-zh-obsidian bg-zh-canvas"
                        : "border-zh-border bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="font-mono text-[11px] font-bold text-zh-obsidian">
                      {item.badge}
                    </span>
                    {isCurrent && (
                      <span className="text-[10px] font-bold text-zh-emeraldDark">Active</span>
                    )}
                  </div>
                  <p className="text-[11px] text-zh-slate leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>

          {planStatus && (
            <div
              className={`rounded-xl p-3 border ${
                planStatus.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {planStatus.text}
            </div>
          )}

          {/* Treasury Wallet + On-Chain USDC Upgrade Submission */}
          <div className="rounded-xl bg-zh-canvas border border-zh-border p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-zh-slate">
                Platform Treasury Wallet (Send exact{" "}
                <strong className="font-mono text-zh-obsidian">${targetPriceUsd} USDC</strong> for{" "}
                <strong className="font-mono text-zh-obsidian">{targetUpgradePlan}</strong>):
              </span>
              {treasuryWallet && (
                <button
                  type="button"
                  onClick={handleCopyTreasury}
                  className="text-[11px] font-semibold text-zh-emeraldDark hover:underline"
                >
                  {copiedTreasury ? "✓ Copied" : "Copy Address"}
                </button>
              )}
            </div>
            <code className="block font-mono text-[11px] text-zh-obsidian break-all">
              {treasuryWallet ?? "Configure PLATFORM_EVM_FEE_WALLET on API Gateway"}
            </code>
          </div>

          <form onSubmit={handleOnchainPlanUpgrade} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={targetUpgradePlan}
                onChange={(e) => setTargetUpgradePlan(e.target.value as "GROWTH" | "ENTERPRISE")}
                className="rounded-lg border border-zh-border px-3 py-2 bg-white font-semibold text-zh-obsidian"
              >
                <option value="GROWTH">Upgrade to GROWTH ($99.00 USDC / 30d)</option>
                <option value="ENTERPRISE">Upgrade to ENTERPRISE ($499.00 USDC / 30d)</option>
              </select>
              <select
                value={upgradeChain}
                onChange={(e) => setUpgradeChain(e.target.value as typeof upgradeChain)}
                className="rounded-lg border border-zh-border px-3 py-2 bg-white font-semibold text-zh-obsidian"
              >
                <option value="base">Base USDC</option>
                <option value="arbitrum">Arbitrum USDC</option>
                <option value="polygon">Polygon USDC</option>
                <option value="bsc">BNB Chain USDC</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                required
                value={upgradeTxHash}
                onChange={(e) => setUpgradeTxHash(e.target.value)}
                placeholder={`0x... (Verified $${targetPriceUsd} USDC transfer tx_hash)`}
                className="flex-1 rounded-lg border border-zh-border px-3 py-2 font-mono"
              />
              <button
                type="submit"
                disabled={upgradingPlan !== null}
                className="rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold px-4 py-2 transition shadow-sm disabled:opacity-60"
              >
                {upgradingPlan === "onchain"
                  ? "Verifying USDC Tx…"
                  : `Verify $${targetPriceUsd} & Upgrade`}
              </button>
            </div>
          </form>

          {data?.is_demo_sandbox && (
            <div className="pt-2 border-t border-zh-border/70 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zh-muted">
                Demo Sandbox Only:
              </span>
              <button
                type="button"
                disabled={upgradingPlan !== null}
                onClick={handleSimulateSandboxUpgrade}
                className="rounded-lg border border-emerald-300 bg-zh-emeraldSoft hover:bg-emerald-100 text-zh-emeraldDark font-semibold text-[11px] px-3.5 py-1.5 transition disabled:opacity-60"
              >
                {upgradingPlan === "sandbox"
                  ? "Simulating Upgrade…"
                  : `Simulate Sandbox Upgrade (${targetUpgradePlan})`}
              </button>
            </div>
          )}
        </div>

        {/* White-Label Checkout Branding Card */}
        <div className="lg:col-span-5 rounded-2xl bg-white border border-zh-border p-6 shadow-sm flex flex-col justify-between space-y-4 text-xs">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-zh-muted">
                  Hosted Checkout Studio
                </span>
                <h2 className="text-base font-bold text-zh-obsidian mt-0.5">
                  White-Label Checkout Branding
                </h2>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold border ${
                  isWhitelabelUnlocked
                    ? "bg-zh-emeraldSoft border-emerald-200 text-zh-emeraldDark"
                    : "bg-amber-50 border-amber-200 text-amber-800"
                }`}
              >
                {isWhitelabelUnlocked ? `Unlocked · ${currentPlan}` : "GROWTH+ Required"}
              </span>
            </div>

            {brandingStatus && (
              <div
                className={`rounded-xl p-3 border ${
                  brandingStatus.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {brandingStatus.text}
              </div>
            )}

            <form id="whitelabel-branding-form" onSubmit={handleSaveBranding} className="space-y-3.5">
              <label
                className={`flex items-start gap-2.5 rounded-xl bg-zh-canvas border border-zh-border p-3 ${
                  isWhitelabelUnlocked ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!isWhitelabelUnlocked}
                  checked={whitelabelEnabled}
                  onChange={(e) => setWhitelabelEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600 rounded"
                />
                <div>
                  <div className="font-semibold text-zh-obsidian">
                    Enable White-Label Hosted Checkout (<code>whitelabel_enabled</code>)
                  </div>
                  <p className="text-[11px] text-zh-slate mt-0.5 leading-relaxed">
                    Hides <em>&ldquo;Powered by Zerohold · Mosiken LLC&rdquo;</em> attribution on{" "}
                    <code>checkout.zeroholdpay.com</code> and applies your custom brand accent.
                  </p>
                </div>
              </label>

              <div>
                <label className="block font-semibold text-zh-obsidian mb-1">
                  Brand Accent Hex Color (<code>brand_accent_color</code>)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!isWhitelabelUnlocked}
                    value={previewAccent}
                    onChange={(e) => setBrandAccentColor(e.target.value)}
                    className="h-9 w-11 rounded-lg border border-zh-border bg-white p-0.5 cursor-pointer disabled:opacity-50"
                  />
                  <input
                    type="text"
                    disabled={!isWhitelabelUnlocked}
                    value={brandAccentColor}
                    onChange={(e) => setBrandAccentColor(e.target.value)}
                    placeholder="#059669"
                    pattern="^#[0-9a-fA-F]{6}$"
                    className="flex-1 rounded-lg border border-zh-border px-3 py-2 font-mono disabled:opacity-50"
                  />
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  <span className="text-[10.5px] text-zh-muted mr-1">Presets:</span>
                  {["#059669", "#0F172A", "#2563EB", "#7C3AED"].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={!isWhitelabelUnlocked}
                      onClick={() => setBrandAccentColor(hex)}
                      className="rounded-md border border-zh-border px-2 py-0.5 font-mono text-[10px] text-zh-obsidian hover:border-zh-obsidian disabled:opacity-50 flex items-center gap-1"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full inline-block"
                        style={{ backgroundColor: hex }}
                      />
                      <span>{hex}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-zh-obsidian mb-1">
                  Brand Logo HTTPS URL <span className="font-normal text-zh-muted">(Optional)</span>
                </label>
                <input
                  type="url"
                  disabled={!isWhitelabelUnlocked}
                  value={brandLogoUrl}
                  onChange={(e) => setBrandLogoUrl(e.target.value)}
                  placeholder="https://cdn.yourdomain.com/logo.png"
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono disabled:opacity-50"
                />
              </div>
            </form>
          </div>

          <div className="space-y-3 pt-2 border-t border-zh-border">
            {/* Live Checkout Badge & Footer Preview */}
            <div className="rounded-xl bg-zh-canvas border border-zh-border p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span
                  className="h-6 w-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shadow-sm"
                  style={{ backgroundColor: whitelabelEnabled ? previewAccent : "#0A0F1C" }}
                >
                  {merchantName.slice(0, 1).toUpperCase()}
                </span>
                <span className="font-semibold text-zh-obsidian">{merchantName}</span>
                <span className="text-[10px] font-mono text-zh-muted ml-auto">Preview</span>
              </div>
              <div className="text-[10.5px] text-zh-muted pt-1.5 border-t border-zh-border/70">
                {whitelabelEnabled
                  ? "Direct Non-Custodial Settlement · Verified On-Chain"
                  : "Powered by Zerohold · Mosiken LLC"}
              </div>
            </div>

            {!isWhitelabelUnlocked ? (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Upgrade workspace to <strong>GROWTH ($99/mo)</strong> or{" "}
                <strong>ENTERPRISE ($499/mo)</strong> to unlock White-Label Checkout branding.
              </p>
            ) : (
              <button
                type="submit"
                form="whitelabel-branding-form"
                disabled={savingBranding}
                className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 px-4 transition shadow-sm disabled:opacity-60"
              >
                {savingBranding ? "Saving Branding…" : "Save White-Label Branding"}
              </button>
            )}
          </div>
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
              100% of payer funds transfer directly from <code>Payer → Merchant</code> (<code>feeBps = 0</code>). On Solana, the transaction dynamically compiles into a <strong>1-Leg Direct SPL Transfer</strong> with zero protocol treasury wallet in the transaction message. Monetized off-chain via flat SaaS plans.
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
