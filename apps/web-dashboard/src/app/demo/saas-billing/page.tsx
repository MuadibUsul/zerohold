"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ActionArrow } from "@/components/ActionArrow";
import { API_URL } from "@/lib/api";

interface SaasBillingState {
  planId: "free" | "pro" | "scale";
  activatedAt: string | null;
  lastSessionId: string | null;
  lastTxHash: string | null;
  webhookVerified: boolean;
  eventsReceived: Array<{
    eventId: string;
    type: string;
    sessionId: string;
    amountUsd: string;
    chain: string;
    rail: string;
    verifiedAt: string;
  }>;
}

export default function SaasBillingSandboxPage() {
  const [state, setState] = useState<SaasBillingState | null>(null);
  const [creatingPlan, setCreatingPlan] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/v1/demo/saas-state`);
      if (res.ok) setState(await res.json());
    } catch {
      // ignore if api offline momentarily
    }
  }, []);

  useEffect(() => {
    loadState();
    const timer = setInterval(loadState, 2500);
    return () => clearInterval(timer);
  }, [loadState]);

  async function startStablecoinUpgrade(plan: "pro" | "scale", _amountUsd: string) {
    setCreatingPlan(plan);
    try {
      const res = await fetch(`${API_URL}/v1/demo/checkout-session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } finally {
      setCreatingPlan(null);
    }
  }

  return (
    <div className="min-h-screen bg-zh-canvas">
      <meta name="robots" content="noindex, nofollow" />
      <header className="bg-white border-b border-zh-border">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-zh-obsidian text-white font-bold flex items-center justify-center text-sm">
              A
            </div>
            <div>
              <div className="text-sm font-bold text-zh-obsidian">
                Acme Cloud SaaS · <code className="text-xs text-zh-emeraldDark">/app/billing</code>
              </div>
              <div className="text-[11px] text-zh-muted">
                SAAS_DIRECT Flat Billing Dogfood Integration — Live HMAC Webhook Plan Activation
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link href="/" className="text-zh-slate hover:text-zh-obsidian">
              ← Zerohold Home
            </Link>
            <Link
              href="/dashboard"
              className="rounded-full bg-zh-obsidian text-white px-4 py-2 hover:bg-zh-emeraldDark transition"
            >
              Merchant Console →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        {/* Current Active Workspace Entitlement Banner */}
        <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-zh-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zh-muted mb-1">
              Current Workspace Entitlement
            </div>
            <div className="flex items-center gap-3">
              <span className="text-2xl font-bold text-zh-obsidian uppercase">
                {state?.planId ?? "free"} Plan
              </span>
              {state?.webhookVerified ? (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold px-3 py-0.5">
                  ✓ Activated via Verified Zerohold HMAC Webhook
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 text-zh-muted text-xs font-medium px-3 py-0.5">
                  Awaiting On-Chain Upgrade
                </span>
              )}
            </div>
            {state?.lastSessionId && (
              <p className="mt-1.5 text-xs font-mono text-zh-muted">
                Session: {state.lastSessionId} · Tx: {state.lastTxHash?.slice(0, 24)}…
              </p>
            )}
          </div>

          <div className="text-xs text-zh-slate bg-zh-canvas rounded-xl border border-zh-border px-4 py-3">
            <div>Fee Routing Mode: <strong className="font-mono text-zh-emeraldDark">SAAS_DIRECT (0.00% On-Chain Fee)</strong></div>
            <div>Settlement Custody: <strong>100% Direct to Acme Cloud Cold Wallet</strong></div>
          </div>
        </div>

        {/* Pro ($149) & Scale ($599) Flat SaaS Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              code: "pro" as const,
              name: "Pro",
              price: "149.00",
              subtitle: "Flat monthly SaaS subscription — 100% direct on-chain settlement (0 bps protocol cut)",
              features: [
                "250,000 monthly cited reasoning queries & webhook metering",
                "Base / Arbitrum / Solana 1-leg direct USDC activation",
                "Zero card FX markup, zero rolling reserve, zero protocol custody",
              ],
            },
            {
              code: "scale" as const,
              name: "Scale",
              price: "599.00",
              subtitle: "For high-throughput autonomous agent clusters & global Web3 SaaS teams",
              features: [
                "1,500,000 monthly queries + dedicated webhook throughput",
                "Eliminates 2.9% + $0.30 legacy card fees on every invoice",
                "Supports EIP-2612 1-click Permit & Binance .0001 QR withdrawal",
              ],
            },
          ].map((plan) => {
            const isActive = state?.planId === plan.code;
            return (
              <div
                key={plan.code}
                className={`rounded-2xl bg-white border p-7 shadow-zh-card flex flex-col justify-between ${
                  plan.code === "scale" ? "border-zh-emerald ring-1 ring-zh-emerald/20" : "border-zh-border"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="text-xl font-bold text-zh-obsidian">Acme Cloud {plan.name}</h2>
                    {isActive && (
                      <span className="rounded-full bg-zh-emeraldDark text-white text-xs font-bold px-3 py-0.5">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zh-slate mb-5">{plan.subtitle}</p>
                  <div className="flex items-baseline gap-1.5 mb-6">
                    <span className="font-mono text-4xl font-bold tabular-nums tracking-tight text-zh-obsidian">
                      ${plan.price}
                    </span>
                    <span className="text-xs text-zh-muted">/ month</span>
                  </div>

                  <ul className="space-y-2.5 text-xs text-zh-slate mb-7">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="text-zh-emeraldDark font-bold">✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={creatingPlan !== null}
                    onClick={() => startStablecoinUpgrade(plan.code, plan.price)}
                    className="group w-full rounded-xl bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-semibold text-xs sm:text-sm py-3.5 px-5 transition shadow-sm"
                  >
                    {creatingPlan === plan.code
                      ? "Redirecting to Zerohold Checkout…"
                      : `Pay with USDC / USDT ($${plan.price})`}
                    <ActionArrow />
                  </button>
                  <div className="text-[11px] text-center text-zh-muted">
                    Zerohold Non-Custodial · Base, Arbitrum, Solana &amp; Binance Direct
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Webhook Verification Log */}
        <div className="rounded-2xl bg-white border border-zh-border p-6 shadow-zh-card">
          <h3 className="text-sm font-bold text-zh-obsidian mb-3">
            Live Verified <code className="text-zh-emeraldDark">Zerohold-Signature</code> Webhook Callbacks Received by Acme Cloud
          </h3>
          {state?.eventsReceived && state.eventsReceived.length > 0 ? (
            <div className="space-y-2">
              {state.eventsReceived.map((ev) => (
                <div
                  key={ev.eventId}
                  className="rounded-xl bg-zh-canvas border border-zh-border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded bg-emerald-100 text-emerald-800 font-mono font-bold px-2 py-0.5 text-[11px]">
                      HMAC 200 OK
                    </span>
                    <span className="font-mono font-semibold text-zh-obsidian">{ev.type}</span>
                    <span className="font-mono text-zh-muted">({ev.sessionId})</span>
                  </div>
                  <div className="font-mono tabular-nums text-zh-slate font-medium">
                    ${ev.amountUsd} · {ev.chain.toUpperCase()} · {ev.rail}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zh-muted">
              No webhook received in this process session yet. Click <strong>Pay with USDC / USDT</strong> above and complete a payment in Hosted Checkout to watch instant HMAC callback activation!
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
