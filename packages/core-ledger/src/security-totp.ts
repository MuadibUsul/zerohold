import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid Base32 character: ${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(input: {
  secretBase32: string;
  accountEmail: string;
  issuer?: string;
}): string {
  const issuer = input.issuer ?? "Zerohold";
  const label = encodeURIComponent(`${issuer}:${input.accountEmail}`);
  const params = new URLSearchParams({
    secret: input.secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function computeTotpCode(
  secretBase32: string,
  unixTimeSeconds = Math.floor(Date.now() / 1000),
  stepSeconds = 30,
): string {
  const key = base32Decode(secretBase32);
  const counter = BigInt(Math.floor(unixTimeSeconds / stepSeconds));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  return (binary % 1_000_000).toString().padStart(6, "0");
}

export function verifyTotpCodeWithStep(
  secretBase32: string,
  code: string,
  options?: {
    unixTimeSeconds?: number;
    windowSteps?: number;
    lastUsedStep?: bigint | null;
  },
): { valid: boolean; matchedStep: bigint | null } {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return { valid: false, matchedStep: null };

  const unixTimeSeconds = options?.unixTimeSeconds ?? Math.floor(Date.now() / 1000);
  const windowSteps = options?.windowSteps ?? 1;
  const lastUsedStep = options?.lastUsedStep ?? null;

  for (let w = -windowSteps; w <= windowSteps; w++) {
    const stepTs = unixTimeSeconds + w * 30;
    const stepCounter = BigInt(Math.floor(stepTs / 30));
    // RFC 6238 §5.2 anti-replay: reject any time-step already consumed
    if (lastUsedStep !== null && stepCounter <= lastUsedStep) {
      continue;
    }
    const candidate = computeTotpCode(secretBase32, stepTs);
    if (
      crypto.timingSafeEqual(
        Buffer.from(candidate, "utf8"),
        Buffer.from(normalized, "utf8"),
      )
    ) {
      return { valid: true, matchedStep: stepCounter };
    }
  }
  return { valid: false, matchedStep: null };
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  unixTimeSeconds = Math.floor(Date.now() / 1000),
  windowSteps = 1,
): boolean {
  return verifyTotpCodeWithStep(secretBase32, code, { unixTimeSeconds, windowSteps }).valid;
}

export const INSECURE_DEV_AES_KEY_HEX =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function getAesKey(encryptionKeyHex?: string): Buffer {
  const envHex = encryptionKeyHex ?? process.env.ENCRYPTION_KEY_HEX;
  if (process.env.NODE_ENV === "production") {
    if (!envHex || envHex.toLowerCase() === INSECURE_DEV_AES_KEY_HEX) {
      throw new Error(
        "SECURITY FATAL (HIGH-03): ENCRYPTION_KEY_HEX must be explicitly set to a unique 32-byte secret in production.",
      );
    }
  }
  const hex = envHex ?? INSECURE_DEV_AES_KEY_HEX;
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) {
    return crypto.createHash("sha256").update(hex, "utf8").digest();
  }
  return buf;
}

export function encryptSecret(plaintext: string, encryptionKeyHex?: string): string {
  const key = getAesKey(encryptionKeyHex);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc_v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(stored: string, encryptionKeyHex?: string): string {
  if (!stored.startsWith("enc_v1:")) {
    return stored; // Support plaintext demo seed values gracefully
  }
  const [, ivHex, tagHex, dataHex] = stored.split(":");
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Malformed encrypted secret payload");
  }
  const key = getAesKey(encryptionKeyHex);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function generateMerchantApiKeys(mode: "live" | "test" = "live"): {
  publishableKey: string;
  secretKey: string;
  apiKeyPrefix: string;
  apiKeySha256: string;
  webhookSecret: string;
} {
  const publishableKey = `zh_pk_${mode}_${crypto.randomBytes(18).toString("hex")}`;
  const secretKey = `zh_mk_${mode}_${crypto.randomBytes(24).toString("hex")}`;
  const webhookSecret = `zh_whsec_${crypto.randomBytes(24).toString("hex")}`;
  const apiKeySha256 = crypto.createHash("sha256").update(secretKey, "utf8").digest("hex");
  return {
    publishableKey,
    secretKey,
    apiKeyPrefix: secretKey.slice(0, 18),
    apiKeySha256,
    webhookSecret,
  };
}
