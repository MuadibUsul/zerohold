"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StripeArrow } from "@/components/StripeArrow";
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

  async function startStablecoinUpgrade(plan: "pro" | "scale", amountUsd: string) {
    setCreatingPlan(plan);
    try {
      const res = await fetch(`${API_URL}/v1/checkout/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount_usd: amountUsd,
          client_reference_id: `sandbox_${plan}_${Date.now()}`,
          customer_email: "team@acme.example",
          description: `Acme Cloud ${plan.toUpperCase()} Plan Subscription`,
          metadata: { plan },
          success_url: "http://localhost:3000/demo/saas-billing?paid=1",
          cancel_url: "http://localhost:3000/demo/saas-billing",
        }),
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
    <div className="min-h-screen bg-stripe-canvas">
      <meta name="robots" content="noindex, nofollow" />
      <header className="bg-white border-b border-stripe-border">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-stripe-ink text-white font-bold flex items-center justify-center text-sm">
              A
            </div>
            <div>
              <div className="text-sm font-bold text-stripe-ink">
                Acme Cloud SaaS · <code className="text-xs text-stripe-blurple">/app/billing</code>
              </div>
              <div className="text-[11px] text-stripe-muted">
                Phase 1 Dogfood Integration — Live Webhook Plan Activation
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link href="/" className="text-stripe-slate hover:text-stripe-ink">
              ← Zerohold Home
            </Link>
            <Link
              href="/dashboard"
              className="rounded-full bg-stripe-blurple text-white px-4 py-2 hover:bg-stripe-blurpleDark transition"
            >
              Merchant Console →
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        {/* Current Active Workspace Entitlement Banner */}
        <div className="rounded-2xl bg-white border border-stripe-border p-6 shadow-stripe-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-stripe-muted mb-1">
              Current Workspace Entitlement
            </div>
            <div className="flex items-center gap-3">
              <span className="text-2xl font-bold text-stripe-ink uppercase">
                {state?.planId ?? "free"} Plan
              </span>
              {state?.webhookVerified ? (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold px-3 py-0.5">
                  ✓ Activated via Verified Zerohold HMAC Webhook
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 text-stripe-muted text-xs font-medium px-3 py-0.5">
                  Awaiting On-Chain Upgrade
                </span>
              )}
            </div>
            {state?.lastSessionId && (
              <p className="mt-1.5 text-xs font-mono text-stripe-muted">
                Session: {state.lastSessionId} · Tx: {state.lastTxHash?.slice(0, 24)}…
              </p>
            )}
          </div>

          <div className="text-xs text-stripe-slate bg-stripe-canvas rounded-xl border border-stripe-border px-4 py-3">
            <div>Merchant Fee Paid: <strong>0.40%</strong> (vs 2.9% + $0.30 card)</div>
            <div>Settlement Custody: <strong>100% Direct to Acme Cloud Cold Wallet</strong></div>
          </div>
        </div>

        {/* Pro ($149) & Scale ($599) Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              code: "pro" as const,
              name: "Pro",
              price: "149.00",
              subtitle: "For indie AI builders, API creators & production RAG teams",
              features: [
                "250,000 monthly cited reasoning queries",
                "Base / Arbitrum / Solana instant USDC activation",
                "Zero card FX markup or rolling reserve",
              ],
            },
            {
              code: "scale" as const,
              name: "Scale",
              price: "599.00",
              subtitle: "For high-throughput autonomous agent clusters & enterprise SaaS",
              features: [
                "1,500,000 monthly queries + dedicated throughput",
                "Saves $15.28 per invoice vs. traditional card gateway",
                "Supports EIP-2612 1-click Permit & Binance QR withdrawal",
              ],
            },
          ].map((plan) => {
            const isActive = state?.planId === plan.code;
            return (
              <div
                key={plan.code}
                className={`rounded-2xl bg-white border p-7 shadow-stripe-card flex flex-col justify-between ${
                  plan.code === "scale" ? "border-stripe-blurple ring-1 ring-stripe-blurple/20" : "border-stripe-border"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="text-xl font-bold text-stripe-ink">Acme Cloud {plan.name}</h2>
                    {isActive && (
                      <span className="rounded-full bg-emerald-600 text-white text-xs font-bold px-3 py-0.5">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-stripe-slate mb-5">{plan.subtitle}</p>
                  <div className="flex items-baseline gap-1.5 mb-6">
                    <span className="text-4xl font-bold tabular-nums tracking-tight text-stripe-ink">
                      ${plan.price}
                    </span>
                    <span className="text-xs text-stripe-muted">/ month</span>
                  </div>

                  <ul className="space-y-2.5 text-xs text-stripe-slate mb-7">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="text-stripe-blurple font-bold">✓</span>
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
                    className="group w-full rounded-xl bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-semibold text-xs sm:text-sm py-3.5 px-5 transition shadow-sm"
                  >
                    {creatingPlan === plan.code
                      ? "Redirecting to Zerohold Checkout…"
                      : `Pay with USDC / USDT ($${plan.price})`}
                    <StripeArrow />
                  </button>
                  <div className="text-[11px] text-center text-stripe-muted">
                    Rail 3: Zerohold Non-Custodial · Base, Arbitrum, Solana & Binance Direct
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Webhook Verification Log */}
        <div className="rounded-2xl bg-white border border-stripe-border p-6 shadow-stripe-card">
          <h3 className="text-sm font-bold text-stripe-ink mb-3">
            Live Verified <code className="text-stripe-blurple">Zerohold-Signature</code> Webhook Callbacks Received by Acme Cloud
          </h3>
          {state?.eventsReceived && state.eventsReceived.length > 0 ? (
            <div className="space-y-2">
              {state.eventsReceived.map((ev) => (
                <div
                  key={ev.eventId}
                  className="rounded-xl bg-stripe-canvas border border-stripe-border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded bg-emerald-100 text-emerald-800 font-mono font-bold px-2 py-0.5 text-[11px]">
                      HMAC 200 OK
                    </span>
                    <span className="font-mono font-semibold text-stripe-ink">{ev.type}</span>
                    <span className="font-mono text-stripe-muted">({ev.sessionId})</span>
                  </div>
                  <div className="tabular-nums text-stripe-slate font-medium">
                    ${ev.amountUsd} · {ev.chain.toUpperCase()} · {ev.rail}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-stripe-muted">
              No webhook received in this process session yet. Click <strong>Pay with USDC / USDT</strong> above and complete a payment in Hosted Checkout to watch instant HMAC callback activation!
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
