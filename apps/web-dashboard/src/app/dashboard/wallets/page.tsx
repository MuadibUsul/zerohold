"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";

interface WalletRow {
  id: string;
  chain: string;
  address: string;
  updated_at: string;
}

interface SecurityLog {
  id: string;
  chain: string;
  previous_address: string | null;
  new_address: string;
  totp_verified: boolean;
  created_at: string;
}

interface ScreeningAuditRow {
  id: string;
  session_id: string | null;
  chain: string | null;
  context: string;
  subject_address: string;
  decision: string;
  sanctioned: boolean;
  oracle_available: boolean;
  source: string;
  oracle_address: string | null;
  risk_score?: number | null;
  risk_categories?: string | null;
  latency_ms: number;
  created_at: string;
}

type DenylistCategory =
  | "RANSOMWARE"
  | "MIXER"
  | "STOLEN_FUNDS"
  | "FRAUD"
  | "MANUAL_AML_BLOCK";

interface DenylistRow {
  id: string;
  merchant_id?: string | null;
  merchantId?: string | null;
  scope?: "GLOBAL" | "MERCHANT";
  chain: string;
  address_norm?: string;
  addressNorm?: string;
  address_display?: string;
  addressDisplay?: string;
  address?: string;
  category: string;
  reason: string;
  source?: string;
  active?: boolean;
  expires_at?: string | null;
  created_at?: string;
}

interface AmlPolicyPayload {
  max_single_tx_usd?: string;
  max_payer_24h_usd?: string;
  max_structuring_tx_1h?: number;
  block_self_dealing?: boolean;
  alert_webhooks_enabled?: boolean;
  aml_max_single_tx_micro_usd?: string | number;
  aml_max_payer_24h_micro_usd?: string | number;
  aml_max_structuring_tx_1h?: number;
  aml_block_self_dealing?: boolean;
  aml_alert_webhooks_enabled?: boolean;
}

interface HeldOrQuarantinedSessionRow {
  id: string;
  status: "COMPLIANCE_HOLD" | "COMPLIANCE_QUARANTINED" | string;
  amount_usd?: string;
  amount_usd_micro?: string | number;
  presentment_display?: string | null;
  expected_display_amount?: string | null;
  locked_chain?: string | null;
  locked_token?: string | null;
  payer_address?: string | null;
  tx_hash?: string | null;
  compliance_hold_reason?: string | null;
  created_at?: string;
}

interface AmlRiskEventRow {
  id: string;
  session_id?: string | null;
  chain?: string | null;
  payer_address: string;
  rule_triggered: string;
  severity: "MEDIUM" | "HIGH" | "CRITICAL" | string;
  action_taken: "BLOCKED" | "COMPLIANCE_HOLD" | "COMPLIANCE_QUARANTINED" | string;
  amount_usd?: string;
  amount_usd_micro?: string | number;
  detail: string;
  resolved?: boolean;
  resolution_note?: string | null;
  created_at?: string;
}

function formatMicroUsd(micro?: string | number | null, fallbackUsd?: string): string {
  if (fallbackUsd) return fallbackUsd;
  if (micro === undefined || micro === null) return "0.00";
  const num = Number(micro);
  if (!Number.isFinite(num)) return "0.00";
  return (num / 1_000_000).toFixed(2);
}

export default function DashboardWalletsSecurityPage() {
  const [wallets, setWallets] = useState<WalletRow[]>([]);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [logs, setLogs] = useState<SecurityLog[]>([]);
  const [screenings, setScreenings] = useState<ScreeningAuditRow[]>([]);

  const [chain, setChain] = useState<"base" | "arbitrum" | "solana" | "polygon" | "bsc">("base");
  const [address, setAddress] = useState("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  const [totpCode, setTotpCode] = useState("");
  const [walletStatus, setWalletStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [totpSetup, setTotpSetup] = useState<{
    secret_base32: string;
    otpauth_uri: string;
  } | null>(null);
  const [verifyCodeInput, setVerifyCodeInput] = useState("");
  const [totpError, setTotpError] = useState<string | null>(null);

  const [ofacAddress, setOfacAddress] = useState("0x098b716b8aaf21512996dc57eb0615e2383e2f96");
  const [ofacResult, setOfacResult] = useState<{
    address: string;
    sanctioned: boolean;
    allowed: boolean;
    decision: string;
    source: string;
    oracleAddress: string | null;
    latencyMs: number;
  } | null>(null);

  // (a) Zero-Restart Dynamic Address Blacklist State
  const [denylist, setDenylist] = useState<DenylistRow[]>([]);
  const [denyAddress, setDenyAddress] = useState("");
  const [denyChain, setDenyChain] = useState<"ANY" | "base" | "arbitrum" | "solana" | "polygon" | "bsc">("ANY");
  const [denyCategory, setDenyCategory] = useState<DenylistCategory>("MANUAL_AML_BLOCK");
  const [denyReason, setDenyReason] = useState("");
  const [denySubmitting, setDenySubmitting] = useState(false);
  const [removingDenyId, setRemovingDenyId] = useState<string | null>(null);
  const [denyFeedback, setDenyFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // (b) Anti-Structuring & Behavioral Velocity Policy State
  const [maxSingleTxUsd, setMaxSingleTxUsd] = useState("50000.00");
  const [maxPayer24hUsd, setMaxPayer24hUsd] = useState("100000.00");
  const [maxStructuringTx1h, setMaxStructuringTx1h] = useState("8");
  const [blockSelfDealing, setBlockSelfDealing] = useState(true);
  const [alertWebhooksEnabled, setAlertWebhooksEnabled] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyFeedback, setPolicyFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // (c) AML Risk Events, Quarantine Review Queue & SAR Export State
  const [heldSessions, setHeldSessions] = useState<HeldOrQuarantinedSessionRow[]>([]);
  const [riskEvents, setRiskEvents] = useState<AmlRiskEventRow[]>([]);
  const [reviewingSessionId, setReviewingSessionId] = useState<string | null>(null);
  const [exportingSar, setExportingSar] = useState(false);
  const [radarFeedback, setRadarFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadComplianceRadar = useCallback(async () => {
    const [denylistRes, policyRes, riskRes] = await Promise.allSettled([
      apiFetch<{
        entries?: DenylistRow[];
        denylist?: DenylistRow[];
        items?: DenylistRow[];
      }>("/v1/compliance/denylist"),
      apiFetch<{ policy?: AmlPolicyPayload } & AmlPolicyPayload>("/v1/compliance/policy"),
      apiFetch<{
        risk_events?: AmlRiskEventRow[];
        events?: AmlRiskEventRow[];
        aml_risk_events?: AmlRiskEventRow[];
        sessions?: HeldOrQuarantinedSessionRow[];
        held_sessions?: HeldOrQuarantinedSessionRow[];
        quarantined_and_held_sessions?: HeldOrQuarantinedSessionRow[];
        held_and_quarantined_sessions?: HeldOrQuarantinedSessionRow[];
        quarantined_sessions?: HeldOrQuarantinedSessionRow[];
        review_sessions?: HeldOrQuarantinedSessionRow[];
      }>("/v1/compliance/risk-events"),
    ]);

    if (denylistRes.status === "fulfilled") {
      const raw = denylistRes.value;
      const list =
        raw.entries ??
        raw.denylist ??
        raw.items ??
        (Array.isArray(raw) ? (raw as DenylistRow[]) : []);
      setDenylist(list);
    }

    if (policyRes.status === "fulfilled") {
      const p: AmlPolicyPayload = policyRes.value.policy ?? policyRes.value;
      if (p.max_single_tx_usd !== undefined || p.aml_max_single_tx_micro_usd !== undefined) {
        setMaxSingleTxUsd(
          p.max_single_tx_usd ?? formatMicroUsd(p.aml_max_single_tx_micro_usd, "50000.00"),
        );
      }
      if (p.max_payer_24h_usd !== undefined || p.aml_max_payer_24h_micro_usd !== undefined) {
        setMaxPayer24hUsd(
          p.max_payer_24h_usd ?? formatMicroUsd(p.aml_max_payer_24h_micro_usd, "100000.00"),
        );
      }
      if (p.max_structuring_tx_1h !== undefined || p.aml_max_structuring_tx_1h !== undefined) {
        setMaxStructuringTx1h(
          String(p.max_structuring_tx_1h ?? p.aml_max_structuring_tx_1h ?? 8),
        );
      }
      if (p.block_self_dealing !== undefined || p.aml_block_self_dealing !== undefined) {
        setBlockSelfDealing(Boolean(p.block_self_dealing ?? p.aml_block_self_dealing));
      }
      if (p.alert_webhooks_enabled !== undefined || p.aml_alert_webhooks_enabled !== undefined) {
        setAlertWebhooksEnabled(
          Boolean(p.alert_webhooks_enabled ?? p.aml_alert_webhooks_enabled),
        );
      }
    }

    if (riskRes.status === "fulfilled") {
      const r = riskRes.value;
      setRiskEvents(r.risk_events ?? r.events ?? r.aml_risk_events ?? []);
      setHeldSessions(
        r.sessions ??
          r.held_sessions ??
          r.quarantined_and_held_sessions ??
          r.held_and_quarantined_sessions ??
          r.quarantined_sessions ??
          r.review_sessions ??
          [],
      );
    }
  }, []);

  const loadData = useCallback(async () => {
    const me = await apiFetch<{
      merchant: { totp_enabled: boolean };
      wallets: WalletRow[];
    }>("/v1/merchants/me");
    setWallets(me.wallets);
    setTotpEnabled(me.merchant.totp_enabled);

    const [logRes, screeningRes] = await Promise.allSettled([
      apiFetch<{ logs: SecurityLog[] }>("/v1/merchants/wallets/logs"),
      apiFetch<{ screenings: ScreeningAuditRow[] }>("/v1/merchants/compliance/screenings"),
    ]);
    if (logRes.status === "fulfilled") setLogs(logRes.value.logs);
    if (screeningRes.status === "fulfilled") setScreenings(screeningRes.value.screenings);

    await loadComplianceRadar();
  }, [loadComplianceRadar]);

  useEffect(() => {
    loadData().catch(() => {});
  }, [loadData]);

  async function handleSaveWallet(e: React.FormEvent) {
    e.preventDefault();
    setWalletStatus(null);
    try {
      const res = await apiFetch<{ security_notice: string }>("/v1/merchants/wallets", {
        method: "POST",
        body: JSON.stringify({ chain, address, totp_code: totpCode || undefined }),
      });
      setWalletStatus({ type: "ok", text: `Saved ${chain.toUpperCase()} wallet. ${res.security_notice}` });
      await loadData();
    } catch (err: unknown) {
      setWalletStatus({ type: "err", text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function startTotpSetup() {
    setTotpError(null);
    try {
      const data = await apiFetch<{
        secret_base32: string;
        otpauth_uri: string;
      }>("/v1/merchants/totp/setup", { method: "POST" });
      setTotpSetup(data);
      setVerifyCodeInput("");
    } catch (err: unknown) {
      setTotpError(err instanceof Error ? err.message : String(err));
    }
  }

  async function confirmTotpVerify() {
    setTotpError(null);
    try {
      await apiFetch("/v1/merchants/totp/verify", {
        method: "POST",
        body: JSON.stringify({ code: verifyCodeInput }),
      });
      setTotpSetup(null);
      setVerifyCodeInput("");
      await loadData();
    } catch (err: unknown) {
      setTotpError(err instanceof Error ? err.message : String(err));
    }
  }

  async function runOfacCheck() {
    const res = await apiFetch<{
      address: string;
      sanctioned: boolean;
      allowed: boolean;
      decision: string;
      source: string;
      oracleAddress: string | null;
      latencyMs: number;
    }>("/v1/merchants/ofac-check", {
      method: "POST",
      body: JSON.stringify({ address: ofacAddress }),
    });
    setOfacResult(res);
    await loadData();
  }

  async function handleAddDenylist(e: React.FormEvent) {
    e.preventDefault();
    setDenyFeedback(null);
    setDenySubmitting(true);
    try {
      await apiFetch("/v1/compliance/denylist", {
        method: "POST",
        body: JSON.stringify({
          address: denyAddress.trim(),
          chain: denyChain,
          category: denyCategory,
          reason: denyReason.trim(),
        }),
      });
      setDenyFeedback({
        type: "ok",
        text: `Blacklisted ${denyAddress.trim()} (${denyChain} · ${denyCategory}) with zero-restart enforcement.`,
      });
      setDenyAddress("");
      setDenyReason("");
      await loadComplianceRadar();
    } catch (err: unknown) {
      setDenyFeedback({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDenySubmitting(false);
    }
  }

  async function handleRemoveDenylist(entryId: string) {
    setDenyFeedback(null);
    setRemovingDenyId(entryId);
    try {
      await apiFetch(`/v1/compliance/denylist/${encodeURIComponent(entryId)}`, {
        method: "DELETE",
      });
      setDenyFeedback({
        type: "ok",
        text: "Removed address from dynamic merchant denylist.",
      });
      await loadComplianceRadar();
    } catch (err: unknown) {
      setDenyFeedback({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRemovingDenyId(null);
    }
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    setPolicyFeedback(null);
    setPolicySaving(true);
    try {
      const parsedLimit = Number.parseInt(maxStructuringTx1h, 10);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 1000) {
        throw new Error("1h Anti-Structuring Rapid Split Limit must be an integer between 1 and 1000.");
      }
      await apiFetch("/v1/compliance/policy", {
        method: "POST",
        body: JSON.stringify({
          max_single_tx_usd: maxSingleTxUsd.trim(),
          max_payer_24h_usd: maxPayer24hUsd.trim(),
          max_structuring_tx_1h: parsedLimit,
          block_self_dealing: blockSelfDealing,
          alert_webhooks_enabled: alertWebhooksEnabled,
        }),
      });
      setPolicyFeedback({
        type: "ok",
        text: "Saved v5 Anti-Structuring & Behavioral Velocity AML Policy.",
      });
      await loadComplianceRadar();
    } catch (err: unknown) {
      setPolicyFeedback({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPolicySaving(false);
    }
  }

  async function handleReviewSession(
    sessionId: string,
    action: "APPROVE_RELEASE" | "PERMANENT_QUARANTINE_AND_DENYLIST",
  ) {
    setRadarFeedback(null);
    setReviewingSessionId(sessionId);
    try {
      await apiFetch(`/v1/compliance/sessions/${encodeURIComponent(sessionId)}/review`, {
        method: "POST",
        body: JSON.stringify({
          action,
          note:
            action === "APPROVE_RELEASE"
              ? "Compliance officer approved velocity hold & released fulfillment webhook"
              : "Compliance officer escalated hold to permanent quarantine & payer denylist",
        }),
      });
      setRadarFeedback({
        type: "ok",
        text:
          action === "APPROVE_RELEASE"
            ? `Session ${sessionId} approved & promoted to PAID (checkout.session.completed dispatched).`
            : `Session ${sessionId} permanently quarantined & payer added to dynamic denylist.`,
      });
      await loadComplianceRadar();
    } catch (err: unknown) {
      setRadarFeedback({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setReviewingSessionId(null);
    }
  }

  async function handleExportSarJson() {
    setRadarFeedback(null);
    setExportingSar(true);
    try {
      const res = await fetch(`${API_URL}/v1/compliance/sar-export.json`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error?.message ?? `SAR export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `zerohold-sar-audit-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err: unknown) {
      setRadarFeedback({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExportingSar(false);
    }
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
            Wallets, TOTP 2FA Lock &amp; AML Radar Command Center
          </h1>
          <p className="text-xs text-zh-muted mt-0.5">
            Iron Law #1: Zero private keys stored; 5-layer anti-black-fund defense combining OFAC SDN, Chainalysis Oracles, Zero-Restart Blacklists, Self-Dealing Guard &amp; Anti-Structuring Velocity Radar.
          </p>
        </div>
        <span className="self-start sm:self-auto rounded-full bg-zh-obsidian text-emerald-300 px-3 py-1 font-mono text-[11px] font-semibold">
          Radar AML v5 · Zero-Restart Active
        </span>
      </div>

      {/* SECTION 1: EXISTING PAYOUT WALLETS, TOTP 2FA & LIVE SCREENER TESTER */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Bind / Update Public Wallet Form */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zh-obsidian">Bound Public Receiving Wallets</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                totpEnabled
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-amber-50 text-amber-800 border border-amber-200"
              }`}
            >
              {totpEnabled ? "🔒 2FA Tamper Lock Active" : "2FA Optional (Enable →)"}
            </span>
          </div>

          <div className="divide-y divide-zh-border rounded-xl border border-zh-border bg-zh-canvas/60">
            {wallets.map((w) => (
              <div key={w.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                <span className="font-bold uppercase text-zh-obsidian w-20">{w.chain}</span>
                <span className="font-mono text-zh-slate truncate flex-1">{w.address}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSaveWallet} className="space-y-3.5 text-xs pt-2">
            {walletStatus && (
              <div
                className={`rounded-xl p-3 border ${
                  walletStatus.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {walletStatus.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-zh-obsidian mb-1">Chain</label>
                <select
                  value={chain}
                  onChange={(e) => setChain(e.target.value as typeof chain)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 bg-white font-semibold"
                >
                  <option value="base">Base (8453)</option>
                  <option value="arbitrum">Arbitrum (42161)</option>
                  <option value="solana">Solana</option>
                  <option value="polygon">Polygon (137)</option>
                  <option value="bsc">BNB Chain (56)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-zh-obsidian">Public Wallet Address</label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddress(
                        "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
                      )
                    }
                    className="text-[11px] text-amber-700 hover:underline"
                  >
                    Test Private-Key Reject Guard
                  </button>
                </div>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                />
              </div>
            </div>

            {totpEnabled && (
              <div>
                <label className="block font-semibold text-zh-obsidian mb-1">
                  6-Digit Authenticator TOTP Code (Required)
                </label>
                <input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  className="w-44 rounded-lg border border-zh-border px-3 py-2 font-mono tracking-widest"
                />
              </div>
            )}

            <button
              type="submit"
              className="rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold px-5 py-2.5 transition"
            >
              Update Public Payout Address
            </button>
          </form>
        </div>

        {/* Right Column: TOTP 2FA Activator + Pluggable ComplianceScreener Tester */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-3.5 text-xs">
            <h2 className="text-sm font-bold text-zh-obsidian">
              Authenticator 2FA (RFC 6238 TOTP)
            </h2>
            <p className="text-zh-slate leading-relaxed">
              Prevents unauthorized payout wallet modifications even if a console session is left unlocked.
            </p>
            {totpError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-red-700">
                {totpError}
              </div>
            )}
            {totpEnabled ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-emerald-900 font-medium">
                ✓ TOTP 2FA Lock is active on all payout wallet modifications (single-use step &amp; 5-attempt lockout active).
              </div>
            ) : totpSetup ? (
              <div className="space-y-3 rounded-xl bg-zh-canvas border border-zh-border p-3.5">
                <div>
                  <div className="text-zh-muted">Base32 Secret (Add in Authenticator / 1Password):</div>
                  <code className="font-mono font-bold text-zh-obsidian break-all">
                    {totpSetup.secret_base32}
                  </code>
                </div>
                <div>
                  <div className="text-zh-muted mb-1">
                    Enter 6-Digit Authenticator Code to Activate:
                  </div>
                  <input
                    value={verifyCodeInput}
                    onChange={(e) => setVerifyCodeInput(e.target.value)}
                    placeholder="123456"
                    maxLength={6}
                    className="w-full rounded-lg border border-zh-border bg-white px-3 py-1.5 font-mono font-bold tracking-widest"
                  />
                </div>
                <button
                  type="button"
                  onClick={confirmTotpVerify}
                  className="w-full rounded-lg bg-zh-emeraldDark text-white font-semibold py-2"
                >
                  Verify &amp; Enable 2FA Wallet Lock
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={startTotpSetup}
                className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
              >
                Enable 2FA Wallet Tamper Lock
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-3.5 text-xs">
            <h2 className="text-sm font-bold text-zh-obsidian">
              Live ComplianceScreener Tester (SDN + Oracle + KYT)
            </h2>
            <p className="text-zh-slate leading-relaxed">
              Screens EVM addresses against deterministic OFAC SDN sets, Chainalysis on-chain oracles (<code className="text-zh-emeraldDark">0x3A91…739B</code> on Base, <code className="text-zh-emeraldDark">0x40C5…C8fb</code> on Arbitrum/ETH), and optional KYT cluster risk adapters.
            </p>
            <div className="flex gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setOfacAddress("0x098b716b8aaf21512996dc57eb0615e2383e2f96")}
                className="text-amber-700 hover:underline font-medium"
              >
                Preset: OFAC Sanctioned
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => setOfacAddress("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266")}
                className="text-zh-emeraldDark hover:underline font-medium"
              >
                Preset: Clean EOA
              </button>
            </div>
            <input
              value={ofacAddress}
              onChange={(e) => setOfacAddress(e.target.value)}
              className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
            />
            <button
              type="button"
              onClick={runOfacCheck}
              className="w-full rounded-xl bg-zh-canvas hover:bg-slate-100 border border-zh-border font-semibold text-zh-obsidian py-2.5 transition"
            >
              Screen Wallet Live
            </button>

            {ofacResult && (
              <div
                className={`rounded-xl p-3 border font-mono text-[11px] ${
                  !ofacResult.allowed
                    ? "bg-red-50 border-red-200 text-red-800"
                    : "bg-emerald-50 border-emerald-200 text-emerald-800"
                }`}
              >
                <div>
                  Decision:{" "}
                  {ofacResult.sanctioned
                    ? "⛔ SANCTIONED / HIGH-RISK (BLOCKED)"
                    : ofacResult.allowed
                      ? "✓ ALLOW (CLEAN)"
                      : `⚠ BLOCKED (${ofacResult.decision})`}
                </div>
                <div>Source: {ofacResult.source}</div>
                {ofacResult.oracleAddress && <div>Oracle: {ofacResult.oracleAddress}</div>}
                <div>Latency: {ofacResult.latencyMs}ms</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2: (a) ZERO-RESTART DYNAMIC ADDRESS BLACKLIST + (b) ANTI-STRUCTURING & VELOCITY POLICY */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* (a) Zero-Restart Dynamic Address Blacklist */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-zh-obsidian">
                Zero-Restart Dynamic Address Blacklist
              </h2>
              <p className="text-xs text-zh-muted mt-0.5">
                Instantly block EVM (<code className="font-mono">0x…</code>) or Solana (<code className="font-mono">Base58</code>) addresses across router quotes, <code className="font-mono">x402</code>, ERC-7683 intents, and chain indexers without container restarts.
              </p>
            </div>
            <span className="rounded-full bg-rose-50 border border-rose-200 text-rose-700 px-2.5 py-0.5 font-mono text-[10px] font-bold">
              {denylist.length} Active Rules
            </span>
          </div>

          {denyFeedback && (
            <div
              className={`rounded-xl p-3 border text-xs ${
                denyFeedback.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {denyFeedback.text}
            </div>
          )}

          <form onSubmit={handleAddDenylist} className="space-y-3 text-xs rounded-xl bg-zh-canvas/70 border border-zh-border p-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="block font-semibold text-zh-obsidian mb-1">
                  EVM (0x…) or Solana (Base58) Address
                </label>
                <input
                  required
                  value={denyAddress}
                  onChange={(e) => setDenyAddress(e.target.value)}
                  placeholder="0x... or Base58 public key"
                  className="w-full rounded-lg border border-zh-border bg-white px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block font-semibold text-zh-obsidian mb-1">Network Scope</label>
                <select
                  value={denyChain}
                  onChange={(e) => setDenyChain(e.target.value as typeof denyChain)}
                  className="w-full rounded-lg border border-zh-border bg-white px-3 py-2 font-semibold"
                >
                  <option value="ANY">ANY (All Chains)</option>
                  <option value="base">Base</option>
                  <option value="arbitrum">Arbitrum</option>
                  <option value="solana">Solana</option>
                  <option value="polygon">Polygon</option>
                  <option value="bsc">BNB Chain</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block font-semibold text-zh-obsidian mb-1">Risk Category</label>
                <select
                  value={denyCategory}
                  onChange={(e) => setDenyCategory(e.target.value as DenylistCategory)}
                  className="w-full rounded-lg border border-zh-border bg-white px-3 py-2 font-mono font-semibold"
                >
                  <option value="MANUAL_AML_BLOCK">MANUAL_AML_BLOCK</option>
                  <option value="RANSOMWARE">RANSOMWARE</option>
                  <option value="MIXER">MIXER</option>
                  <option value="STOLEN_FUNDS">STOLEN_FUNDS</option>
                  <option value="FRAUD">FRAUD</option>
                </select>
              </div>
              <div className="sm:col-span-7">
                <label className="block font-semibold text-zh-obsidian mb-1">Audit Reason</label>
                <input
                  required
                  value={denyReason}
                  onChange={(e) => setDenyReason(e.target.value)}
                  placeholder="e.g. Exploit counterparty / chargeback abuse"
                  className="w-full rounded-lg border border-zh-border bg-white px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={denySubmitting}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold px-4 py-2 transition"
              >
                {denySubmitting ? "Enforcing Block…" : "⛔ Blacklist Address Now"}
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-zh-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-zh-canvas border-b border-zh-border text-[10.5px] uppercase tracking-wider text-zh-muted">
                    <th className="py-2.5 px-3 font-semibold">Scope &amp; Chain</th>
                    <th className="py-2.5 px-3 font-semibold">Address</th>
                    <th className="py-2.5 px-3 font-semibold">Category &amp; Reason</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zh-border">
                  {denylist.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-5 px-3 text-center text-zh-muted">
                        No active dynamic denylist entries yet. Add an address above for immediate zero-restart blocking.
                      </td>
                    </tr>
                  ) : (
                    denylist.map((entry) => {
                      const resolvedScope =
                        entry.scope ??
                        (entry.merchant_id || entry.merchantId ? "MERCHANT" : "GLOBAL");
                      const displayAddr =
                        entry.address_display ??
                        entry.addressDisplay ??
                        entry.address ??
                        entry.address_norm ??
                        entry.addressNorm ??
                        "—";
                      return (
                        <tr key={entry.id} className="hover:bg-zh-canvas/50">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-bold mr-1.5 ${
                                resolvedScope === "GLOBAL"
                                  ? "bg-zh-obsidian text-amber-300"
                                  : "bg-slate-100 text-zh-obsidian border border-zh-border"
                              }`}
                            >
                              {resolvedScope}
                            </span>
                            <span className="font-mono text-[10.5px] uppercase text-zh-muted">
                              {entry.chain}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-zh-obsidian break-all max-w-[210px]">
                            {displayAddr}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-block rounded bg-rose-50 border border-rose-200 text-rose-700 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                              {entry.category}
                            </span>
                            <div className="text-[11px] text-zh-slate mt-0.5 leading-snug">
                              {entry.reason}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {resolvedScope === "MERCHANT" ? (
                              <button
                                type="button"
                                disabled={removingDenyId === entry.id}
                                onClick={() => handleRemoveDenylist(entry.id)}
                                className="rounded-lg border border-zh-border bg-white hover:border-rose-300 hover:text-rose-700 px-2.5 py-1 text-[11px] font-semibold text-zh-slate transition disabled:opacity-50"
                              >
                                {removingDenyId === entry.id ? "Removing…" : "Remove"}
                              </button>
                            ) : (
                              <span className="font-mono text-[10px] text-zh-muted">
                                Global Lock
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* (b) Anti-Structuring & Behavioral Velocity Policy */}
        <div className="lg:col-span-5 rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-zh-obsidian">
                Anti-Structuring &amp; Behavioral Velocity Policy
              </h2>
              <p className="text-xs text-zh-muted mt-0.5">
                Automated smurfing, single-order cap, 24h cumulative velocity, and self-dealing wash-trade thresholds.
              </p>
            </div>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 text-zh-emeraldDark px-2.5 py-0.5 font-mono text-[10px] font-bold">
              Policy Engine
            </span>
          </div>

          {policyFeedback && (
            <div
              className={`rounded-xl p-3 border text-xs ${
                policyFeedback.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {policyFeedback.text}
            </div>
          )}

          <form onSubmit={handleSavePolicy} className="space-y-3.5 text-xs">
            <div>
              <label className="block font-semibold text-zh-obsidian mb-1">
                Single-Order Hold Threshold (USD · <code className="font-mono">max_single_tx_usd</code>)
              </label>
              <input
                required
                value={maxSingleTxUsd}
                onChange={(e) => setMaxSingleTxUsd(e.target.value)}
                placeholder="50000.00"
                className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
              />
              <p className="text-[11px] text-zh-muted mt-1">
                Orders exceeding this amount trigger <code className="font-mono">SINGLE_TX_THRESHOLD</code> (<code className="font-mono">COMPLIANCE_HOLD</code>).
              </p>
            </div>

            <div>
              <label className="block font-semibold text-zh-obsidian mb-1">
                24h Per-Payer Cumulative Cap (USD · <code className="font-mono">max_payer_24h_usd</code>)
              </label>
              <input
                required
                value={maxPayer24hUsd}
                onChange={(e) => setMaxPayer24hUsd(e.target.value)}
                placeholder="100000.00"
                className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
              />
              <p className="text-[11px] text-zh-muted mt-1">
                Rolling 24h volume per payer wallet before <code className="font-mono">VELOCITY_24H_CAP</code> hold.
              </p>
            </div>

            <div>
              <label className="block font-semibold text-zh-obsidian mb-1">
                1h Anti-Structuring Rapid Split Limit (<code className="font-mono">max_structuring_tx_1h</code>)
              </label>
              <input
                required
                type="number"
                min={1}
                max={1000}
                value={maxStructuringTx1h}
                onChange={(e) => setMaxStructuringTx1h(e.target.value)}
                className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
              />
              <p className="text-[11px] text-zh-muted mt-1">
                Detects smurfing bursts (&ge; N split payments from one wallet within 60 minutes).
              </p>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-zh-canvas border border-zh-border p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={blockSelfDealing}
                onChange={(e) => setBlockSelfDealing(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-600 rounded"
              />
              <div>
                <div className="font-semibold text-zh-obsidian">
                  Self-Dealing Wash-Trade Block (<code className="font-mono">block_self_dealing</code>)
                </div>
                <div className="text-[11px] text-zh-slate leading-relaxed">
                  Rejects checkouts paid from your own bound merchant payout wallets (<code className="font-mono">SELF_DEALING_WASH_TRADE</code>).
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl bg-zh-canvas border border-zh-border p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={alertWebhooksEnabled}
                onChange={(e) => setAlertWebhooksEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-600 rounded"
              />
              <div>
                <div className="font-semibold text-zh-obsidian">
                  Quarantine Risk Alert Webhooks (<code className="font-mono">alert_webhooks_enabled</code>)
                </div>
                <div className="text-[11px] text-zh-slate leading-relaxed">
                  Always suppresses <code className="font-mono">checkout.session.completed</code>; when enabled, emits signed <code className="font-mono">checkout.session.compliance_hold</code> &amp; <code className="font-mono">checkout.session.compliance_quarantined</code> alerts.
                </div>
              </div>
            </label>

            <button
              type="submit"
              disabled={policySaving}
              className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark disabled:opacity-60 text-white font-semibold py-2.5 transition"
            >
              {policySaving ? "Saving AML Policy…" : "Save AML Policy"}
            </button>
          </form>
        </div>
      </div>

      {/* SECTION 3: (c) AML RISK EVENTS, QUARANTINE REVIEW QUEUE & SAR EXPORT */}
      <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zh-border pb-4">
          <div>
            <h2 className="text-base font-bold text-zh-obsidian">
              AML Risk Events, Quarantine Review Queue &amp; SAR Export
            </h2>
            <p className="text-xs text-zh-muted mt-0.5">
              Review behavioral <code className="font-mono">COMPLIANCE_HOLD</code> transfers, inspect immutable <code className="font-mono">aml_risk_events</code>, and export regulator-ready SAR JSON (<code className="font-mono">zerohold.aml.sar.v5</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadComplianceRadar()}
              className="rounded-full border border-zh-border bg-zh-canvas hover:bg-slate-100 text-zh-obsidian font-semibold text-xs px-3.5 py-2 transition"
            >
              ↻ Refresh Queue
            </button>
            <button
              type="button"
              disabled={exportingSar}
              onClick={handleExportSarJson}
              className="rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark disabled:opacity-60 text-white font-semibold text-xs px-4 py-2 transition shadow-sm"
            >
              {exportingSar ? "Exporting SAR…" : "⬇ Export SAR Audit Report (.json)"}
            </button>
          </div>
        </div>

        {radarFeedback && (
          <div
            className={`rounded-xl p-3 border text-xs ${
              radarFeedback.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {radarFeedback.text}
          </div>
        )}

        {/* Held / Quarantined Sessions Review Queue */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zh-muted">
              Held &amp; Quarantined Sessions Review Queue ({heldSessions.length})
            </h3>
            <span className="text-[11px] text-zh-muted">
              Sanctioned / Blacklisted quarantines are cryptographically locked from release
            </span>
          </div>

          {heldSessions.length === 0 ? (
            <div className="rounded-xl bg-zh-canvas/70 border border-zh-border px-4 py-5 text-xs text-zh-muted text-center">
              No sessions currently in <code className="font-mono">COMPLIANCE_HOLD</code> or <code className="font-mono">COMPLIANCE_QUARANTINED</code>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {heldSessions.map((s) => {
                const isHold = s.status === "COMPLIANCE_HOLD";
                const usdFormatted = formatMicroUsd(s.amount_usd_micro, s.amount_usd);
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs ${
                      isHold
                        ? "bg-amber-50/50 border-amber-200"
                        : "bg-rose-50/50 border-rose-200"
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                            isHold
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : "bg-rose-100 text-rose-800 border border-rose-300"
                          }`}
                        >
                          {s.status}
                        </span>
                        <span className="font-mono font-bold text-zh-obsidian">
                          {s.presentment_display ?? `$${usdFormatted} USD`}
                        </span>
                        {s.locked_chain && (
                          <span className="font-mono text-[11px] uppercase text-zh-slate">
                            · {s.locked_chain} {s.locked_token ?? ""}
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-zh-muted">{s.id}</span>
                      </div>
                      {s.payer_address && (
                        <div className="font-mono text-[11px] text-zh-slate break-all">
                          Payer: <span className="text-zh-obsidian">{s.payer_address}</span>
                        </div>
                      )}
                      {s.compliance_hold_reason && (
                        <div
                          className={`text-[11px] font-medium ${
                            isHold ? "text-amber-900" : "text-rose-800"
                          }`}
                        >
                          Reason: {s.compliance_hold_reason}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isHold ? (
                        <>
                          <button
                            type="button"
                            disabled={reviewingSessionId === s.id}
                            onClick={() => handleReviewSession(s.id, "APPROVE_RELEASE")}
                            className="rounded-xl bg-zh-emeraldDark hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold px-3.5 py-2 transition"
                          >
                            {reviewingSessionId === s.id ? "Processing…" : "Approve & Release"}
                          </button>
                          <button
                            type="button"
                            disabled={reviewingSessionId === s.id}
                            onClick={() =>
                              handleReviewSession(s.id, "PERMANENT_QUARANTINE_AND_DENYLIST")
                            }
                            className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold px-3.5 py-2 transition"
                          >
                            Quarantine &amp; Blacklist Payer
                          </button>
                        </>
                      ) : (
                        <span className="rounded-xl bg-white border border-rose-300 text-rose-800 font-mono text-[11px] font-semibold px-3.5 py-2">
                          Locked (Sanctions / Blacklist — Cannot Release)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent aml_risk_events Stream */}
        <div className="space-y-3 pt-2 border-t border-zh-border">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zh-muted">
            Immutable AML Risk Events Stream (<code className="font-mono">aml_risk_events</code> · {riskEvents.length})
          </h3>

          {riskEvents.length === 0 ? (
            <div className="rounded-xl bg-zh-canvas/70 border border-zh-border px-4 py-5 text-xs text-zh-muted text-center">
              No AML risk triggers recorded yet across velocity, anti-structuring, self-dealing, or denylist rules.
            </div>
          ) : (
            <div className="rounded-xl border border-zh-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-zh-canvas border-b border-zh-border text-[10.5px] uppercase tracking-wider text-zh-muted">
                      <th className="py-2.5 px-3 font-semibold">Rule Triggered</th>
                      <th className="py-2.5 px-3 font-semibold">Severity</th>
                      <th className="py-2.5 px-3 font-semibold">Action Taken</th>
                      <th className="py-2.5 px-3 font-semibold">Payer Address</th>
                      <th className="py-2.5 px-3 font-semibold">Detail &amp; Resolution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zh-border">
                    {riskEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-zh-canvas/50">
                        <td className="py-2.5 px-3 font-mono text-[11px] font-bold text-zh-obsidian whitespace-nowrap">
                          {ev.rule_triggered}
                          {ev.chain && (
                            <span className="ml-1.5 font-normal uppercase text-zh-muted">
                              ({ev.chain})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              ev.severity === "CRITICAL"
                                ? "bg-rose-100 text-rose-800 border border-rose-300"
                                : ev.severity === "HIGH"
                                  ? "bg-amber-100 text-amber-900 border border-amber-300"
                                  : "bg-slate-100 text-zh-slate border border-zh-border"
                            }`}
                          >
                            {ev.severity}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                              ev.action_taken === "COMPLIANCE_HOLD"
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {ev.action_taken}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-zh-slate break-all max-w-[210px]">
                          {ev.payer_address}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-zh-slate">
                          <div>{ev.detail}</div>
                          {ev.resolved && (
                            <div className="text-emerald-700 font-medium mt-0.5">
                              ✓ Resolved {ev.resolution_note ? `— ${ev.resolution_note}` : ""}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {logs.length > 0 && (
        <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm">
          <h3 className="text-sm font-bold text-zh-obsidian mb-3">
            24-Hour Wallet Change Security Notification Audit Trail
          </h3>
          <div className="space-y-2 text-xs">
            {logs.map((l) => (
              <div
                key={l.id}
                className="rounded-lg bg-zh-canvas border border-zh-border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-bold uppercase text-zh-obsidian mr-2">{l.chain}</span>
                  <span className="font-mono text-zh-slate">{l.new_address}</span>
                </div>
                <div className="text-[11px] text-zh-muted">
                  2FA Verified: <strong>{l.totp_verified ? "Yes" : "Initial"}</strong> · Email Dispatched
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {screenings.length > 0 && (
        <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-sm">
          <h3 className="text-sm font-bold text-zh-obsidian mb-3">
            Immutable Compliance Screening Audit Log (3-Checkpoint Trail)
          </h3>
          <div className="space-y-2 text-xs">
            {screenings.slice(0, 12).map((s) => (
              <div
                key={s.id}
                className="rounded-lg bg-zh-canvas border border-zh-border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span
                    className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-bold mr-2 ${
                      s.decision === "ALLOW"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}
                  >
                    {s.decision}
                  </span>
                  <span className="font-semibold text-zh-obsidian mr-2">{s.context}</span>
                  <span className="font-mono text-zh-slate break-all">{s.subject_address}</span>
                </div>
                <div className="text-[11px] text-zh-muted font-mono">
                  {s.source} · {s.latency_ms}ms
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
