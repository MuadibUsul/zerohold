"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.NEXT_PUBLIC_DASHBOARD_URL ??
  "https://zeroholdpay.com"
).replace(/\/$/, "");

export default function CheckoutIndexPage() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleOpenSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const raw = input.trim();
    const plMatch = raw.match(/(zh_pl_[a-zA-Z0-9_]+)/);
    if (plMatch?.[1]) {
      router.push(`/p/${plMatch[1]}`);
      return;
    }
    const csMatch = raw.match(/(zh_cs_[a-zA-Z0-9_]+)/);
    if (csMatch?.[1]) {
      router.push(`/c/${csMatch[1]}`);
      return;
    }
    setError(
      "Enter a valid Zerohold Checkout Session ID (zh_cs_...), Reusable Payment Link ID (zh_pl_...), or full checkout URL.",
    );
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
            Zerohold Clearing Portal
          </span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-zh-obsidian mb-2">
          Open Session or Payment Link
        </h1>
        <p className="text-sm text-zh-slate leading-relaxed mb-6">
          Paste a checkout session (<code className="font-mono text-xs">zh_cs_…</code>) or reusable multi-currency link (<code className="font-mono text-xs">zh_pl_…</code>) to complete direct-to-treasury USDC/USDT settlement.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleOpenSession} className="space-y-3">
          <input
            required
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="zh_cs_live_... or zh_pl_live_..."
            aria-label="Checkout Session or Payment Link ID"
            className="w-full rounded-xl border border-zh-border px-3.5 py-2.5 font-mono text-xs text-zh-obsidian focus:outline-none focus:border-zh-emerald"
          />
          <button
            type="submit"
            className="w-full rounded-full bg-zh-obsidian hover:bg-zh-emeraldDark text-white font-medium text-sm py-3 px-5 transition shadow-sm"
          >
            Continue to Non-Custodial Checkout →
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-zh-border flex items-center justify-between text-xs text-zh-muted">
          <a href={`${SITE_URL}/docs`} className="hover:text-zh-obsidian">
            v3 API Docs
          </a>
          <a href={`${SITE_URL}/dashboard?onboarding=1`} className="text-zh-emeraldDark hover:underline font-medium">
            Create Merchant Link →
          </a>
        </div>
      </div>
    </main>
  );
}
