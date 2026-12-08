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
  { href: "/dashboard/credits", index: "04", label: "Credit Tank", badge: "$5" },
  { href: "/dashboard/developers", index: "05", label: "Developers", badge: null },
  { href: "/dashboard/x402", index: "06", label: "Mandates & x402", badge: "402" },
];

interface MerchantSummary {
  id: string;
  name: string;
  email: string;
  credit_balance_usd: string;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [merchants, setMerchants] = useState<MerchantSummary[]>([]);
  const [activeMerchantId, setActiveMerchantId] = useState<string>("merch_sandbox_01");

  // 60-Second Zero-KYB Onboarding Modal
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regWallet, setRegWallet] = useState("0x90F79bf6EB2c4f870365E785982E1f101E93b906");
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
      const res = await fetch(`${API_URL}/v1/merchants/list`);
      if (res.ok) {
        const data = await res.json();
        setMerchants(data.merchants ?? []);
      }
    } catch {
      // ignore offline
    }
  }

  useEffect(() => {
    const savedId = window.localStorage.getItem("zerohold_merchant_id");
    if (savedId) setActiveMerchantId(savedId);
    loadMerchants();
  }, []);

  function switchMerchant(id: string) {
    setActiveMerchantId(id);
    window.localStorage.setItem("zerohold_merchant_id", id);
    window.localStorage.removeItem("zerohold_secret_key");
    window.location.reload();
  }

  async function handleZeroKybRegister(e: React.FormEvent) {
    e.preventDefault();
    setRegSubmitting(true);
    setRegError(null);
    try {
      const res = await fetch(`${API_URL}/v1/merchants/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          evmWalletAddress: regWallet,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Registration failed");
      setNewCredentials({
        merchantId: data.merchant.id,
        name: data.merchant.name,
        ...data.credentials,
      });
      window.localStorage.setItem("zerohold_merchant_id", data.merchant.id);
      window.localStorage.setItem("zerohold_secret_key", data.credentials.secret_key);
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
    const res = await apiFetch<{ url: string }>("/v1/checkout/sessions", {
      method: "POST",
      body: JSON.stringify({
        amount_usd: csAmount,
        description: csDesc,
        client_reference_id: csRef,
        success_url: "http://localhost:3000/dashboard/payments",
        cancel_url: "http://localhost:3000/dashboard",
      }),
    });
    setCreatedCheckoutUrl(res.url);
  }

  return (
    <div className="min-h-screen lead-atmosphere-bg flex flex-col md:flex-row">
      <meta name="robots" content="noindex, nofollow" />
      {/* LEAD BANK FROSTED GLASS WORKBENCH SIDEBAR */}
      <aside className="w-full md:w-64 shrink-0 bg-white/72 backdrop-blur-2xl border-b md:border-b-0 md:border-r border-white/80 flex flex-col justify-between">
        <div className="p-5">
          <div className="flex items-center justify-between mb-6">
            <Link href="/" className="flex items-center gap-2.5">
              <ZeroholdRibbonLogo size={26} />
              <span className="font-medium tracking-[-0.03em] text-[#0A2540] text-[19px]">
                Zerohold
              </span>
            </Link>
            <span className="rounded-full bg-white/80 border border-white text-[#635BFF] px-2.5 py-0.5 text-[10px] font-semibold">
              0% Custody
            </span>
          </div>

          {/* Merchant Switcher + 60s Instant Onboarding */}
          <div className="mb-6 space-y-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-stripe-muted">
              Active Merchant Workspace
            </label>
            <select
              value={activeMerchantId}
              onChange={(e) => switchMerchant(e.target.value)}
              className="w-full rounded-lg border border-stripe-border bg-stripe-canvas px-2.5 py-2 text-xs font-semibold text-stripe-ink focus:outline-none focus:border-stripe-blurple"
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
            <button
              type="button"
              onClick={() => {
                setNewCredentials(null);
                setShowRegisterModal(true);
              }}
              className="w-full rounded-lg border border-dashed border-stripe-blurple/50 hover:border-stripe-blurple hover:bg-indigo-50/40 py-1.5 text-xs font-semibold text-stripe-blurple transition"
            >
              + New Merchant (60s Zero-KYB)
            </button>
          </div>

          <nav className="space-y-0.5 border-l border-[#E5E3F0] ml-1">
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
                      ? "border-[#635BFF] text-[#635BFF] font-semibold bg-[#F1EFFF]/50 rounded-r-lg"
                      : "border-transparent text-[#425466] hover:text-[#0A2540] hover:bg-[#F6F5FA] rounded-r-lg font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="lead-mono-tag text-[10px] opacity-70">{item.index}</span>
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 lead-mono-tag text-[9px] font-semibold ${
                        active
                          ? "bg-[#635BFF] text-white"
                          : "bg-[#F6F5FA] border border-[#E5E3F0] text-[#697386]"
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

        <div className="p-5 border-t border-stripe-border space-y-2 text-xs">
          <Link
            href="/demo/saas-billing"
            className="flex items-center justify-between rounded-full bg-[#F6F5FA] hover:bg-[#EFEDF7] border border-[#E5E3F0] px-3.5 py-2 font-medium text-[#0A2540] transition"
          >
            <span>SaaS Billing Sandbox</span>
            <span className="text-[#635BFF]">↗</span>
          </Link>
          <div className="pt-2 border-t border-[#E5E3F0]/80 flex items-center justify-between px-1">
            <MosikenBadge compact />
            <span className="lead-mono-tag text-[9.5px] text-stripe-muted">MAX 200 BPS</span>
          </div>
        </div>
      </aside>

      {/* MAIN WORKBENCH CONTENT */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/65 backdrop-blur-2xl border-b border-white/80 px-6 lg:px-10 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#425466]">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>Dual-RPC Reorg Scanner Active · Chainalysis OFAC Oracle Online</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCreatedCheckoutUrl(null);
                setShowCreateSession(true);
              }}
              className="lead-cta-pill rounded-full text-white font-medium text-xs px-5 py-2 transition"
            >
              + Create Checkout Session
            </button>
          </div>
        </header>

        <main className="flex-1 px-6 lg:px-10 py-8 max-w-6xl w-full">{children}</main>
      </div>

      {/* 60-SECOND ZERO-KYB ONBOARDING MODAL */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-stripe-ink/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-2xl bg-white border border-stripe-border shadow-stripe-elevated p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-stripe-ink">
                60-Second Zero-KYB Merchant Onboarding
              </h3>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="text-stripe-muted hover:text-stripe-ink text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {newCredentials ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900">
                  <strong>Workspace Live!</strong> Granted <strong>$5.00 Free Starter Credit</strong> ($1,250 zero-fee Rail B volume). Copy your secret key now—it is stored hashed (SHA-256) and shown only once.
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-stripe-muted mb-1">Publishable Key</div>
                    <code className="block rounded-lg bg-stripe-canvas border border-stripe-border p-2.5 font-mono break-all">
                      {newCredentials.publishable_key}
                    </code>
                  </div>
                  <div>
                    <div className="font-semibold text-stripe-muted mb-1">Secret API Key (Save Now)</div>
                    <code className="block rounded-lg bg-stripe-ink text-stripe-cyan p-2.5 font-mono break-all">
                      {newCredentials.secret_key}
                    </code>
                  </div>
                  <div>
                    <div className="font-semibold text-stripe-muted mb-1">HMAC Webhook Secret</div>
                    <code className="block rounded-lg bg-stripe-canvas border border-stripe-border p-2.5 font-mono break-all">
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
                  className="w-full rounded-xl bg-stripe-blurple text-white font-semibold text-xs py-3"
                >
                  Enter {newCredentials.name} Console →
                </button>
              </div>
            ) : (
              <form onSubmit={handleZeroKybRegister} className="space-y-4 text-xs">
                <p className="text-stripe-slate leading-relaxed">
                  No corporate formation docs, no KYB review queue, zero custody agreement. Bind your public cold wallet and get live API keys immediately.
                </p>
                {regError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-700">
                    {regError}
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">Product / SaaS Name</label>
                  <input
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Nexus MCP Server"
                    className="w-full rounded-lg border border-stripe-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">Developer Email</label>
                  <input
                    required
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="founder@nexus-mcp.dev"
                    className="w-full rounded-lg border border-stripe-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">
                    Public EVM Receiving Address (EOA / Safe Multisig — Never Private Key!)
                  </label>
                  <input
                    required
                    value={regWallet}
                    onChange={(e) => setRegWallet(e.target.value)}
                    className="w-full rounded-lg border border-stripe-border px-3 py-2 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={regSubmitting}
                  className="w-full rounded-xl bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-semibold py-3 transition"
                >
                  {regSubmitting ? "Provisioning Keys…" : "Instant Provision ($5 Free Credit) →"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* QUICK CREATE CHECKOUT SESSION MODAL */}
      {showCreateSession && (
        <div className="fixed inset-0 z-50 bg-stripe-ink/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white border border-stripe-border shadow-stripe-elevated p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-stripe-ink">Create Hosted Checkout Session</h3>
              <button
                type="button"
                onClick={() => setShowCreateSession(false)}
                className="text-stripe-muted hover:text-stripe-ink text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {createdCheckoutUrl ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-emerald-900">
                  Checkout Session ready! Share link or open Hosted Checkout directly:
                </div>
                <code className="block rounded-lg bg-stripe-canvas border border-stripe-border p-3 font-mono break-all">
                  {createdCheckoutUrl}
                </code>
                <div className="flex gap-2">
                  <a
                    href={createdCheckoutUrl}
                    className="flex-1 text-center rounded-xl bg-stripe-blurple text-white font-semibold py-2.5"
                  >
                    Open Hosted Checkout →
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowCreateSession(false)}
                    className="rounded-xl border border-stripe-border px-4 py-2.5 font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleQuickCreateSession} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">Amount (USD)</label>
                  <input
                    required
                    value={csAmount}
                    onChange={(e) => setCsAmount(e.target.value)}
                    className="w-full rounded-lg border border-stripe-border px-3 py-2 tabular-nums font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">Description</label>
                  <input
                    required
                    value={csDesc}
                    onChange={(e) => setCsDesc(e.target.value)}
                    className="w-full rounded-lg border border-stripe-border px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stripe-ink mb-1">Client Reference ID</label>
                  <input
                    value={csRef}
                    onChange={(e) => setCsRef(e.target.value)}
                    className="w-full rounded-lg border border-stripe-border px-3 py-2 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-semibold py-3 transition"
                >
                  Generate Checkout URL →
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
