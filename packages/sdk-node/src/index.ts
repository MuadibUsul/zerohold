import {
  constructZeroholdWebhookEvent,
  signZeroholdWebhook,
  verifyZeroholdWebhook,
  type ZeroholdWebhookEvent,
} from "./webhook-signature.js";

export interface CreateCheckoutSessionParams {
  /** Exact USD string or number (e.g. "149.00") */
  amount_usd: string | number;
  client_reference_id?: string;
  customer_email?: string;
  description?: string;
  success_url: string;
  cancel_url: string;
  metadata?: Record<string, string>;
  payer_address?: string;
  preferred_chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  preferred_token?: "USDC" | "USDT" | "USDT0";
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

export interface RecordRefundParams {
  session_id: string;
  chain: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  refund_tx_hash: string;
  amount_usd: string | number;
  recipient_address: string;
  reason?: string;
}

export interface ZeroholdClientOptions {
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Automatically attaches X-Zerohold-Terms-Accept header for API & x402 calls (default "v1"). */
  termsAcceptVersion?: string;
}

/**
 * Official Zerohold Node.js SDK for Non-Custodial Dual-Rail Web3 Payment Routing.
 * Uses native `zh_mk_live_` / `zh_mk_test_` merchant keys and `zh_cs_` session identifiers.
 */
export class Zerohold {
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly termsAcceptVersion: string;

  public readonly checkout: {
    sessions: {
      create: (params: CreateCheckoutSessionParams) => Promise<CheckoutSessionObject>;
      retrieve: (sessionId: string) => Promise<CheckoutSessionObject>;
    };
  };

  public readonly refunds: {
    record: (params: RecordRefundParams) => Promise<Record<string, unknown>>;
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
        create: async (params) => {
          return this.request<CheckoutSessionObject>("POST", "/v1/checkout/sessions", params);
        },
        retrieve: async (sessionId) => {
          return this.request<CheckoutSessionObject>(
            "GET",
            `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
          );
        },
      },
    };

    this.refunds = {
      record: async (params) => {
        return this.request<Record<string, unknown>>("POST", "/v1/refunds/record", params);
      },
    };

    this.webhooks = {
      constructEvent: constructZeroholdWebhookEvent,
      sign: signZeroholdWebhook,
      verify: verifyZeroholdWebhook,
    };
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.secretKey}`,
        "x-zerohold-terms-accept": this.termsAcceptVersion,
      },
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
