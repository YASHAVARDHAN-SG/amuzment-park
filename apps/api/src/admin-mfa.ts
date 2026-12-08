import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual
} from "node:crypto";
import QRCode from "qrcode";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const totpPeriodSeconds = 30;

export function getTotpEncryptionKey(value: string | undefined): Buffer | undefined {
  if (!value) return undefined;
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    throw new Error("TOTP_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new Error("TOTP_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function generateTotpCode(secret: string, counter: number): string {
  const secretBytes = decodeBase32(secret);
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new Error("TOTP counter must be a non-negative safe integer");
  }

  const counterBytes = Buffer.alloc(8);
  counterBytes.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secretBytes).update(counterBytes).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotp(
  secret: string,
  code: string,
  now = Date.now()
): number | null {
  if (!/^\d{6}$/.test(code) || !Number.isFinite(now)) return null;
  const currentCounter = Math.floor(now / (totpPeriodSeconds * 1_000));
  const supplied = Buffer.from(code);
  let matchedCounter: number | null = null;

  for (const counter of [currentCounter, currentCounter - 1, currentCounter + 1]) {
    if (counter < 0) continue;
    const expected = Buffer.from(generateTotpCode(secret, counter));
    if (timingSafeEqual(supplied, expected)) matchedCounter = counter;
  }

  return matchedCounter;
}

export function encryptTotpSecret(secret: string, userId: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("TOTP encryption key must be 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(userId));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url")
  ].join(".");
}

export function decryptTotpSecret(value: string, userId: string, key: Buffer): string {
  const [version, encodedIv, encodedTag, encodedCiphertext, extra] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || extra !== undefined) {
    throw new Error("Stored MFA secret has an invalid format");
  }

  const iv = Buffer.from(encodedIv, "base64url");
  const tag = Buffer.from(encodedTag, "base64url");
  const ciphertext = Buffer.from(encodedCiphertext, "base64url");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Stored MFA secret has an invalid format");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export async function createTotpQrCode(email: string, secret: string): Promise<string> {
  const issuer = "WonderPark";
  const label = encodeURIComponent(`${issuer}:${email}`);
  const parameters = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: String(totpPeriodSeconds)
  });
  return QRCode.toDataURL(`otpauth://totp/${label}?${parameters}`, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 220
  });
}

function encodeBase32(value: Buffer): string {
  let bits = 0;
  let buffer = 0;
  let result = "";
  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += base32Alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) result += base32Alphabet[(buffer << (5 - bits)) & 31];
  return result;
}

function decodeBase32(value: string): Buffer {
  const normalized = value.toUpperCase().replace(/=+$/, "");
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) {
    throw new Error("TOTP secret is not valid base32");
  }

  let bits = 0;
  let buffer = 0;
  const result: number[] = [];
  for (const character of normalized) {
    buffer = (buffer << 5) | base32Alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      result.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(result);
}
