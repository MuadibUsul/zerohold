"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MosikenBadge } from "@/components/MosikenBadge";
import { ZeroholdRibbonLogo } from "@/components/ZeroholdRibbonLogo";
import { API_URL, apiFetch } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/dashboard", index: "01", label: "Overview & Quick Link", badge: null },
  { href: "/dashboard/payments", index: "02", label: "Payments & CSV", badge: null },
  { href: "/dashboard/wallets", index: "03", label: "Wallets & AML Radar", badge: "AML" },
  { href: "/dashboard/developers", index: "04", label: "API Keys & Webhooks", badge: null },
  { href: "/dashboard/credits", index: "05", label: "Plans & Fee Mode", badge: "PRO" },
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
  const [activeMerchantId, setActiveMerchantId] = useState<string>("");

  // Unified Welcome Auth Modal ("register" | "login" | "recover")
  const [authModalMode, setAuthModalMode] = useState<"register" | "login" | "recover" | null>(null);
  const [signInSecretKey, setSignInSecretKey] = useState("");
  const [signInSubmitting, setSignInSubmitting] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  // Self-Serve Email OTP + TOTP 2FA API Key Recovery
  const [recoverStep, setRecoverStep] = useState<"request" | "confirm">("request");
  const [recEmail, setRecEmail] = useState("");
  const [recEmailOtp, setRecEmailOtp] = useState("");
  const [recTotpCode, setRecTotpCode] = useState("");
  const [recTotpRequired, setRecTotpRequired] = useState(false);
  const [recDeliveryProvider, setRecDeliveryProvider] = useState<string | null>(null);
  const [recSubmitting, setRecSubmitting] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recoveredCredentials, setRecoveredCredentials] = useState<{
    merchantId: string;
    name: string;
    publishable_key: string;
    secret_key: string;
  } | null>(null);

  // Instant Cryptographic Self-Serve Onboarding (with Mandatory ToS & Prohibited Use Attestation)
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regWallet, setRegWallet] = useState("");
  const [regSolanaWallet, setRegSolanaWallet] = useState("");
  const [regTosAccepted, setRegTosAccepted] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [copiedKeyField, setCopiedKeyField] = useState<string | null>(null);
  const [newCredentials, setNewCredentials] = useState<{
    merchantId: string;
    name: string;
    publishable_key: string;
    secret_key: string;
    webhook_secret: string;
  } | null>(null);

  // Quick Create Payment Link / Session Modal
  const [showCreateSession, setShowCreateSession] = useState(false);
  const [csAmount, setCsAmount] = useState("49.00");
  const [csDesc, setCsDesc] = useState("Invoice #101");
  const [csRef, setCsRef] = useState(`inv_${Date.now().toString().slice(-5)}`);
  const [csSubmitting, setCsSubmitting] = useState(false);
  const [csError, setCsError] = useState<string | null>(null);
  const [createdCheckoutUrl, setCreatedCheckoutUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  async function loadMerchants(preferOnboarding: boolean) {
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
      if (preferOnboarding && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("onboarding");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      setAuthModalMode("register");
    }
  }

  useEffect(() => {
    window.localStorage.removeItem("zerohold_secret_key");
    const params = new URLSearchParams(window.location.search);
    const preferOnboarding = params.get("onboarding") === "1";
    loadMerchants(preferOnboarding);
  }, []);

  async function switchMerchant(id: string) {
    if (!id) return;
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
      setAuthModalMode("login");
    }
  }

  async function handleAutoFillEvmWallet() {
    setRegError(null);
    const eth = (window as unknown as { ethereum?: { request: (args: { method: string }) => Promise<string[]> } })
      .ethereum;
    if (!eth) {
      setRegError("No browser wallet detected. Paste any public 0x... EVM receiving address manually.");
      return;
    }
    try {
      const accounts = await eth.request({ method: "eth_requestAccounts" });
      if (accounts?.[0]) {
        setRegWallet(accounts[0]);
      }
    } catch (err: unknown) {
      setRegError(err instanceof Error ? err.message : "Wallet connection cancelled.");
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
      setAuthModalMode(null);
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
    setActiveMerchantId("");
    setMerchants([]);
    setAuthModalMode("login");
  }

  function openRecoverTab() {
    setRecError(null);
    setRecoverStep("request");
    setRecEmailOtp("");
    setRecTotpCode("");
    setRecTotpRequired(false);
    setRecDeliveryProvider(null);
    setRecoveredCredentials(null);
    setAuthModalMode("recover");
  }

  async function handleRecoveryRequest(e: React.FormEvent) {
    e.preventDefault();
    setRecSubmitting(true);
    setRecError(null);
    try {
      const res = await fetch(`${API_URL}/v1/merchants/recovery/request`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: recEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error?.message ?? "Unable to request recovery code");
      }
      setRecTotpRequired(Boolean(data.totp_required));
      setRecDeliveryProvider(data.delivery_provider ?? null);
      setRecoverStep("confirm");
    } catch (err: unknown) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setRecSubmitting(false);
    }
  }

  async function handleRecoveryConfirm(e: React.FormEvent) {
    e.preventDefault();
    setRecSubmitting(true);
    setRecError(null);
    try {
      const res = await fetch(`${API_URL}/v1/merchants/recovery/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: recEmail.trim(),
          email_otp: recEmailOtp.trim(),
          ...(recTotpCode.trim() ? { totp_code: recTotpCode.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error?.message ?? "Recovery verification failed");
      }
      const secretKey: string = data.credentials?.secret_key ?? data.secret_key ?? "";
      const publishableKey: string = data.credentials?.publishable_key ?? data.publishable_key ?? "";
      setRecoveredCredentials({
        merchantId: data.merchant?.id ?? "",
        name: data.merchant?.name ?? "Workspace",
        publishable_key: publishableKey,
        secret_key: secretKey,
      });
      if (data.merchant?.id) {
        setActiveMerchantId(data.merchant.id);
        await loadMerchants(false);
      }
    } catch (err: unknown) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      setRecSubmitting(false);
    }
  }

  async function handleSelfServeOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!regTosAccepted) {
      setRegError(
        "You must accept the Terms of Service and Prohibited Use Policy attestation to provision API credentials.",
      );
      return;
    }
    if (!regWallet.trim() && !regSolanaWallet.trim()) {
      setRegError("Please provide at least one public EVM (0x...) or Solana receiving address.");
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
          name: regName.trim(),
          email: regEmail.trim(),
          evmWalletAddress: regWallet.trim() || undefined,
          solanaWalletAddress: regSolanaWallet.trim() || undefined,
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
      await loadMerchants(true);
    } catch (err: unknown) {
      setRegError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegSubmitting(false);
    }
  }

  async function copyCredential(field: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKeyField(field);
    setTimeout(() => setCopiedKeyField(null), 1800);
  }

  async function handleQuickCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setCsSubmitting(true);
    setCsError(null);
    try {
      const dashboardOrigin =
        typeof window !== "undefined"
          ? window.location.origin
          : (
              process.env.NEXT_PUBLIC_DASHBOARD_URL ??
              process.env.NEXT_PUBLIC_SITE_URL ??
              "https://zeroholdpay.com"
            ).replace(/\/$/, "");
      const res = await apiFetch<{ url: string }>("/v1/checkout/sessions", {
        method: "POST",
        body: JSON.stringify({
          amount_usd: csAmount.trim(),
          description: csDesc.trim(),
          client_reference_id: csRef.trim() || undefined,
          success_url: `${dashboardOrigin}/dashboard/payments`,
          cancel_url: `${dashboardOrigin}/dashboard`,
        }),
      });
      setCreatedCheckoutUrl(res.url);
    } catch (err: unknown) {
      setCsError(err instanceof Error ? err.message : String(err));
    } finally {
      setCsSubmitting(false);
    }
  }

  async function handleCopyPaymentLink() {
    if (!createdCheckoutUrl) return;
    await navigator.clipboard.writeText(createdCheckoutUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  return (
    <div className="min-h-screen zh-atmosphere-bg flex flex-col md:flex-row">
      <meta name="robots" content="noindex, nofollow" />
      {/* PRECISION MINIMALIST WORKBENCH SIDEBAR */}
      <aside className="w-full md:w-64 shrink-0 bg-white/85 backdrop-blur-2xl border-b md:border-b-0 md:border-r border-zh-border flex flex-col justify-between">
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

          {/* Merchant Switcher + Self-Serve Onboarding */}
          <div className="mb-6 space-y-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zh-muted">
              Active Workspace
            </label>
            <select
              value={activeMerchantId}
              onChange={(e) => switchMerchant(e.target.value)}
              className="w-full rounded-lg border border-zh-border bg-zh-canvas px-2.5 py-2 text-xs font-semibold text-zh-obsidian focus:outline-none focus:border-zh-emerald"
            >
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
              {merchants.length === 0 && (
                <option value="">Not signed in</option>
              )}
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewCredentials(null);
                  setRegError(null);
                  setRegTosAccepted(false);
                  setAuthModalMode("register");
                }}
                className="rounded-lg border border-dashed border-zh-emerald/60 hover:border-zh-emeraldDark hover:bg-zh-emeraldSoft py-1.5 px-2 text-[11px] font-semibold text-zh-emeraldDark transition"
              >
                + New Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setSignInError(null);
                  setAuthModalMode("login");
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
            href="/docs"
            className="flex items-center justify-between rounded-full bg-zh-canvas hover:bg-slate-100 border border-zh-border px-3.5 py-2 font-medium text-zh-obsidian transition"
          >
            <span>Quickstart &amp; API Docs</span>
            <span className="text-zh-emeraldDark">↗</span>
          </Link>
          <div className="pt-2 border-t border-zh-border/80 flex items-center justify-between px-1">
            <MosikenBadge compact />
            <span className="zh-mono-tag text-[9.5px] text-zh-muted">SAAS_DIRECT</span>
          </div>
        </div>
      </aside>

      {/* MAIN WORKBENCH CONTENT */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/80 backdrop-blur-2xl border-b border-zh-border px-6 lg:px-10 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-zh-slate">
            <span className="h-2 w-2 rounded-full bg-zh-emerald" />
            <span>Direct-to-Wallet Routing Online · 0 bps Default Fee · OFAC/KYT &amp; AML Radar Active</span>
          </div>

          <div className="flex items-center gap-2.5">
            {activeMerchantId ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-full border border-zh-border bg-white/90 hover:bg-white text-zh-slate hover:text-zh-obsidian font-medium text-xs px-3.5 py-1.5 transition"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalMode("login")}
                className="rounded-full border border-zh-border bg-white/90 hover:bg-white text-zh-obsidian font-medium text-xs px-3.5 py-1.5 transition"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!activeMerchantId) {
                  setAuthModalMode("register");
                  return;
                }
                setCreatedCheckoutUrl(null);
                setCsError(null);
                setShowCreateSession(true);
              }}
              className="zh-cta-pill rounded-full text-white font-medium text-xs px-5 py-2 transition"
            >
              + Create Payment Link
            </button>
          </div>
        </header>

        <main className="flex-1 px-6 lg:px-10 py-8 max-w-6xl w-full">{children}</main>
      </div>

      {/* UNIFIED 3-TAB ONBOARDING, API KEY LOGIN & EMAIL+2FA RECOVERY MODAL */}
      {authModalMode !== null && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-lg w-full rounded-2xl bg-white border border-zh-border shadow-zh-elevated p-6 my-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="inline-flex flex-wrap rounded-2xl sm:rounded-full bg-zh-canvas border border-zh-border p-1 text-xs gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setNewCredentials(null);
                    setRegError(null);
                    setAuthModalMode("register");
                  }}
                  className={`rounded-full px-3 py-1.5 font-semibold transition ${
                    authModalMode === "register"
                      ? "bg-zh-obsidian text-white"
                      : "text-zh-slate hover:text-zh-obsidian"
                  }`}
                >
                  Create Workspace (30s)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSignInError(null);
                    setAuthModalMode("login");
                  }}
                  className={`rounded-full px-3 py-1.5 font-semibold transition ${
                    authModalMode === "login"
                      ? "bg-zh-obsidian text-white"
                      : "text-zh-slate hover:text-zh-obsidian"
                  }`}
                >
                  Sign In with API Key
                </button>
                <button
                  type="button"
                  onClick={openRecoverTab}
                  className={`rounded-full px-3 py-1.5 font-semibold transition ${
                    authModalMode === "recover"
                      ? "bg-zh-obsidian text-white"
                      : "text-zh-slate hover:text-zh-obsidian"
                  }`}
                >
                  Recover Key
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalMode(null)}
                aria-label="Close modal"
                className="text-zh-muted hover:text-zh-obsidian text-sm font-bold px-1.5 shrink-0"
              >
                ✕
              </button>
            </div>

            {authModalMode === "login" ? (
              <form onSubmit={handleApiKeySignIn} className="space-y-4 text-xs">
                <p className="text-zh-slate leading-relaxed">
                  Paste your <code className="text-zh-emeraldDark font-mono">zh_mk_live_...</code> key. It is exchanged over TLS for an{" "}
                  <code className="font-mono">HttpOnly</code> server session cookie and is never saved in browser{" "}
                  <code className="font-mono">localStorage</code>.
                </p>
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
                    className="w-full rounded-lg border border-zh-border px-3 py-2.5 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={signInSubmitting}
                  className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition"
                >
                  {signInSubmitting ? "Verifying SHA-256 Key…" : "Sign In to Workspace →"}
                </button>
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={openRecoverTab}
                    className="text-xs font-semibold text-zh-emeraldDark hover:underline"
                  >
                    Lost your API key? Recover via Email + 2FA →
                  </button>
                </div>
              </form>
            ) : authModalMode === "recover" ? (
              recoveredCredentials ? (
                <div className="space-y-4 text-xs">
                  <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-4 text-emerald-950">
                    <strong>API Key Rolled &amp; Session Restored!</strong> Your previous secret key has been invalidated. Copy your newly rolled one-time{" "}
                    <code className="font-mono">zh_mk_live_...</code> Secret Key now.
                  </div>
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-semibold text-zh-obsidian">
                          New Merchant Secret Key (Shown Once — Save Now)
                        </span>
                        <button
                          type="button"
                          onClick={() => copyCredential("rec_sk", recoveredCredentials.secret_key)}
                          className="text-zh-emeraldDark font-semibold hover:underline"
                        >
                          {copiedKeyField === "rec_sk" ? "✓ Copied" : "Copy"}
                        </button>
                      </div>
                      <code className="block rounded-lg bg-zh-obsidian text-emerald-300 p-2.5 font-mono break-all">
                        {recoveredCredentials.secret_key}
                      </code>
                    </div>
                    {recoveredCredentials.publishable_key && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-semibold text-zh-muted">Publishable Key</span>
                          <button
                            type="button"
                            onClick={() => copyCredential("rec_pk", recoveredCredentials.publishable_key)}
                            className="text-zh-emeraldDark font-semibold hover:underline"
                          >
                            {copiedKeyField === "rec_pk" ? "✓ Copied" : "Copy"}
                          </button>
                        </div>
                        <code className="block rounded-lg bg-zh-canvas border border-zh-border p-2.5 font-mono break-all">
                          {recoveredCredentials.publishable_key}
                        </code>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthModalMode(null);
                      window.location.reload();
                    }}
                    className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition"
                  >
                    Enter {recoveredCredentials.name} Console →
                  </button>
                </div>
              ) : recoverStep === "request" ? (
                <form onSubmit={handleRecoveryRequest} className="space-y-4 text-xs">
                  <p className="text-zh-slate leading-relaxed">
                    Enter your workspace contact email to receive a 6-digit verification code. If Authenticator 2FA (TOTP) is enabled on your workspace, both codes are required to roll a replacement{" "}
                    <code className="text-zh-emeraldDark font-mono">zh_mk_live_...</code> key.
                  </p>
                  {recError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                      {recError}
                    </div>
                  )}
                  <div>
                    <label className="block font-semibold text-zh-obsidian mb-1">
                      Workspace Contact Email
                    </label>
                    <input
                      required
                      type="email"
                      value={recEmail}
                      onChange={(e) => setRecEmail(e.target.value)}
                      placeholder="billing@yourdomain.com"
                      className="w-full rounded-lg border border-zh-border px-3 py-2.5"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={recSubmitting}
                    className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition disabled:opacity-60"
                  >
                    {recSubmitting ? "Sending 6-Digit Email Code…" : "Send 6-Digit Verification Code →"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRecoveryConfirm} className="space-y-4 text-xs">
                  <div className="rounded-xl bg-zh-canvas border border-zh-border p-3 flex items-center justify-between gap-2">
                    <div className="text-zh-slate">
                      Verification code sent to <strong className="text-zh-obsidian">{recEmail}</strong>
                      {recDeliveryProvider ? (
                        <span className="ml-1.5 font-mono text-[10px] text-zh-muted">
                          ({recDeliveryProvider})
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRecError(null);
                        setRecoverStep("request");
                      }}
                      className="text-[11px] font-semibold text-zh-emeraldDark hover:underline shrink-0"
                    >
                      Change email
                    </button>
                  </div>

                  {recError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                      {recError}
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-zh-obsidian mb-1">
                      6-Digit Email Verification Code
                    </label>
                    <input
                      required
                      inputMode="numeric"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      autoComplete="one-time-code"
                      value={recEmailOtp}
                      onChange={(e) => setRecEmailOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="123456"
                      className="w-full rounded-lg border border-zh-border px-3 py-2.5 font-mono tracking-widest text-sm"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-zh-obsidian">
                        6-Digit Authenticator TOTP Code
                      </label>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          recTotpRequired
                            ? "bg-amber-100 text-amber-900 border border-amber-200"
                            : "bg-zh-canvas text-zh-muted border border-zh-border"
                        }`}
                      >
                        {recTotpRequired ? "2FA Required" : "Required if 2FA Active"}
                      </span>
                    </div>
                    <input
                      required={recTotpRequired}
                      inputMode="numeric"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      autoComplete="off"
                      value={recTotpCode}
                      onChange={(e) => setRecTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder={
                        recTotpRequired
                          ? "6-digit Authenticator code (Required)"
                          : "6-digit Authenticator code (if 2FA enabled)"
                      }
                      className="w-full rounded-lg border border-zh-border px-3 py-2.5 font-mono tracking-widest text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={recSubmitting || recEmailOtp.length < 6 || (recTotpRequired && recTotpCode.length < 6)}
                    className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition disabled:opacity-60"
                  >
                    {recSubmitting ? "Verifying & Rolling Secret Key…" : "Verify & Roll New API Key →"}
                  </button>
                </form>
              )
            ) : newCredentials ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-zh-emeraldSoft border border-emerald-200 p-4 text-xs text-emerald-950">
                  <strong>Workspace Active (SAAS_DIRECT · 0 bps fee)!</strong> Save your Secret Key now — it is hashed with SHA-256 on the server and shown only once.
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-zh-obsidian">Merchant Secret Key (Save Now — Used to Sign In)</span>
                      <button
                        type="button"
                        onClick={() => copyCredential("sk", newCredentials.secret_key)}
                        className="text-zh-emeraldDark font-semibold hover:underline"
                      >
                        {copiedKeyField === "sk" ? "✓ Copied" : "Copy"}
                      </button>
                    </div>
                    <code className="block rounded-lg bg-zh-obsidian text-emerald-300 p-2.5 font-mono break-all">
                      {newCredentials.secret_key}
                    </code>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-zh-muted">Publishable Key</span>
                      <button
                        type="button"
                        onClick={() => copyCredential("pk", newCredentials.publishable_key)}
                        className="text-zh-emeraldDark font-semibold hover:underline"
                      >
                        {copiedKeyField === "pk" ? "✓ Copied" : "Copy"}
                      </button>
                    </div>
                    <code className="block rounded-lg bg-zh-canvas border border-zh-border p-2.5 font-mono break-all">
                      {newCredentials.publishable_key}
                    </code>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-zh-muted">HMAC Webhook Secret</span>
                      <button
                        type="button"
                        onClick={() => copyCredential("wh", newCredentials.webhook_secret)}
                        className="text-zh-emeraldDark font-semibold hover:underline"
                      >
                        {copiedKeyField === "wh" ? "✓ Copied" : "Copy"}
                      </button>
                    </div>
                    <code className="block rounded-lg bg-zh-canvas border border-zh-border p-2.5 font-mono break-all">
                      {newCredentials.webhook_secret}
                    </code>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      copyCredential(
                        "env",
                        `ZEROHOLD_API_KEY=${newCredentials.secret_key}\nZEROHOLD_PUBLISHABLE_KEY=${newCredentials.publishable_key}\nZEROHOLD_WEBHOOK_SECRET=${newCredentials.webhook_secret}`,
                      )
                    }
                    className="rounded-xl border border-zh-border bg-zh-canvas hover:bg-slate-100 text-zh-obsidian font-semibold text-xs px-4 py-3 transition"
                  >
                    {copiedKeyField === "env" ? "✓ .env Copied!" : "Copy as .env Block"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthModalMode(null);
                      window.location.reload();
                    }}
                    className="flex-1 rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs py-3 transition"
                  >
                    Enter {newCredentials.name} Console →
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSelfServeOnboarding} className="space-y-3.5 text-xs">
                <p className="text-zh-slate leading-relaxed">
                  Bind your public receiving address to create Payment Links or call the REST API. Customer payments settle 100% directly into your wallet.
                </p>
                {regError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                    {regError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-zh-obsidian mb-1">Workspace / Business Name</label>
                    <input
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Acme Studio"
                      className="w-full rounded-lg border border-zh-border px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zh-obsidian mb-1">Contact Email</label>
                    <input
                      required
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="billing@yourdomain.com"
                      className="w-full rounded-lg border border-zh-border px-3 py-2"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="font-semibold text-zh-obsidian">
                      Public EVM Receiving Address (Base / Arbitrum / Polygon / BNB)
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoFillEvmWallet}
                      className="text-[11px] font-semibold text-zh-emeraldDark hover:underline"
                    >
                      Auto-fill from wallet
                    </button>
                  </div>
                  <input
                    value={regWallet}
                    onChange={(e) => setRegWallet(e.target.value)}
                    placeholder="0x... (Public EOA, Ledger, or Safe Multisig — never private key)"
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">
                    Public Solana Receiving Address <span className="font-normal text-zh-muted">(Optional — add now or later)</span>
                  </label>
                  <input
                    value={regSolanaWallet}
                    onChange={(e) => setRegSolanaWallet(e.target.value)}
                    placeholder="Base58 Solana public key for direct SPL USDC/USDT"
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
                  {regSubmitting ? "Screening Wallet & Provisioning Keys…" : "Create Free Workspace & Get API Key →"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* NO-CODE PAYMENT LINK & CHECKOUT SESSION MODAL */}
      {showCreateSession && (
        <div className="fixed inset-0 z-50 bg-zh-obsidian/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-zh-border shadow-zh-elevated p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-zh-obsidian">Create Hosted Payment Link</h3>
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
                  <strong>Payment Link ready!</strong> Share this URL with your customer — funds settle 100% directly to your bound wallet:
                </div>
                <code className="block rounded-lg bg-zh-canvas border border-zh-border p-3 font-mono break-all">
                  {createdCheckoutUrl}
                </code>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPaymentLink}
                    className="flex-1 rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-2.5 transition"
                  >
                    {copiedLink ? "✓ Link Copied!" : "Copy Payment Link"}
                  </button>
                  <a
                    href={createdCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-zh-border hover:border-zh-obsidian px-4 py-2.5 font-semibold text-zh-obsidian transition"
                  >
                    Preview ↗
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleQuickCreateSession} className="space-y-3.5 text-xs">
                {csError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                    {csError}
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Amount (USD)</label>
                  <input
                    required
                    value={csAmount}
                    onChange={(e) => setCsAmount(e.target.value)}
                    placeholder="49.00"
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">Product or Invoice Description</label>
                  <input
                    required
                    value={csDesc}
                    onChange={(e) => setCsDesc(e.target.value)}
                    placeholder="Pro Plan / Invoice #101"
                    className="w-full rounded-lg border border-zh-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zh-obsidian mb-1">
                    Order / Invoice Reference ID <span className="font-normal text-zh-muted">(Optional)</span>
                  </label>
                  <input
                    value={csRef}
                    onChange={(e) => setCsRef(e.target.value)}
                    className="w-full rounded-lg border border-zh-border px-3 py-2 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={csSubmitting}
                  className="w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold py-3 transition disabled:opacity-60"
                >
                  {csSubmitting ? "Generating Link…" : "Generate Shareable Payment Link →"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
