"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export default function CheckoutIndexPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createDemoSession(amountUsd: string, plan: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/v1/checkout/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount_usd: amountUsd,
          client_reference_id: `demo_${Date.now()}`,
          customer_email: "builder@ai-saas.dev",
          description: `Acme Cloud ${plan.toUpperCase()} Plan`,
          metadata: { plan },
          success_url: "http://localhost:3000/demo/saas-billing?paid=1",
          cancel_url: "http://localhost:3000/demo/saas-billing",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Failed to create session");
      router.push(`/c/${data.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-4px)] bg-stripe-canvas flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-stripe-border shadow-stripe-checkout p-8">
        <div className="flex items-center gap-2.5 mb-5">
          <svg width="30" height="30" viewBox="0 0 48 48" fill="none" aria-hidden="true" className="shrink-0">
            <path
              fill="#0A2540"
              fillRule="evenodd"
              clipRule="evenodd"
              d="M10.81 25.52L21.72 5.52A1 1 0 0 1 22.59 5L34.32 5A1 1 0 0 1 35.19 6.48L24.28 26.48A1 1 0 0 1 23.41 27L11.68 27A1 1 0 0 1 10.81 25.52ZM12.81 41.52L23.72 21.52A1 1 0 0 1 24.59 21L36.32 21A1 1 0 0 1 37.19 22.48L26.28 42.48A1 1 0 0 1 25.41 43L13.68 43A1 1 0 0 1 12.81 41.52Z"
            />
          </svg>
          <span className="font-semibold tracking-tight text-stripe-ink text-lg">
            Zerohold Hosted Checkout
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-stripe-ink mb-2">
          Zero-Custody Stablecoin Checkout
        </h1>
        <p className="text-sm text-stripe-slate leading-relaxed mb-6">
          Launch an interactive Checkout Session supporting both <strong>EIP-2612 1-Click Wallet Permit</strong> and <strong>Binance / OKX 4-decimal micro-fingerprint direct transfer</strong>.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            onClick={() => createDemoSession("149.00", "pro")}
            disabled={loading}
            className="w-full rounded-full bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-medium text-sm py-3 px-5 transition flex items-center justify-between shadow-sm disabled:opacity-60"
          >
            <span>Launch Acme Cloud Pro Checkout</span>
            <span className="tabular-nums font-semibold">$149.00 USDC →</span>
          </button>
          <button
            onClick={() => createDemoSession("599.00", "scale")}
            disabled={loading}
            className="w-full rounded-full bg-stripe-ink hover:bg-slate-800 text-white font-medium text-sm py-3 px-5 transition flex items-center justify-between shadow-sm disabled:opacity-60"
          >
            <span>Launch Acme Cloud Scale Checkout</span>
            <span className="tabular-nums font-semibold">$599.00 USDC →</span>
          </button>
        </div>

        <div className="mt-6 pt-5 border-t border-stripe-border flex items-center justify-between text-xs text-stripe-muted">
          <span>0% Funds Custody · 0.4% Tech Rail</span>
          <a href="http://localhost:3000" className="text-stripe-blurple hover:underline font-medium">
            Merchant Console →
          </a>
        </div>
      </div>
    </main>
  );
}
