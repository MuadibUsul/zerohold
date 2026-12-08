"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { renderSVG } from "uqr";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const MARKETING_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://zeroholdpay.com").replace(/\/$/, "");

interface TokenOption {
  chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  symbol: string;
  token_address: string;
  decimals: number;
  supports_eip2612: boolean;
  required_confirmations: number;
}

interface SessionDetail {
  id: string;
  session_bytes32: string;
  merchant: {
    id: string;
    name: string;
    fee_bps: number;
    rail_b_enabled: boolean;
  };
  status: "OPEN" | "DETECTED" | "CONFIRMING" | "PAID" | "UNDERPAID" | "EXPIRED" | "COMPLIANCE_HOLD";
  compliance_hold_reason?: string | null;
  amount_usd: string;
  fee_usd: string;
  merchant_net_usd: string;
  client_reference_id: string | null;
  customer_email: string | null;
  description: string | null;
  locked_chain: string | null;
  locked_token: string | null;
  merchant_recipient_address: string | null;
  rail: string | null;
  expected_display_amount: string;
  expected_raw_amount: string | null;
  solana_reference_pubkey: string | null;
  confirmations: number;
  required_confirmations: number;
  success_url: string;
  cancel_url: string;
  expires_at: string;
  paid_at: string | null;
  available_tokens: TokenOption[];
  payments: Array<{
    tx_hash: string;
    chain: string;
    payer_address: string;
    raw_amount: string;
    orphaned: boolean;
  }>;
}

interface RouterQuoteResponse {
  rail: "ROUTER_CONTRACT" | "SOLANA_ATOMIC";
  chain: string;
  chain_id?: number;
  router_address?: string;
  token_symbol: string;
  token_address?: string;
  token_mint?: string;
  supports_eip2612_permit?: boolean;
  quote_signer?: string;
  signature?: string;
  display_amount: string;
  solana_reference_pubkey?: string;
  serialized_transaction_base64?: string;
  quote?: {
    sessionId: string;
    merchant: string;
    token: string;
    totalAmount: string;
    merchantNetAmount: string;
    feeAmount: string;
    deadline: string;
  };
  cross_chain_relay?: {
    enabled: boolean;
    provider: string;
    origin_asset: string;
    estimated_fill_seconds: number;
    route_note: string;
  } | null;
}

interface DirectLockResponse {
  rail: "DIRECT_TRANSFER";
  chain: string;
  token_symbol: string;
  token_address: string;
  decimals: number;
  merchant_address: string;
  display_amount: string;
  expected_raw_amount: string;
  slot: number;
  required_confirmations: number;
  qr_payload: string;
}

const CHAIN_META: Record<
  string,
  { label: string; gas: string; speed: string; accent: string }
> = {
  base: { label: "Base", gas: "< $0.003 gas", speed: "~6s · 3 blocks", accent: "#0052FF" },
  arbitrum: { label: "Arbitrum One", gas: "< $0.005 gas", speed: "~2s · 5 blocks", accent: "#28A0F0" },
  solana: { label: "Solana", gas: "< $0.001 gas", speed: "~12s · Finalized", accent: "#14F195" },
  polygon: { label: "Polygon PoS", gas: "< $0.01 gas", speed: "32 blocks", accent: "#8247E5" },
  bsc: { label: "BNB Chain", gas: "~$0.03 gas", speed: "18-dec · 15 blocks", accent: "#F0B90B" },
};

export default function HostedCheckoutSessionPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const [session, setSession] = useState<SessionDetail | null>(null);
  const [selectedChain, setSelectedChain] = useState<"base" | "arbitrum" | "solana" | "polygon" | "bsc">("base");
  const [selectedToken, setSelectedToken] = useState<string>("USDC");
  const [activeTab, setActiveTab] = useState<"WALLET_A" | "EXCHANGE_B">("WALLET_A");
  const [payerAddress, setPayerAddress] = useState<string>("0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
  const [crossChainOrigin, setCrossChainOrigin] = useState<string>("");

  const [routerQuote, setRouterQuote] = useState<RouterQuoteResponse | null>(null);
  const [directLock, setDirectLock] = useState<DirectLockResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(1800);
  const [showProofDetails, setShowProofDetails] = useState(false);

  const fetchSession = useCallback(async () => {
    if (!sessionId) return;
    const res = await fetch(`${API_URL}/v1/checkout/sessions/${sessionId}`);
    if (!res.ok) return;
    const data = (await res.json()) as SessionDetail;
    setSession(data);
    const diff = Math.max(
      0,
      Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000),
    );
    setRemainingSeconds(diff);
  }, [sessionId]);

  useEffect(() => {
    fetchSession();
    const poll = setInterval(fetchSession, 2000);
    return () => clearInterval(poll);
  }, [fetchSession]);

  useEffect(() => {
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch quote or lock direct fingerprint when user changes tab / chain / token
  const refreshRailQuote = useCallback(async () => {
    if (!sessionId || !session || session.status === "PAID") return;
    setQuoteLoading(true);
    setActionError(null);
    try {
      if (activeTab === "WALLET_A") {
        const res = await fetch(`${API_URL}/v1/checkout/sessions/${sessionId}/quote-router`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: selectedChain,
            token_symbol: selectedToken,
            payer_address: selectedChain === "solana" ? undefined : payerAddress || undefined,
            source_chain: crossChainOrigin || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setRouterQuote(null);
          throw new Error(data.error?.message ?? "Quote rejected");
        }
        setRouterQuote(data as RouterQuoteResponse);
      } else {
        const res = await fetch(`${API_URL}/v1/checkout/sessions/${sessionId}/lock-direct`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chain: selectedChain,
            token_symbol: selectedToken,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setDirectLock(null);
          throw new Error(data.error?.message ?? "Failed to lock micro-fingerprint");
        }
        setDirectLock(data as DirectLockResponse);
      }
      await fetchSession();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuoteLoading(false);
    }
  }, [activeTab, crossChainOrigin, fetchSession, payerAddress, selectedChain, selectedToken, session?.status, sessionId]);

  useEffect(() => {
    if (session && session.status === "OPEN") {
      refreshRailQuote();
    }
  }, [selectedChain, selectedToken, activeTab, crossChainOrigin, session?.id]);

  const chainTokenMap = useMemo(() => {
    const map = new Map<string, TokenOption[]>();
    for (const t of session?.available_tokens ?? []) {
      const list = map.get(t.chain) ?? [];
      list.push(t);
      map.set(t.chain, list);
    }
    return map;
  }, [session?.available_tokens]);

  const qrSvg = useMemo(() => {
      if (!directLock?.qr_payload) return "";
    return renderSVG(directLock.qr_payload, {
      border: 1,
      pixelSize: 4,
      blackColor: "#0A2540",
      whiteColor: "#FFFFFF",
    });
  }, [directLock?.qr_payload]);

  async function copyText(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1600);
  }

  async function runChainSimulation(
    scenario: "INSTANT_FINALIZE" | "STEP_DETECT" | "STEP_FINALIZE" | "UNDERPAID" | "REORG_ROLLBACK",
  ) {
    if (!sessionId) return;
    setPaySubmitting(true);
    setActionError(null);
    try {
      // Ensure quote/lock is initialized first
      if (!session?.rail) {
        await refreshRailQuote();
      }
      const res = await fetch(`${API_URL}/v1/demo/simulate-onchain`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          scenario,
          payer_address:
            selectedChain === "solana"
              ? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
              : payerAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "Simulation failed");
      await fetchSession();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPaySubmitting(false);
    }
  }

  async function handleWalletOneClickPay() {
    setActionError(null);
    // First re-verify OFAC & quote with current payerAddress
    setPaySubmitting(true);
    try {
      const quoteRes = await fetch(`${API_URL}/v1/checkout/sessions/${sessionId}/quote-router`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain: selectedChain,
          token_symbol: selectedToken,
          payer_address: selectedChain === "solana" ? undefined : payerAddress,
          source_chain: crossChainOrigin || undefined,
        }),
      });
      const quoteData = await quoteRes.json();
      if (!quoteRes.ok) {
        throw new Error(quoteData.error?.message ?? "OFAC or quote verification failed");
      }
      setRouterQuote(quoteData);

      // Step 1: Detect transaction on block N (1 confirmation) -> Step 2: Finalize after 900ms for smooth visual feedback
      await fetch(`${API_URL}/v1/demo/simulate-onchain`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          scenario: "STEP_DETECT",
          payer_address:
            selectedChain === "solana"
              ? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
              : payerAddress,
        }),
      });
      await fetchSession();

      await new Promise((r) => setTimeout(r, 950));
      await fetch(`${API_URL}/v1/demo/simulate-onchain`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          scenario: "STEP_FINALIZE",
          payer_address:
            selectedChain === "solana"
              ? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
              : payerAddress,
        }),
      });
      await fetchSession();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPaySubmitting(false);
    }
  }

  if (!session) {
    return (
      <div className="min-h-[calc(100vh-4px)] flex items-center justify-center bg-stripe-canvas">
        <div className="flex items-center gap-3 text-sm text-stripe-slate">
          <div className="h-4 w-4 rounded-full border-2 border-stripe-blurple border-t-transparent animate-spin" />
          <span>Loading non-custodial checkout session…</span>
        </div>
      </div>
    );
  }

  const mm = String(Math.floor(remainingSeconds / 60)).padStart(2, "0");
  const ss = String(remainingSeconds % 60).padStart(2, "0");
  const activePayment = session.payments.find((p) => !p.orphaned);

  const fingerprintParts = directLock?.display_amount.split(".") ?? [];

  return (
    <div className="min-h-screen grid grid-cols-1 md:grid-cols-12">
      {/* LEFT COLUMN — Lead Bank Frosted Atmospheric Summary */}
      <aside className="md:col-span-5 bg-white/55 backdrop-blur-2xl border-b md:border-b-0 md:border-r border-white/80 px-6 py-8 md:px-10 lg:px-12 md:py-14 flex flex-col justify-between">
        <div className="max-w-md mx-auto md:mx-0 md:ml-auto w-full">
          {/* Merchant back & brand */}
          <div className="flex items-center justify-between mb-8">
            <a
              href={session.cancel_url}
              className="group inline-flex items-center gap-2.5 text-sm font-medium text-stripe-slate hover:text-stripe-ink transition"
            >
              <span className="text-stripe-muted group-hover:-translate-x-0.5 transition-transform">
                ←
              </span>
              <span className="h-7 w-7 rounded-full bg-stripe-ink text-white text-xs font-semibold flex items-center justify-center shadow-sm">
                {session.merchant.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="font-semibold text-stripe-ink">{session.merchant.name}</span>
              <span className="rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                Non-Custodial
              </span>
            </a>

            <span className="tabular-nums text-xs font-medium text-stripe-muted bg-white border border-stripe-border rounded-full px-2.5 py-1">
              Expires {mm}:{ss}
            </span>
          </div>

          {/* Big Tabular Price */}
          <div className="mb-8">
            <p className="text-sm font-medium text-stripe-muted mb-1">
              {session.description ?? "Direct Stablecoin Order"}
            </p>
            <div className="flex items-baseline gap-2">
              <span className="text-4xl lg:text-[42px] font-semibold tracking-tight text-stripe-ink tabular-nums">
                ${session.amount_usd}
              </span>
              <span className="text-sm font-medium text-stripe-muted">USD equiv.</span>
            </div>
            {session.client_reference_id && (
              <p className="mt-1.5 text-xs text-stripe-muted font-mono">
                Ref: {session.client_reference_id}
              </p>
            )}
          </div>

          {/* Order Breakdown + Zero-Balance Atomic Split Proof */}
          <div className="rounded-xl bg-white border border-stripe-border p-5 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-stripe-muted">
              <span>On-Chain Atomic Split</span>
              <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 text-[10px]">
                0 Contract Balance
              </span>
            </div>

            <div className="space-y-2.5 pt-1 text-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-stripe-ink">
                    Merchant Wallet ({((10000 - session.merchant.fee_bps) / 100).toFixed(2)}%)
                  </div>
                  <div className="text-[11px] font-mono text-stripe-muted truncate max-w-[210px]">
                    {session.merchant_recipient_address ?? "Direct 1-hop settlement"}
                  </div>
                </div>
                <span className="tabular-nums font-semibold text-stripe-ink">
                  ${session.merchant_net_usd}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs text-stripe-slate">
                <span>
                  Zerohold Tech Routing Fee ({(session.merchant.fee_bps / 100).toFixed(2)}%)
                </span>
                <span className="tabular-nums">${session.fee_usd}</span>
              </div>

              <div className="border-t border-stripe-border pt-2.5 flex items-center justify-between font-semibold text-stripe-ink">
                <span>Total due</span>
                <span className="tabular-nums">
                  {activeTab === "EXCHANGE_B" && directLock
                    ? `${directLock.display_amount} ${directLock.token_symbol}`
                    : `${session.amount_usd} ${selectedToken}`}
                </span>
              </div>
            </div>
          </div>

          {/* Security & Iron Laws Footer Badges */}
          <div className="mt-6 space-y-2.5 text-xs text-stripe-muted">
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✓</span>
              <span>
                <strong className="text-stripe-slate">Zero Custody Pool:</strong> Funds settle directly into {session.merchant.name}&apos;s hardware/multisig wallet in the same block.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-emerald-600 font-bold">✓</span>
              <span>
                <strong className="text-stripe-slate">Chainalysis OFAC Oracle:</strong> Read-only screening (<code className="text-[11px]">0x40C5…C8fb</code>) with zero KYC friction.
              </span>
            </div>
          </div>
        </div>

        <div className="max-w-md mx-auto md:mx-0 md:ml-auto w-full mt-10 pt-4 border-t border-stripe-border/70 flex items-center justify-between text-xs text-stripe-muted">
          <span className="inline-flex items-center gap-2">
            <span>
              Powered by <strong className="text-stripe-ink">Zerohold</strong>
            </span>
            <span className="text-slate-300">·</span>
            <a
              href="https://mosiken.org"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:opacity-80"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#0A0F14" strokeWidth={2.2} aria-hidden="true">
                <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5" />
                <path d="M12 7.5a4.5 4.5 0 1 1-4.5 4.5" />
                <circle cx="12" cy="12" r="1.7" fill="#C4117C" stroke="none" />
              </svg>
              <span className="font-extrabold uppercase tracking-[0.07em] text-[10.5px] text-[#0A0F14]">Mosiken LLC</span>
            </a>
          </span>
          <div className="flex items-center gap-3">
            <a href={`${MARKETING_URL}/legal/terms`} target="_blank" rel="noopener noreferrer" className="hover:text-stripe-ink">
              Terms
            </a>
            <a href={`${MARKETING_URL}/legal/privacy`} target="_blank" rel="noopener noreferrer" className="hover:text-stripe-ink">
              Privacy
            </a>
          </div>
        </div>
      </aside>

      {/* RIGHT COLUMN — Frosted Glass Conversion Studio */}
      <main className="md:col-span-7 bg-white/75 backdrop-blur-xl px-6 py-8 md:px-10 lg:px-14 md:py-14">
        <div className="max-w-lg mx-auto md:mx-0 w-full">
          {session.status === "COMPLIANCE_HOLD" ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-8 shadow-stripe-checkout">
              <div className="h-12 w-12 rounded-full bg-rose-600 text-white flex items-center justify-center text-xl font-bold mb-5 shadow-sm">
                !
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-stripe-ink mb-1.5">
                Held for compliance review
              </h1>
              <p className="text-sm text-stripe-slate mb-4">
                Automatic order fulfillment is paused while {session.merchant.name} reviews this transfer.
              </p>
              {session.compliance_hold_reason && (
                <div className="rounded-xl bg-white border border-rose-200 p-3.5 font-mono text-xs text-rose-800">
                  {session.compliance_hold_reason}
                </div>
              )}
            </div>
          ) : session.status === "PAID" ? (
            /* STRIPE CHECKOUT EMERALD FINALIZED SCREEN */
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-8 shadow-stripe-checkout">
              <div className="h-12 w-12 rounded-full bg-emerald-600 text-white flex items-center justify-center text-2xl font-bold mb-5 shadow-sm">
                ✓
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-stripe-ink mb-1.5">
                Payment finalized on-chain
              </h1>
              <p className="text-sm text-stripe-slate mb-6">
                Your non-custodial payment reached finality ({session.confirmations}/{session.required_confirmations} confirmations) and {session.merchant.name} has been notified via signed HMAC webhook.
              </p>

              <div className="rounded-xl bg-white border border-stripe-border p-4 space-y-2.5 text-xs mb-6">
                <div className="flex justify-between">
                  <span className="text-stripe-muted">Session ID</span>
                  <span className="font-mono text-stripe-ink">{session.id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stripe-muted">Network & Rail</span>
                  <span className="font-semibold text-stripe-ink uppercase">
                    {session.locked_chain} · {session.locked_token} ({session.rail})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stripe-muted">Settled Amount</span>
                  <span className="font-semibold tabular-nums text-emerald-700">
                    {session.expected_display_amount} {session.locked_token}
                  </span>
                </div>
                {activePayment && (
                  <div className="flex justify-between">
                    <span className="text-stripe-muted">Transaction Hash</span>
                    <span className="font-mono text-stripe-blurple truncate max-w-[240px]">
                      {activePayment.tx_hash}
                    </span>
                  </div>
                )}
              </div>

              <a
                href={session.success_url}
                className="w-full inline-flex items-center justify-center rounded-full bg-stripe-blurple hover:bg-stripe-blurpleDark text-white font-medium text-sm py-3.5 px-6 transition shadow-sm"
              >
                Continue to {session.merchant.name} →
              </a>
            </div>
          ) : (
            <>
              <h2 className="text-lg font-semibold tracking-tight text-stripe-ink mb-4">
                1. Select network & whitelisted stablecoin
              </h2>

              {/* Chain & Token Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-6">
                {(["base", "arbitrum", "solana", "polygon", "bsc"] as const).map((chainKey) => {
                  const tokens = chainTokenMap.get(chainKey) ?? [];
                  if (tokens.length === 0) return null;
                  const meta = CHAIN_META[chainKey]!;
                  const isSelected = selectedChain === chainKey;
                  return (
                    <button
                      key={chainKey}
                      type="button"
                      onClick={() => {
                        setSelectedChain(chainKey);
                        const hasCur = tokens.some((t) => t.symbol === selectedToken);
                        if (!hasCur && tokens[0]) setSelectedToken(tokens[0].symbol);
                      }}
                      className={`text-left rounded-xl border p-3 transition ${
                        isSelected
                          ? "border-stripe-blurple ring-2 ring-stripe-blurple/15 bg-indigo-50/30"
                          : "border-stripe-border hover:border-slate-300 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-semibold text-stripe-ink">{meta.label}</span>
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: meta.accent }}
                        />
                      </div>
                      <div className="text-[11px] text-stripe-muted">{meta.gas}</div>
                      <div className="text-[10px] text-stripe-slate mt-0.5 font-medium">
                        {meta.speed}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Token pills for selected chain */}
              <div className="flex items-center gap-2 mb-7">
                <span className="text-xs font-medium text-stripe-muted mr-1">Token:</span>
                {(chainTokenMap.get(selectedChain) ?? []).map((tok) => (
                  <button
                    key={tok.symbol}
                    type="button"
                    onClick={() => setSelectedToken(tok.symbol)}
                    className={`rounded-full px-3.5 py-1 text-xs font-semibold border transition flex items-center gap-1.5 ${
                      selectedToken === tok.symbol
                        ? "bg-stripe-ink text-white border-stripe-ink"
                        : "bg-white text-stripe-slate border-stripe-border hover:border-slate-300"
                    }`}
                  >
                    <span>{tok.symbol}</span>
                    {tok.supports_eip2612 && (
                      <span className="text-[10px] opacity-80 font-normal">Permit</span>
                    )}
                    {tok.decimals === 18 && (
                      <span className="text-[10px] text-amber-300 font-normal">18d</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Dual-Rail Segmented Switcher */}
              <h2 className="text-lg font-semibold tracking-tight text-stripe-ink mb-3">
                2. Choose payment method
              </h2>
              <div className="grid grid-cols-2 rounded-xl bg-stripe-canvas p-1 border border-stripe-border mb-6">
                <button
                  type="button"
                  onClick={() => setActiveTab("WALLET_A")}
                  className={`rounded-lg py-2.5 px-3 text-xs font-semibold transition ${
                    activeTab === "WALLET_A"
                      ? "bg-white text-stripe-ink shadow-sm"
                      : "text-stripe-muted hover:text-stripe-ink"
                  }`}
                >
                  ⚡ Web3 Wallet 1-Click
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("EXCHANGE_B")}
                  className={`rounded-lg py-2.5 px-3 text-xs font-semibold transition ${
                    activeTab === "EXCHANGE_B"
                      ? "bg-white text-stripe-ink shadow-sm"
                      : "text-stripe-muted hover:text-stripe-ink"
                  }`}
                >
                  🏦 Exchange QR / Binance
                </button>
              </div>

              {actionError && (
                <div className="mb-5 rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 leading-relaxed">
                  <strong>Security / Protocol Alert:</strong> {actionError}
                </div>
              )}

              {/* RAIL A: WEB3 WALLET 1-CLICK (EIP-2612 PERMIT / SOLANA ATOMIC) */}
              {activeTab === "WALLET_A" && (
                <div className="rounded-2xl border border-stripe-border p-5 shadow-stripe-checkout space-y-4">
                  {selectedChain !== "solana" && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-stripe-slate">
                          Connected Payer Wallet (OFAC Pre-Check)
                        </label>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setPayerAddress("0x8589427373D6D84E98730D7795D8f6f8731FDA16")
                            }
                            className="text-amber-700 hover:underline"
                          >
                            Test OFAC Blocked Wallet
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPayerAddress("0x70997970C51812dc3A010C7d01b50e0d17dc79C8")
                            }
                            className="text-stripe-blurple hover:underline"
                          >
                            Clean Wallet
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={payerAddress}
                        onChange={(e) => setPayerAddress(e.target.value)}
                        className="w-full rounded-lg border border-stripe-border px-3 py-2 text-xs font-mono text-stripe-ink focus:outline-none focus:ring-2 focus:ring-stripe-blurple/30 focus:border-stripe-blurple"
                      />
                    </div>
                  )}

                  {/* Phase 3 Cross-Chain Any-Asset Flash Relay Selector */}
                  {selectedChain !== "solana" && (
                    <div>
                      <label className="block text-xs font-medium text-stripe-slate mb-1.5">
                        Cross-Chain Flash Route (Phase 3 Any-Token to Merchant {selectedToken})
                      </label>
                      <select
                        value={crossChainOrigin}
                        onChange={(e) => setCrossChainOrigin(e.target.value)}
                        className="w-full rounded-lg border border-stripe-border px-3 py-2 text-xs text-stripe-ink bg-white focus:outline-none focus:ring-2 focus:ring-stripe-blurple/30"
                      >
                        <option value="">
                          Direct {CHAIN_META[selectedChain]?.label} {selectedToken} (0 slippage)
                        </option>
                        <option value="ethereum-eth">
                          Pay with Ethereum Mainnet ETH → Auto-settle {CHAIN_META[selectedChain]?.label} {selectedToken} (~9s)
                        </option>
                        <option value="solana-usdt">
                          Pay with Solana USDT → Auto-settle {CHAIN_META[selectedChain]?.label} {selectedToken} (~11s)
                        </option>
                        <option value="optimism-usdc">
                          Pay with Optimism USDC → Auto-settle {CHAIN_META[selectedChain]?.label} {selectedToken} (~7s)
                        </option>
                      </select>
                      {routerQuote?.cross_chain_relay && (
                        <div className="mt-2 rounded-lg bg-indigo-50/70 border border-indigo-200 px-3 py-2 text-[11px] text-indigo-900">
                          <strong>{routerQuote.cross_chain_relay.provider}:</strong>{" "}
                          {routerQuote.cross_chain_relay.route_note}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Primary Pay CTA */}
                  <button
                    type="button"
                    onClick={handleWalletOneClickPay}
                    disabled={paySubmitting || quoteLoading}
                    className="w-full rounded-xl bg-stripe-blurple hover:bg-stripe-blurpleDark active:scale-[0.995] text-white font-semibold text-sm py-3.5 px-5 transition shadow-sm disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {paySubmitting ? (
                      <>
                        <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        <span>Settling atomic split on {CHAIN_META[selectedChain]?.label}…</span>
                      </>
                    ) : selectedChain === "solana" ? (
                      <span>
                        Sign Solana 2-Leg Atomic Tx ({session.amount_usd} {selectedToken})
                      </span>
                    ) : routerQuote?.supports_eip2612_permit ? (
                      <span>
                        Sign EIP-2612 Permit & Pay {session.amount_usd} {selectedToken}
                      </span>
                    ) : (
                      <span>
                        Approve & Pay {session.amount_usd} {selectedToken}
                      </span>
                    )}
                  </button>

                  {/* Cryptographic Quote Proof Inspector */}
                  {routerQuote && (
                    <div className="pt-2 border-t border-stripe-border">
                      <button
                        type="button"
                        onClick={() => setShowProofDetails(!showProofDetails)}
                        className="text-[11px] font-medium text-stripe-muted hover:text-stripe-ink flex items-center justify-between w-full"
                      >
                        <span>
                          {routerQuote.rail === "SOLANA_ATOMIC"
                            ? `O(1) Ephemeral Reference Pubkey: ${routerQuote.solana_reference_pubkey?.slice(0, 16)}…`
                            : `Verified EIP-712 OrderQuote · MAX_FEE_BPS <= 200`}
                        </span>
                        <span>{showProofDetails ? "Hide ▲" : "Inspect Quote ▼"}</span>
                      </button>

                      {showProofDetails && (
                        <pre className="mt-2 rounded-lg bg-stripe-ink text-slate-200 p-3 text-[10px] overflow-x-auto leading-relaxed font-mono">
                          {JSON.stringify(
                            routerQuote.rail === "SOLANA_ATOMIC"
                              ? {
                                  rail: routerQuote.rail,
                                  referencePubkey: routerQuote.solana_reference_pubkey,
                                  merchantNetRaw: routerQuote.display_amount,
                                  txBase64Preview:
                                    routerQuote.serialized_transaction_base64?.slice(0, 44) + "...",
                                }
                              : {
                                  router: routerQuote.router_address,
                                  permitFrontrunGuard: "try IERC20Permit.permit(...) {} catch {}",
                                  quote: routerQuote.quote,
                                  signature: routerQuote.signature?.slice(0, 34) + "...",
                                },
                            null,
                            2,
                          )}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* RAIL B: EXCHANGE QR DIRECT TRANSFER (BINANCE / OKX MICRO-FINGERPRINT) */}
              {activeTab === "EXCHANGE_B" && (
                <div className="rounded-2xl border border-stripe-border p-5 shadow-stripe-checkout space-y-4">
                  {directLock ? (
                    <>
                      <div className="flex flex-col sm:flex-row items-center gap-5">
                        <div
                          className="shrink-0 rounded-xl border border-stripe-border p-2.5 bg-white shadow-sm"
                          style={{ width: 148, height: 148 }}
                          dangerouslySetInnerHTML={{ __html: qrSvg }}
                        />
                        <div className="space-y-2.5 w-full">
                          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-stripe-blurple">
                            <span>Concurrency Slot #{directLock.slot} Locked</span>
                          </div>
                          <div>
                            <div className="text-xs text-stripe-muted">
                              Withdraw exact 4-decimal amount (after CEX fee):
                            </div>
                            <div className="mt-1 flex items-center justify-between rounded-lg bg-stripe-canvas border border-stripe-border px-3 py-2">
                              <span className="text-xl font-bold tabular-nums tracking-tight text-stripe-ink">
                                {fingerprintParts[0]}.
                                <span className="text-stripe-blurple">{fingerprintParts[1]}</span>{" "}
                                <span className="text-sm font-semibold">{directLock.token_symbol}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText("amt", directLock.display_amount)}
                                className="text-xs font-semibold text-stripe-blurple hover:underline"
                              >
                                {copiedField === "amt" ? "Copied ✓" : "Copy"}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs text-stripe-muted mb-1">
                          <span>
                            Merchant Direct {CHAIN_META[selectedChain]?.label} Address (100% direct)
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText("addr", directLock.merchant_address)}
                            className="font-semibold text-stripe-blurple hover:underline"
                          >
                            {copiedField === "addr" ? "Copied ✓" : "Copy Address"}
                          </button>
                        </div>
                        <div className="rounded-lg bg-stripe-canvas border border-stripe-border px-3 py-2 font-mono text-xs text-stripe-ink break-all">
                          {directLock.merchant_address}
                        </div>
                      </div>

                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                        <strong>Why .{fingerprintParts[1]}?</strong> Zerohold allocates a unique 4-decimal micro-fingerprint via PostgreSQL partial unique index so 4,999 simultaneous Binance/OKX withdrawals to this single cold wallet never collide.
                      </div>
                    </>
                  ) : (
                    <div className="py-8 text-center text-xs text-stripe-muted">
                      {quoteLoading
                        ? "Allocating concurrency-safe 4-decimal fingerprint…"
                        : "Unable to lock direct transfer slot."}
                    </div>
                  )}
                </div>
              )}

              {/* LIVE BLOCK CONFIRMATION & REORG STATE TRACKER */}
              <div className="mt-6 rounded-xl border border-stripe-border bg-stripe-canvas/70 p-4">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-stripe-ink">
                    Chain Finality Status:{" "}
                    <span
                      className={
                        session.status === "UNDERPAID"
                          ? "text-amber-700"
                          : session.status === "DETECTED" || session.status === "CONFIRMING"
                            ? "text-stripe-blurple"
                            : "text-stripe-muted"
                      }
                    >
                      {session.status}
                    </span>
                  </span>
                  <span className="tabular-nums text-stripe-muted">
                    {session.confirmations} / {session.required_confirmations} blocks
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      session.status === "UNDERPAID" ? "bg-amber-500" : "bg-stripe-blurple"
                    }`}
                    style={{
                      width:
                        session.status === "OPEN"
                          ? "8%"
                          : `${Math.min(
                              100,
                              Math.max(
                                25,
                                Math.round(
                                  (session.confirmations /
                                    Math.max(1, session.required_confirmations)) *
                                    100,
                                ),
                              ),
                            )}%`,
                    }}
                  />
                </div>
                {session.status === "UNDERPAID" && (
                  <p className="mt-2 text-xs text-amber-800">
                    Underpayment detected on-chain. Contact merchant or settle remaining difference.
                  </p>
                )}
              </div>

              {/* SANDBOX ON-CHAIN SIMULATOR BAR (Test Rail A, Rail B, Reorg & Underpaid live!) */}
              <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stripe-slate">
                    Sandbox On-Chain Indexer Simulator
                  </span>
                  <span className="text-[10px] text-stripe-muted">Drives real DB & Webhooks</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => runChainSimulation("STEP_DETECT")}
                    className="rounded-lg bg-white border border-stripe-border hover:border-stripe-blurple px-2.5 py-2 text-[11px] font-medium text-stripe-ink transition"
                  >
                    1. Detect Tx (1/{session.required_confirmations})
                  </button>
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => runChainSimulation("INSTANT_FINALIZE")}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-2 text-[11px] font-semibold text-white transition"
                  >
                    2. Finalize PAID ✓
                  </button>
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => runChainSimulation("REORG_ROLLBACK")}
                    className="rounded-lg bg-white border border-stripe-border hover:border-amber-500 px-2.5 py-2 text-[11px] font-medium text-amber-800 transition"
                  >
                    Simulate Reorg
                  </button>
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => runChainSimulation("UNDERPAID")}
                    className="rounded-lg bg-white border border-stripe-border hover:border-red-400 px-2.5 py-2 text-[11px] font-medium text-red-700 transition"
                  >
                    Simulate Underpaid
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
