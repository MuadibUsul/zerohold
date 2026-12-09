export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
export const CHECKOUT_URL = process.env.NEXT_PUBLIC_CHECKOUT_URL ?? "http://localhost:3001";

let demoBootstrapPromise: Promise<boolean> | null = null;

function purgeLegacyLocalStorageSecrets(): void {
  if (typeof window === "undefined") return;
  try {
    // MED-04 Remediation: Ensure no legacy plaintext secret keys remain in browser localStorage
    window.localStorage.removeItem("zerohold_secret_key");
  } catch {
    // ignore storage access errors
  }
}

async function tryBootstrapDemoSessionOnce(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (demoBootstrapPromise) return demoBootstrapPromise;
  demoBootstrapPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/v1/merchants/session/demo`, {
        method: "POST",
        credentials: "include",
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      setTimeout(() => {
        demoBootstrapPromise = null;
      }, 2_000);
    }
  })();
  return demoBootstrapPromise;
}

export async function apiFetch<T = unknown>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  purgeLegacyLocalStorageSecrets();

  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...((init?.headers as Record<string, string>) ?? {}),
  };

  let res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers,
  });

  if (res.status === 401 && !path.startsWith("/v1/merchants/session/")) {
    const bootstrapped = await tryBootstrapDemoSessionOnce();
    if (bootstrapped) {
      res = await fetch(`${API_URL}${path}`, {
        ...init,
        credentials: "include",
        headers,
      });
    }
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message ?? `HTTP ${res.status}`);
  }
  return data as T;
}
