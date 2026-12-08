export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
export const CHECKOUT_URL = process.env.NEXT_PUBLIC_CHECKOUT_URL ?? "http://localhost:3001";

export function getActiveMerchantHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const secretKey = window.localStorage.getItem("zerohold_secret_key");
  const merchantId = window.localStorage.getItem("zerohold_merchant_id");
  const headers: Record<string, string> = {};
  if (secretKey) {
    headers["authorization"] = `Bearer ${secretKey}`;
  } else if (merchantId) {
    headers["x-zerohold-merchant-id"] = merchantId;
  }
  return headers;
}

export async function apiFetch<T = unknown>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...getActiveMerchantHeader(),
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message ?? `HTTP ${res.status}`);
  }
  return data as T;
}
