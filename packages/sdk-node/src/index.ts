import {
  constructZeroholdWebhookEvent,
  signZeroholdWebhook,
  verifyZeroholdWebhook,
  type ZeroholdWebhookEvent,
} from "./webhook-signature.js";

export interface CreateCheckoutSessionParams {
  /** Direct USD string (e.g. "149.00") */
  amount_usd?: string | number;
  /** Stripe-compatible line_items support for 10-minute migration from stripe-node */
  line_items?: Array<{
    price_data: {
      currency: "usd" | "usdc";
      product_data: { name: string; description?: string };
      unit_amount: number; // in cents, e.g. 14900 = $149.00
    };
    quantity?: number;
  }>;
  client_reference_id?: string;
  customer_email?: string;
  description?: string;
  success_url: string;
  cancel_url: string;
  metadata?: Record<string, string>;
  preferred_chain?: "base" | "arbitrum" | "solana" | "polygon" | "bsc";
  preferred_token?: "USDC" | "USDT" | "USDT0";
}

export interface CheckoutSessionObject {
  id: string;
  object: "checkout.session";
  url: string;
  status: "OPEN" | "DETECTED" | "CONFIRMING" | "PAID" | "UNDERPAID" | "EXPIRED";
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
}

/**
 * Official Zerohold Node.js SDK — 1:1 API ergonomics aligned with `stripe-node`
 */
export class Zerohold {
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;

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
    if (!secretKey || !secretKey.startsWith("sk_")) {
      throw new Error("Zerohold SDK requires a valid secret API key starting with sk_live_ or sk_test_");
    }
    this.apiBaseUrl = (options?.apiBaseUrl ?? process.env.ZEROHOLD_API_URL ?? "http://localhost:4000").replace(
      /\/$/,
      "",
    );
    this.fetchFn = options?.fetchImpl ?? fetch;

    this.checkout = {
      sessions: {
        create: async (params) => {
          let resolvedUsd = params.amount_usd;
          let resolvedDescription = params.description;
          if (resolvedUsd === undefined && params.line_items && params.line_items.length > 0) {
            let totalCents = 0;
            const names: string[] = [];
            for (const item of params.line_items) {
              const qty = item.quantity ?? 1;
              totalCents += item.price_data.unit_amount * qty;
              names.push(item.price_data.product_data.name);
            }
            resolvedUsd = `${Math.floor(totalCents / 100)}.${String(totalCents % 100).padStart(2, "0")}`;
            resolvedDescription = resolvedDescription ?? names.join(", ");
          }

          return this.request<CheckoutSessionObject>("POST", "/v1/checkout/sessions", {
            ...params,
            amount_usd: resolvedUsd,
            description: resolvedDescription,
          });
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
