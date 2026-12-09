"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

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

  const loadData = useCallback(async () => {
    const me = await apiFetch<{
      merchant: { totp_enabled: boolean };
      wallets: WalletRow[];
    }>("/v1/merchants/me");
    setWallets(me.wallets);
    setTotpEnabled(me.merchant.totp_enabled);

    const logData = await apiFetch<{ logs: SecurityLog[] }>("/v1/merchants/wallets/logs");
    setLogs(logData.logs);

    const screeningData = await apiFetch<{ screenings: ScreeningAuditRow[] }>(
      "/v1/merchants/compliance/screenings",
    );
    setScreenings(screeningData.screenings);
  }, []);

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

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zh-obsidian">
          Payout Wallets, TOTP 2FA Lock &amp; Pluggable Compliance Screener
        </h1>
        <p className="text-xs text-zh-muted mt-0.5">
          Iron Law #1: Zero private keys stored; payout address edits enforce RFC 6238 2FA, OFAC SDN + Chainalysis Oracle + KYT risk checks, and immutable audit logs.
        </p>
      </div>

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
