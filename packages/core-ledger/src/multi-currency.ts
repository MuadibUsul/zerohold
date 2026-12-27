import {
  computeRoutingFeeRaw,
  formatMicroUsd,
  microUsdToTokenRaw,
  parseUsdToMicroUsd,
} from "./amount-fingerprint.js";

export type SupportedCurrencyCode =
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

export interface CurrencySpec {
  code: SupportedCurrencyCode;
  symbol: string;
  decimals: 0 | 2;
  /** Reference micro-USD per 1 major unit of currency (1 USD = 1_000_000 microUsd). */
  defaultFxMicroUsdPerMajor: bigint;
  label: string;
}

export const SUPPORTED_PRESENTMENT_CURRENCIES: Record<SupportedCurrencyCode, CurrencySpec> = {
  USD: {
    code: "USD",
    symbol: "$",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 1_000_000n,
    label: "US Dollar",
  },
  EUR: {
    code: "EUR",
    symbol: "€",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 1_085_000n,
    label: "Euro",
  },
  GBP: {
    code: "GBP",
    symbol: "£",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 1_275_000n,
    label: "British Pound",
  },
  SGD: {
    code: "SGD",
    symbol: "S$",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 748_000n,
    label: "Singapore Dollar",
  },
  JPY: {
    code: "JPY",
    symbol: "¥",
    decimals: 0,
    defaultFxMicroUsdPerMajor: 6_700n,
    label: "Japanese Yen",
  },
  HKD: {
    code: "HKD",
    symbol: "HK$",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 128_500n,
    label: "Hong Kong Dollar",
  },
  CAD: {
    code: "CAD",
    symbol: "CA$",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 722_000n,
    label: "Canadian Dollar",
  },
  AUD: {
    code: "AUD",
    symbol: "A$",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 658_000n,
    label: "Australian Dollar",
  },
  CHF: {
    code: "CHF",
    symbol: "CHF ",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 1_135_000n,
    label: "Swiss Franc",
  },
  AED: {
    code: "AED",
    symbol: "AED ",
    decimals: 2,
    defaultFxMicroUsdPerMajor: 272_294n,
    label: "UAE Dirham",
  },
};

export function isSupportedCurrencyCode(raw?: string | null): raw is SupportedCurrencyCode {
  if (!raw) return false;
  const upper = raw.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(SUPPORTED_PRESENTMENT_CURRENCIES, upper);
}

export function getCurrencySpec(raw?: string | null): CurrencySpec {
  const upper = (raw ?? "USD").trim().toUpperCase();
  if (!isSupportedCurrencyCode(upper)) {
    throw new Error(
      `Unsupported presentment currency "${raw}". Supported: ${Object.keys(SUPPORTED_PRESENTMENT_CURRENCIES).join(", ")}`,
    );
  }
  return SUPPORTED_PRESENTMENT_CURRENCIES[upper];
}

export interface PresentmentQuote {
  currency: SupportedCurrencyCode;
  decimals: 0 | 2;
  /** Minor integer units (e.g. cents for EUR/USD, whole Yen for JPY). */
  presentmentAmountMinor: bigint;
  /** Exact major display string without currency symbol (e.g. "149.00" or "15000"). */
  presentmentMajor: string;
  /** Formatted human string with currency symbol & code (e.g. "€149.00 EUR", "¥15,000 JPY"). */
  presentmentFormatted: string;
  /** Locked FX rate in micro-USD per 1 major unit of presentment currency. */
  fxRateMicroUsd: bigint;
  /** Locked USD settlement value in micro-USD (1 USD = 1_000_000 microUsd). */
  amountUsdMicro: bigint;
  /** Formatted USD equivalent string (e.g. "161.67"). */
  amountUsdFormatted: string;
}

function addThousandsCommas(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatPresentmentMinor(
  minorUnits: bigint,
  currencyInput?: string | null,
): string {
  const spec = getCurrencySpec(currencyInput);
  if (spec.decimals === 0) {
    return `${spec.symbol}${addThousandsCommas(minorUnits.toString())} ${spec.code}`;
  }
  const whole = minorUnits / 100n;
  const cents = (minorUnits % 100n).toString().padStart(2, "0");
  return `${spec.symbol}${addThousandsCommas(whole.toString())}.${cents} ${spec.code}`;
}

/**
 * Deterministic zero-float multi-currency presentment calculator.
 * Converts human major currency strings (e.g. "100.00" EUR or "15000" JPY) into exact minor units
 * and locked micro-USD stablecoin settlement targets.
 */
export function resolvePresentmentQuote(input: {
  amount: string | number;
  currency?: string | null;
  customFxRateMicroUsd?: bigint | number | string | null;
}): PresentmentQuote {
  const spec = getCurrencySpec(input.currency);
  const fxRateMicroUsd =
    input.customFxRateMicroUsd !== undefined && input.customFxRateMicroUsd !== null
      ? BigInt(input.customFxRateMicroUsd)
      : spec.defaultFxMicroUsdPerMajor;

  if (fxRateMicroUsd <= 0n) {
    throw new Error("FX rate must be positive");
  }

  // Backward-compatible high-precision path for USD when fxRate === 1.000000
  if (spec.code === "USD" && fxRateMicroUsd === 1_000_000n) {
    const amountUsdMicro = parseUsdToMicroUsd(input.amount);
    const presentmentAmountMinor = (amountUsdMicro + 5_000n) / 10_000n;
    const major = formatMicroUsd(amountUsdMicro, 2);
    return {
      currency: "USD",
      decimals: 2,
      presentmentAmountMinor: presentmentAmountMinor > 0n ? presentmentAmountMinor : 1n,
      presentmentMajor: major,
      presentmentFormatted: formatPresentmentMinor(
        presentmentAmountMinor > 0n ? presentmentAmountMinor : 1n,
        "USD",
      ),
      fxRateMicroUsd: 1_000_000n,
      amountUsdMicro,
      amountUsdFormatted: major,
    };
  }

  const rawStr = typeof input.amount === "number" ? String(input.amount) : input.amount.trim();

  if (spec.decimals === 0) {
    if (!/^\d+$/.test(rawStr)) {
      throw new Error(
        `Zero-decimal currency ${spec.code} requires a whole integer amount (received "${input.amount}")`,
      );
    }
    const minor = BigInt(rawStr);
    if (minor <= 0n) {
      throw new Error("Amount must be positive");
    }
    const amountUsdMicro = minor * fxRateMicroUsd;
    return {
      currency: spec.code,
      decimals: 0,
      presentmentAmountMinor: minor,
      presentmentMajor: minor.toString(),
      presentmentFormatted: formatPresentmentMinor(minor, spec.code),
      fxRateMicroUsd,
      amountUsdMicro,
      amountUsdFormatted: formatMicroUsd(amountUsdMicro, 2),
    };
  }

  if (!/^\d+(\.\d{1,2})?$/.test(rawStr)) {
    throw new Error(
      `Invalid ${spec.code} amount "${input.amount}" (expected positive decimal with up to 2 fractional digits)`,
    );
  }
  const [wholePart = "0", fracPart = ""] = rawStr.split(".");
  const paddedFrac = fracPart.padEnd(2, "0").slice(0, 2);
  const minor = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  if (minor <= 0n) {
    throw new Error("Amount must be positive");
  }

  // Exact integer scaling with half-up rounding to nearest micro-USD
  const amountUsdMicro = (minor * fxRateMicroUsd + 50n) / 100n;
  if (amountUsdMicro <= 0n) {
    throw new Error("Converted USD settlement amount must be positive");
  }

  return {
    currency: spec.code,
    decimals: 2,
    presentmentAmountMinor: minor,
    presentmentMajor: `${BigInt(wholePart).toString()}.${paddedFrac}`,
    presentmentFormatted: formatPresentmentMinor(minor, spec.code),
    fxRateMicroUsd,
    amountUsdMicro,
    amountUsdFormatted: formatMicroUsd(amountUsdMicro, 2),
  };
}

/**
 * Computes exact settlement token raw amounts with 1:1 EUR -> EURC zero-FX native parity.
 * - EUR session settling in EURC: 100.00 EUR (10,000 minor cents) -> 100.000000 EURC (0 FX spread).
 * - Non-EUR session settling in EURC: converts amountUsdMicro via reference EUR FX rate.
 * - USD stablecoins (USDC / USDT / USDT0): converts amountUsdMicro directly to token raw units.
 */
export function computeTokenSettlementAmounts(input: {
  amountUsdMicro: bigint;
  presentmentCurrency?: string | null;
  presentmentAmountMinor?: bigint | string | number | null;
  tokenSymbol: string;
  tokenDecimals: number;
  feeBps: number;
}): {
  totalRaw: bigint;
  feeRaw: bigint;
  merchantNetRaw: bigint;
  nativeParityApplied: boolean;
} {
  const normalizedToken = input.tokenSymbol.trim().toUpperCase();
  const normalizedCurrency = (input.presentmentCurrency ?? "USD").trim().toUpperCase();

  let totalRaw: bigint;
  let nativeParityApplied = false;

  if (normalizedToken === "EURC") {
    if (
      normalizedCurrency === "EUR" &&
      input.presentmentAmountMinor !== undefined &&
      input.presentmentAmountMinor !== null &&
      BigInt(input.presentmentAmountMinor) > 0n
    ) {
      const eurMicro = BigInt(input.presentmentAmountMinor) * 10_000n;
      totalRaw = microUsdToTokenRaw(eurMicro, input.tokenDecimals);
      nativeParityApplied = true;
    } else {
      if (input.amountUsdMicro <= 0n) {
        throw new Error("Amount must be positive");
      }
      const eurMicro =
        (input.amountUsdMicro * 1_000_000n + 542_500n) /
        SUPPORTED_PRESENTMENT_CURRENCIES.EUR.defaultFxMicroUsdPerMajor;
      totalRaw = microUsdToTokenRaw(eurMicro > 0n ? eurMicro : 1n, input.tokenDecimals);
      nativeParityApplied = false;
    }
  } else {
    totalRaw = microUsdToTokenRaw(input.amountUsdMicro, input.tokenDecimals);
    nativeParityApplied = false;
  }

  const feeRaw = computeRoutingFeeRaw(totalRaw, input.feeBps);
  const merchantNetRaw = totalRaw - feeRaw;

  return {
    totalRaw,
    feeRaw,
    merchantNetRaw,
    nativeParityApplied,
  };
}
