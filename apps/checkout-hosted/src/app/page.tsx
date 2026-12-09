"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const DASHBOARD_URL = (
  process.env.NEXT_PUBLIC_DASHBOARD_URL ??
  process.env.NEXT_PUBLIC_SITE_URL ??
  "http://localhost:3000"
).replace(/\/$/, "");

export default function CheckoutIndexPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createDemoSession(plan: "pro" | "scale") {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/v1/demo/checkout-session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Failed to create demo session");
      router.push(`/c/${data.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-4px)] bg-zh-canvas flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-zh-border shadow-zh-checkout p-8">
        <div className="flex items-center gap-2.5 mb-5">
          <svg width="30" height="30" viewBox="0 0 48 48" fill="none" aria-hidden="true" className="shrink-0">
            <path
              fill="#0A0F1C"
              fillRule="evenodd"
              clipRule="evenodd"
              d="M10.81 25.52L21.72 5.52A1 1 0 0 1 22.59 5L34.32 5A1 1 0 0 1 35.19 6.48L24.28 26.48A1 1 0 0 1 23.41 27L11.68 27A1 1 0 0 1 10.81 25.52ZM12.81 41.52L23.72 21.52A1 1 0 0 1 24.59 21L36.32 21A1 1 0 0 1 37.19 22.48L26.28 42.48A1 1 0 0 1 25.41 43L13.68 43A1 1 0 0 1 12.81 41.52Z"
            />
          </svg>
          <span className="font-semibold tracking-tight text-zh-obsidian text-lg">
            Zerohold Hosted Checkout
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-zh-obsidian mb-2">
          Non-Custodial Dual-Rail Checkout
        </h1>
        <p className="text-sm text-zh-slate leading-relaxed mb-6">
          Launch an interactive <code>zh_cs_test_</code> session supporting <strong>EIP-2612 1-Click Wallet Permit</strong>, <strong>1-Leg Solana Direct SPL</strong>, and <strong>Binance / OKX 4-decimal micro-fingerprint transfers</strong>.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            onClick={() => createDemoSession("pro")}
            disabled={loading}
            className="w-full rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-medium text-sm py-3 px-5 transition flex items-center justify-between shadow-sm disabled:opacity-60"
          >
            <span>Launch Acme Cloud Pro Checkout</span>
            <span className="font-mono tabular-nums font-semibold">$149.00 USDC →</span>
          </button>
          <button
            onClick={() => createDemoSession("scale")}
            disabled={loading}
            className="w-full rounded-full bg-zh-emeraldDark hover:bg-emerald-700 text-white font-medium text-sm py-3 px-5 transition flex items-center justify-between shadow-sm disabled:opacity-60"
          >
            <span>Launch Acme Cloud Scale Checkout</span>
            <span className="font-mono tabular-nums font-semibold">$599.00 USDC →</span>
          </button>
        </div>

        <div className="mt-6 pt-5 border-t border-zh-border flex items-center justify-between text-xs text-zh-muted">
          <span>0% Funds Custody · SAAS_DIRECT 0 bps</span>
          <a href={`${DASHBOARD_URL}/dashboard`} className="text-zh-emeraldDark hover:underline font-medium">
            Merchant Console →
          </a>
        </div>
      </div>
    </main>
  );
}
