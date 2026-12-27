import {
  constructZeroholdWebhookEvent,
  signZeroholdWebhook,
  verifyZeroholdWebhook,
  type ZeroholdWebhookEvent,
} from "./webhook-signature.js";

export type PresentmentCurrency =
  | "USD"
  | "EUR"
  | "GBP"
  | "SGD"
  | "JPY"
  | "HKD"
  | "CAD"
  | "AUD"
  | "CHF"
  | "AED";

export interface ZeroholdRequestOptions {
  /** Stripe-grade Idempotency-Key guaranteeing safe retries without duplicate sessions or links. */
  idempotencyKey?: string;
}

export interface CreateCheckoutSessionParams {
  /** Exact USD string or number (e.g. "149.00"). Optional when `amount` + `currency` are provided. */
  amount_usd?: string | number;
  /** Presentment amount in `currency` (e.g. "100.00" with currency "EUR", or "15000" with "JPY"). */
  amount?: string | number;
  /** Global presentment currency (defaults to "USD"). Settled directly in whitelisted stablecoins. */
  currency?: PresentmentCurrency | string;
  /** Optional tax amount in USD (e.g. "12.50") included in total settlement & Cryptographic Receipt. */
  tax_usd?: string | number;
  /** Optional custom merchant invoice number for ERP reconciliation (e.g. "INV-2026-0042"). */
  invoice_number?: string;
  client_reference_id?: string;
  customer_email?: string;
  description?: string;
  success_url: string;
  cancel_url: string;
  metadata?: Record<string, string>;
  payer_address?: string;
  preferred_chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  preferred_token?: "USDC" | "USDT" | "USDT0" | "EURC";
}

export interface CheckoutSessionObject {
  id: string;
  object: "checkout.session";
  url: string;
  status:
    | "OPEN"
    | "DETECTED"
    | "CONFIRMING"
    | "PAID"
    | "UNDERPAID"
    | "EXPIRED"
    | "GRACE"
    | "COMPLIANCE_HOLD"
    | "COMPLIANCE_QUARANTINED";
  fee_routing_mode?: "SAAS_DIRECT" | "PROTOCOL_SPLIT";
  presentment_currency?: string;
  presentment_amount_minor?: string;
  presentment_display?: string;
  fx_rate_micro_usd?: string;
  tax_usd?: string;
  invoice_number?: string | null;
  amount_usd: string;
  amount_usd_micro: string;
  client_reference_id: string | null;
  customer_email: string | null;
  description: string | null;
  locked_chain: string | null;
  locked_token: string | null;
  rail: string | null;
  expected_raw_amount: string | null;
  paid_raw_amount: string;
  confirmations: number;
  required_confirmations: number;
  success_url: string;
  cancel_url: string;
  metadata: Record<string, string>;
  expires_at: string;
  created_at: string;
}

export interface CreatePaymentLinkParams {
  title: string;
  description?: string;
  amount?: string | number;
  amount_usd?: string | number;
  currency?: PresentmentCurrency | string;
  success_url: string;
  cancel_url: string;
}

export interface PaymentLinkObject {
  id: string;
  object: "payment_link";
  url: string;
  title: string;
  description: string | null;
  presentment_currency: string;
  presentment_amount_minor: string;
  presentment_display: string;
  amount_usd: string;
  active: boolean;
  total_sessions_created: number;
  created_at: string;
}

export interface CreateX402AgentSessionParams {
  chain?: "base" | "arbitrum";
  payer_address: string;
  funding_tx_hash: string;
  amount_usd: string | number;
  merchant_wallet: string;
  ttl_seconds?: number;
}

export interface X402AgentSessionCreated {
  id: string;
  object: "x402.agent_session";
  session_pass_token: string;
  chain: string;
  payer_address: string;
  initial_micro_usd: string;
  remaining_micro_usd: string;
  expires_at: string;
}

export interface RecordRefundParams {
  session_id: string;
  chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  refund_tx_hash: string;
  amount_usd: string | number;
  recipient_address: string;
  reason?: string;
}

export interface ConfirmIntentFillParams {
  fill_tx_hash: string;
  origin_tx_hash?: string;
  solver_address?: string;
}

export type ComplianceDenylistCategory =
  | "RANSOMWARE"
  | "MIXER"
  | "STOLEN_FUNDS"
  | "FRAUD"
  | "MANUAL_AML_BLOCK"
  | string;

export interface ComplianceDenylistEntry {
  id: string;
  merchant_id: string | null;
  scope: "GLOBAL" | "MERCHANT";
  chain: string;
  address: string;
  address_display: string;
  address_norm: string;
  reason: string;
  category: string;
  source: string;
  active: boolean;
  expires_at: string | null;
  created_at: string;
}

export interface AddComplianceDenylistParams {
  address: string;
  chain?: "ANY" | "base" | "arbitrum" | "solana" | "polygon" | "bsc" | string;
  reason?: string;
  category?: ComplianceDenylistCategory;
  expires_at?: string | null;
}

export interface AmlPolicyConfig {
  max_single_tx_usd: string;
  max_single_tx_micro_usd: string;
  max_payer_24h_usd: string;
  max_payer_24h_micro_usd: string;
  max_structuring_tx_1h: number;
  block_self_dealing: boolean;
  alert_webhooks_enabled: boolean;
}

export interface UpdateAmlPolicyParams {
  max_single_tx_usd?: string | number;
  max_payer_24h_usd?: string | number;
  max_structuring_tx_1h?: number;
  block_self_dealing?: boolean;
  alert_webhooks_enabled?: boolean;
}

export interface AmlRiskEventObject {
  id: string;
  merchant_id: string;
  session_id: string | null;
  chain: string | null;
  payer_address: string;
  rule_triggered: string;
  severity: "MEDIUM" | "HIGH" | "CRITICAL";
  action_taken: "BLOCKED" | "COMPLIANCE_HOLD" | "COMPLIANCE_QUARANTINED";
  amount_usd_micro: string;
  amount_usd: string;
  detail: string;
  resolved: boolean;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface ReviewHeldSessionParams {
  action: "APPROVE_RELEASE" | "PERMANENT_QUARANTINE_AND_DENYLIST";
  note?: string;
}

export interface ZeroholdClientOptions {
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Automatically attaches X-Zerohold-Terms-Accept header for API & x402 calls (default "v1"). */
  termsAcceptVersion?: string;
}

/**
 * Official Zerohold Node.js SDK for Global Non-Custodial Clearing & Agentic Commerce.
 * Uses native `zh_mk_live_` / `zh_mk_test_` merchant keys, `zh_cs_` sessions, `zh_pl_` links, and `zh_rcpt_` receipts.
 */
export class Zerohold {
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly termsAcceptVersion: string;

  public readonly checkout: {
    sessions: {
      create: (
        params: CreateCheckoutSessionParams,
        options?: ZeroholdRequestOptions,
      ) => Promise<CheckoutSessionObject>;
      retrieve: (sessionId: string) => Promise<CheckoutSessionObject>;
      retrieveReceipt: (sessionId: string) => Promise<Record<string, unknown>>;
      sendReceipt: (
        sessionId: string,
        params?: { email?: string },
        options?: ZeroholdRequestOptions,
      ) => Promise<{ ok: boolean; delivered: boolean; provider: string; message_id?: string | null }>;
    };
  };

  public readonly paymentLinks: {
    create: (
      params: CreatePaymentLinkParams,
      options?: ZeroholdRequestOptions,
    ) => Promise<PaymentLinkObject>;
    list: () => Promise<{ payment_links: PaymentLinkObject[] }>;
  };

  public readonly x402: {
    createAgentSession: (
      params: CreateX402AgentSessionParams,
      options?: ZeroholdRequestOptions,
    ) => Promise<X402AgentSessionCreated>;
  };

  public readonly refunds: {
    record: (
      params: RecordRefundParams,
      options?: ZeroholdRequestOptions,
    ) => Promise<Record<string, unknown>>;
  };

  public readonly intents: {
    list: () => Promise<{ intents: Record<string, unknown>[] }>;
    confirmFill: (
      intentId: string,
      params: {
        fill_tx_hash: string;
        origin_tx_hash?: string;
        solver_address?: string;
      },
      options?: ZeroholdRequestOptions,
    ) => Promise<Record<string, unknown>>;
  };

  public readonly compliance: {
    denylist: {
      list: () => Promise<{ entries: ComplianceDenylistEntry[] }>;
      add: (
        params: AddComplianceDenylistParams,
        options?: ZeroholdRequestOptions,
      ) => Promise<ComplianceDenylistEntry>;
      remove: (id: string) => Promise<{ ok: boolean; id?: string }>;
    };
    getPolicy: () => Promise<AmlPolicyConfig>;
    updatePolicy: (params: UpdateAmlPolicyParams) => Promise<AmlPolicyConfig>;
    listRiskEvents: () => Promise<{
      risk_events: AmlRiskEventObject[];
      held_sessions: Record<string, unknown>[];
    }>;
    reviewHeldSession: (
      sessionId: string,
      params: ReviewHeldSessionParams,
    ) => Promise<{
      ok: boolean;
      session_id: string;
      status: "PAID" | "COMPLIANCE_QUARANTINED";
      action: string;
      webhook_event_id?: string | null;
      denylisted_payer?: string | null;
      denylist_entry_id?: string | null;
    }>;
  };

  public readonly webhooks: {
    constructEvent: <TData = Record<string, unknown>>(
      rawBody: string,
      signatureHeader: string,
      secret: string,
      toleranceSeconds?: number,
    ) => ZeroholdWebhookEvent<TData>;
    sign: typeof signZeroholdWebhook;
    verify: typeof verifyZeroholdWebhook;
  };

  constructor(
    private readonly secretKey: string,
    options?: ZeroholdClientOptions,
  ) {
    if (!secretKey || !secretKey.startsWith("zh_mk_")) {
      throw new Error(
        "Zerohold SDK requires a valid merchant API key starting with zh_mk_live_ or zh_mk_test_",
      );
    }
    this.apiBaseUrl = (
      options?.apiBaseUrl ??
      process.env.ZEROHOLD_API_URL ??
      "http://localhost:4000"
    ).replace(/\/$/, "");
    this.fetchFn = options?.fetchImpl ?? fetch;
    this.termsAcceptVersion = options?.termsAcceptVersion ?? "v1";

    this.checkout = {
      sessions: {
        create: async (params, reqOptions) => {
          return this.request<CheckoutSessionObject>(
            "POST",
            "/v1/checkout/sessions",
            params,
            reqOptions,
          );
        },
        retrieve: async (sessionId) => {
          return this.request<CheckoutSessionObject>(
            "GET",
            `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
          );
        },
        retrieveReceipt: async (sessionId) => {
          return this.request<Record<string, unknown>>(
            "GET",
            `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/receipt`,
          );
        },
        sendReceipt: async (sessionId, params, reqOptions) => {
          return this.request<{
            ok: boolean;
            delivered: boolean;
            provider: string;
            message_id?: string | null;
          }>(
            "POST",
            `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/send-receipt`,
            params ?? {},
            reqOptions,
          );
        },
      },
    };

    this.paymentLinks = {
      create: async (params, reqOptions) => {
        return this.request<PaymentLinkObject>(
          "POST",
          "/v1/payment-links",
          params,
          reqOptions,
        );
      },
      list: async () => {
        return this.request<{ payment_links: PaymentLinkObject[] }>("GET", "/v1/payment-links");
      },
    };

    this.x402 = {
      createAgentSession: async (params, reqOptions) => {
        return this.request<X402AgentSessionCreated>(
          "POST",
          "/v1/x402/sessions",
          params,
          reqOptions,
        );
      },
    };

    this.refunds = {
      record: async (params, reqOptions) => {
        return this.request<Record<string, unknown>>(
          "POST",
          "/v1/refunds/record",
          params,
          reqOptions,
        );
      },
    };

    this.intents = {
      list: async () => {
        return this.request<{ intents: Record<string, unknown>[] }>("GET", "/v1/intents");
      },
      confirmFill: async (intentId, params, reqOptions) => {
        return this.request<Record<string, unknown>>(
          "POST",
          `/v1/intents/${encodeURIComponent(intentId)}/confirm-fill`,
          params,
          reqOptions,
        );
      },
    };

    this.compliance = {
      denylist: {
        list: async () => {
          return this.request<{ entries: ComplianceDenylistEntry[] }>(
            "GET",
            "/v1/compliance/denylist",
          );
        },
        add: async (params, reqOptions) => {
          return this.request<ComplianceDenylistEntry>(
            "POST",
            "/v1/compliance/denylist",
            params,
            reqOptions,
          );
        },
        remove: async (id) => {
          return this.request<{ ok: boolean; id?: string }>(
            "DELETE",
            `/v1/compliance/denylist/${encodeURIComponent(id)}`,
          );
        },
      },
      getPolicy: async () => {
        return this.request<AmlPolicyConfig>("GET", "/v1/compliance/policy");
      },
      updatePolicy: async (params) => {
        return this.request<AmlPolicyConfig>("POST", "/v1/compliance/policy", params);
      },
      listRiskEvents: async () => {
        return this.request<{
          risk_events: AmlRiskEventObject[];
          held_sessions: Record<string, unknown>[];
        }>("GET", "/v1/compliance/risk-events");
      },
      reviewHeldSession: async (sessionId, params) => {
        return this.request<{
          ok: boolean;
          session_id: string;
          status: "PAID" | "COMPLIANCE_QUARANTINED";
          action: string;
          webhook_event_id?: string | null;
          denylisted_payer?: string | null;
          denylist_entry_id?: string | null;
        }>(
          "POST",
          `/v1/compliance/sessions/${encodeURIComponent(sessionId)}/review`,
          params,
        );
      },
    };

    this.webhooks = {
      constructEvent: constructZeroholdWebhookEvent,
      sign: signZeroholdWebhook,
      verify: verifyZeroholdWebhook,
    };
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    reqOptions?: ZeroholdRequestOptions,
  ): Promise<T> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${this.secretKey}`,
      "x-zerohold-terms-accept": this.termsAcceptVersion,
    };
    if (reqOptions?.idempotencyKey) {
      headers["idempotency-key"] = reqOptions.idempotencyKey;
    }

    const res = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const data = (await res.json()) as T & { error?: { message?: string } };
    if (!res.ok) {
      throw new Error(data.error?.message ?? `Zerohold API HTTP ${res.status}`);
    }
    return data;
  }
}

export * from "./webhook-signature.js";
export * from "./x402-middleware.js";
export default Zerohold;
