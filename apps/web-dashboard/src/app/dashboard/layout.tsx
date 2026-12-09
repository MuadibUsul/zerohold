"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { API_URL, apiFetch } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/dashboard", index: "01", label: "Overview", badge: null },
  { href: "/dashboard/payments", index: "02", label: "Payments & CSV", badge: null },
  { href: "/dashboard/wallets", index: "03", label: "Wallets & 2FA", badge: "2FA" },
  { href: "/dashboard/credits", index: "04", label: "Fee Mode & Credits", badge: "0 bps" },
  { href: "/dashboard/developers", index: "05", label: "Developers", badge: null },
  { href: "/dashboard/x402", index: "06", label: "Mandates & x402", badge: "402" },
];

interface MerchantSummary {
  id: string;
  name: string;
  email: string;
  credit_balance_usd: string;
  fee_routing_mode?: string;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [merchants, setMerchants] = useState<MerchantSummary[]>([]);
  const [activeMerchantId, setActiveMerchantId] = useState<string>("merch_sandbox_01");

  // API Key Console Sign-In Modal (HttpOnly Session Cookie — Zero localStorage Secret Keys)
  const [showSignInModal, setShowSignInModal] = useState(false);
  const [signInSecretKey, setSignInSecretKey] = useState("");
  const [signInSubmitting, setSignInSubmitting] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  // Instant Cryptographic Self-Serve Onboarding Modal (with Mandatory ToS & Prohibited Use Attestation)
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regWallet, setRegWallet] = useState("0x90F79bf6EB2c4f870365E785982E1f101E93b906");
  const [regTosAccepted, setRegTosAccepted] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [newCredentials, setNewCredentials] = useState<{
    merchantId: string;
    name: string;
    publishable_key: string;
    secret_key: string;
    webhook_secret: string;
  } | null>(null);

  // Quick Create Session Modal
  const [showCreateSession, setShowCreateSession] = useState(false);
  const [csAmount, setCsAmount] = useState("149.00");
  const [csDesc, setCsDesc] = useState("AI SaaS Pro Subscription");
  const [csRef, setCsRef] = useState(`ord_${Date.now().toString().slice(-5)}`);
  const [createdCheckoutUrl, setCreatedCheckoutUrl] = useState<string | null>(null);

  async function loadMerchants() {
    try {
      const me = await apiFetch<{ merchant: { id: string } }>("/v1/merchants/me");
      setActiveMerchantId(me.merchant.id);
      const res = await fetch(`${API_URL}/v1/merchants`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setMerchants(data.merchants ?? []);
      }
    } catch {
      setShowSignInModal(true);
    }
  }

  useEffect(() => {
    window.localStorage.removeItem("zerohold_secret_key");
    loadMerchants();
  }, []);

  async function switchMerchant(id: string) {
    if (id === "merch_sandbox_01") {
      const res = await fetch(`${API_URL}/v1/merchants/session/demo`, {
        method: "POST",
        credentials: "include",
      });
      if (res.ok) {
        setActiveMerchantId(id);
        window.location.reload();
        return;
      }
    }
    if (id !== activeMerchantId) {
      setShowSignInModal(true);
    }
  }

  async function handleApiKeySignIn(e: React.FormEvent) {
    e.preventDefault();
    setSignInSubmitting(true);
    setSignInError(null);
    try {
      const res = await fetch(`${API_URL}/v1/merchants/session/login`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret_key: signInSecretKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Invalid API key");
      setSignInSecretKey("");
      setShowSignInModal(false);
      window.location.reload();
    } catch (err: unknown) {
      setSignInError(err instanceof Error ? err.message : String(err));
    } finally {
      setSignInSubmitting(false);
    }
  }

  async function handleSignOut() {
    await fetch(`${API_URL}/v1/merchants/session/logout`, {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
    setShowSignInModal(true);
  }

  async function handleSelfServeOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!regTosAccepted) {
      setRegError("You must accept the Terms of Service and Prohibited Use Policy attestation to provision API credentials.");
      return;
    }
    setRegSubmitting(true);
    setRegError(null);
    try {
      const res = await fetch(`${API_URL}/v1/merchants`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          evmWalletAddress: regWallet,
          tosAccepted: true,
          prohibitedUseAttested: true,
          tosVersion: "2026-04-v2",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Onboarding failed");
      setNewCredentials({
        merchantId: data.merchant.id,
        name: data.merchant.name,
        ...data.credentials,
      });
      setActiveMerchantId(data.merchant.id);
      await loadMerchants();
    } catch (err: unknown) {
      setRegError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegSubmitting(false);
    }
  }

  async function handleQuickCreateSession(e: React.FormEvent) {
    e.preventDefault();
    const dashboardOrigin =
      typeof window !== "undefined"
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_DASHBOARD_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "");
    const res = await apiFetch<{ url: string }>("/v1/checkout/sessions", {
      method: "POST",
      body: JSON.stringify({
        amount_usd: csAmount,
        description: csDesc,
        client_reference_id: csRef,
        success_url: `${dashboardOrigin}/dashboard/payments`,
        cancel_url: `${dashboardOrigin}/dashboard`,
      }),
    });
    setCreatedCheckoutUrl(res.url);
  }

  return (
    <div className="min-h-screen zh-atmosphere-bg flex flex-col md:flex-row">
      <meta name="robots" content="noindex, nofollow" />
      {/* PRECISION MINIMALIST WORKBENCH SIDEBAR */}
      <aside className="w-full md:w-64 shrink-0 bg-white/80 backdrop-blur-2xl border-b md:border-b-0 md:border-r border-zh-border flex flex-col justify-between">
        <div className="p-5">
          <div className="flex items-center justify-between mb-6">
            <Link href="/" className="flex items-center gap-2.5">
              <ZeroholdRibbonLogo size={26} />
              <span className="font-medium tracking-[-0.03em] text-zh-obsidian text-[19px]">
                Zerohold
              </span>
            </Link>
            <span className="rounded-full bg-zh-emeraldSoft border border-emerald-200 text-zh-emeraldDark px-2.5 py-0.5 font-mono text-[10px] font-semibold">
              0% Custody
            </span>
          </div>

          {/* Merchant Switcher + Instant Cryptographic Self-Serve Onboarding */}
          <div className="mb-6 space-y-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zh-muted">
              Active Merchant Workspace
            </label>
            <select
              value={activeMerchantId}
              onChange={(e) => switchMerchant(e.target.value)}
              className="w-full rounded-lg border border-zh-border bg-zh-canvas px-2.5 py-2 text-xs font-semibold text-zh-obsidian focus:outline-none focus:border-zh-emerald"
            >
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (${m.credit_balance_usd} Credit)
                </option>
              ))}
              {merchants.length === 0 && (
                <option value="merch_sandbox_01">Acme Cloud</option>
              )}
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewCredentials(null);
                  setRegError(null);
                  setRegTosAccepted(false);
                  setShowRegisterModal(true);
                }}
                className="rounded-lg border border-dashed border-zh-emerald/60 hover:border-zh-emeraldDark hover:bg-zh-emeraldSoft py-1.5 px-2 text-[11px] font-semibold text-zh-emeraldDark transition"
              >
                + New Merchant
              </button>
              <button
                type="button"
                onClick={() => {
                  setSignInError(null);
                  setShowSignInModal(true);
                }}
                className="rounded-lg border border-zh-border bg-white hover:border-zh-obsidian py-1.5 px-2 text-[11px] font-semibold text-zh-obsidian transition"
              >
                API Key Login
              </button>
            </div>
          </div>

          <nav className="space-y-0.5 border-l border-zh-border ml-1">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between pl-3.5 pr-2.5 py-2 text-xs transition border-l-2 -ml-[1px] ${
                    active
                      ? "border-zh-emerald text-zh-obsidian font-semibold bg-zh-emeraldSoft/80 rounded-r-lg"
                      : "border-transparent text-zh-slate hover:text-zh-obsidian hover:bg-zh-canvas rounded-r-lg font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="zh-mono-tag text-[10px] opacity-70">{item.index}</span>
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 zh-mono-tag text-[9px] font-semibold ${
                        active
                          ? "bg-zh-obsidian text-white"
                          : "bg-zh-canvas border border-zh-border text-zh-muted"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-5 border-t border-zh-border space-y-2 text-xs">
          <Link
            href="/demo/saas-billing"
            className="flex items-center justify-between rounded-full bg-zh-canvas hover:bg-slate-100 border border-zh-border px-3.5 py-2 font-medium text-zh-obsidian transition"
          >
            <span>SaaS Billing Sandbox</span>
            <span className="text-zh-emeraldDark">↗</span>
          </Link>
          <div className="pt-2 border-t border-zh-border/80 flex items-center justify-between px-1">
            <MosikenBadge compact />
            <span className="zh-mono-tag text-[9.5px] text-zh-muted">CAP 100 BPS</span>
          </div>
        </div>
      </aside>

      {/* MAIN WORKBENCH CONTENT */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/75 backdrop-blur-2xl border-b border-zh-border px-6 lg:px-10 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-zh-slate">
            <span className="h-2 w-2 rounded-full bg-zh-emerald" />
            <span>Dual-RPC Reorg Scanner Active · HTTP 451 Geo-Fence &amp; OFAC/KYT Screener Online</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-full border border-zh-border bg-white/90 hover:bg-white text-zh-slate hover:text-zh-obsidian font-medium text-xs px-3.5 py-1.5 transition"
            >
              Switch / Lock
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatedCheckoutUrl(null);
                setShowCreateSession(true);
              }}
              className="zh-cta-pill rounded-full text-white font-medium text-xs px-5 py-2 transition"
            >
              + Create Checkout Session
            </button>
          </div>
        </header>

        <main className="flex-1 px-6 lg:px-10 py-8 max-w-6xl w-full">{children}</main>
      </div>

      {/* HTTP-ONLY SESSION SIGN-IN MODAL */}
      {showSignInModal && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border shadow-zh-elevated p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-zh-obsidian">
                Sign In with Merchant API Key
              </h3>
              <button
                type="button"
                onClick={() => setShowSignInModal(false)}
                className="text-zh-muted hover:text-zh-obsidian text-sm font-bold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-zh-slate leading-relaxed mb-4">
              Your key is exchanged over TLS for an <code className="text-zh-emeraldDark">HttpOnly</code> server session cookie and is never stored in browser <code className="text-zh-slate">localStorage</code>.
            </p>
            <form onSubmit={handleApiKeySignIn} className="space-y-3.5 text-xs">
              {signInError && (
                <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                  {signInError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-zh-obsidian mb-1">
                  Merchant Secret Key (<code>zh_mk_live_...</code>)
                </label>
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={signInSecretKey}
                  onChange={(e) => setSignInSecretKey(e.target.value)}
                  placeholder="zh_mk_live_..."
                  className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={signInSubmitting}
                className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
              >
                {signInSubmitting ? "Verifying SHA-256 Key…" : "Establish HttpOnly Console Session →"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* INSTANT CRYPTOGRAPHIC SELF-SERVE ONBOARDING MODAL */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-2xl bg-white border border-zh-border shadow-zh-elevated p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-zh-obsidian">
                Instant Cryptographic Self-Serve Onboarding
              </h3>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="text-zh-muted hover:text-zh-obsidian text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {newCredentials ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-4 text-xs text-emerald-950">
                  <strong>Workspace Active (SAAS_DIRECT · 0 bps on-chain fee)!</strong> Copy your secret key now — it is stored hashed (SHA-256) and shown only once.
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-zh-muted mb-1">Publishable Key</div>
                    <code className="block rounded-lg bg-zh-canvas border border-zh-border p-2.5 font-mono break-all">
                      {newCredentials.publishable_key}
                    </code>
                  </div>
                  <div>
                    <div className="font-semibold text-zh-muted mb-1">Merchant Secret Key (Save Now)</div>
                    <code className="block rounded-lg bg-zh-obsidian text-emerald-300 p-2.5 font-mono break-all">
                      {newCredentials.secret_key}
                    </code>
                  </div>
                  <div>
                    <div className="font-semibold text-zh-muted mb-1">HMAC Webhook Secret</div>
                    <code className="block rounded-lg bg-zh-canvas border border-zh-border p-2.5 font-mono break-all">
                      {newCredentials.webhook_secret}
                    </code>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowRegisterModal(false);
                    window.location.reload();
                  }}
                  className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs py-3 transition"
                >
                  Enter {newCredentials.name} Console →
                </button>
              </div>
            ) : (
              <form onSubmit={handleSelfServeOnboarding} className="space-y-4 text-xs">
                <p className="text-zh-slate leading-relaxed">
                  Non-custodial software routing: bind your public receiving address (screened live against OFAC &amp; KYT compliance lists) and attest to the Terms of Service to provision <code>zh_mk_live_</code> credentials.
                </p>
                {regError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                    {regError}
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Product / SaaS Name</label>
                  <input
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Nexus MCP Server"
                    className="w-full rounded-lg border border-zh-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Developer Email</label>
                  <input
                    required
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="founder@nexus-mcp.dev"
                    className="w-full rounded-lg border border-zh-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">
                    Public EVM Receiving Address (EOA / Safe Multisig — Never Private Key!)
                  </label>
                  <input
                    required
                    value={regWallet}
                    onChange={(e) => setRegWallet(e.target.value)}
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                  />
                </div>

                {/* Mandatory Terms of Service & Prohibited Use Policy Attestation Gate */}
                <label className="flex items-start gap-2.5 rounded-xl bg-zh-canvas border border-zh-border p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={regTosAccepted}
                    onChange={(e) => setRegTosAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-emerald-600 rounded border-zh-border"
                  />
                  <span className="text-[11.5px] leading-relaxed text-zh-slate">
                    I accept the{" "}
                    <Link href="/legal/terms" target="_blank" className="text-zh-emeraldDark font-semibold underline">
                      Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link href="/legal/acceptable-use" target="_blank" className="text-zh-emeraldDark font-semibold underline">
                      Prohibited Use Policy
                    </Link>
                    , and attest that this workspace will not route transactions for unlicensed gambling, darknet markets,
                    ransomware, mixers, sanctions evasion, or fraud.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={regSubmitting || !regTosAccepted}
                  className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 transition"
                >
                  {regSubmitting ? "Provisioning Keys…" : "Attest & Provision zh_mk_ Credentials →"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* QUICK CREATE CHECKOUT SESSION MODAL */}
      {showCreateSession && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border shadow-zh-elevated p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zh-obsidian">Create Hosted Checkout Session</h3>
              <button
                type="button"
                onClick={() => setShowCreateSession(false)}
                className="text-zh-muted hover:text-zh-obsidian text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {createdCheckoutUrl ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-3.5 text-emerald-950">
                  Checkout Session ready! Share link or open Hosted Checkout directly:
                </div>
                <code className="block rounded-lg bg-zh-canvas border border-zh-border p-3 font-mono break-all">
                  {createdCheckoutUrl}
                </code>
                <div className="flex gap-2">
                  <a
                    href={createdCheckoutUrl}
                    className="flex-1 text-center rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
                  >
                    Open Hosted Checkout →
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowCreateSession(false)}
                    className="rounded-xl border border-zh-border px-4 py-2.5 font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleQuickCreateSession} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Amount (USD)</label>
                  <input
                    required
                    value={csAmount}
                    onChange={(e) => setCsAmount(e.target.value)}
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Description</label>
                  <input
                    required
                    value={csDesc}
                    onChange={(e) => setCsDesc(e.target.value)}
                    className="w-full rounded-lg border border-zh-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Client Reference ID</label>
                  <input
                    value={csRef}
                    onChange={(e) => setCsRef(e.target.value)}
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition"
                >
                  Generate zh_cs_ Checkout URL →
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
