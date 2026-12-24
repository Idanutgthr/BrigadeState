import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96-bit GCM nonce
const TAG_LENGTH = 16; // 128-bit GCM auth tag

function getMasterKey(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET diperlukan untuk enkripsi SecondChat.");
  }
  return crypto
    .createHmac("sha256", secret)
    .update("brigadestate:secondchat:master-key:v1")
    .digest();
}

/**
 * Generates a unique 256-bit AES key per conversation pair (sorted alphabetically)
 */
export function deriveConversationKey(userA: string, userB: string): Buffer {
  const pair = [userA.toLowerCase(), userB.toLowerCase()].sort().join("::");
  return crypto
    .createHmac("sha256", getMasterKey())
    .update(`conv:${pair}`)
    .digest();
}

export function deriveMediaKey(mediaId: string): Buffer {
  return crypto
    .createHmac("sha256", getMasterKey())
    .update(`media:${mediaId}`)
    .digest();
}

/**
 * Encrypts a UTF-8 string into "v1:<iv_b64>:<tag_b64>:<ct_b64>"
 */
export function encryptText(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptText(envelope: string, key: Buffer): string {
  if (!envelope || !envelope.startsWith("v1:")) {
    return envelope;
  }
  const parts = envelope.split(":");
  if (parts.length !== 4) {
    return "[Pesan terenkripsi tidak dapat dibaca]";
  }
  try {
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const ciphertext = Buffer.from(parts[3], "base64");
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return "[Gagal mendekripsi pesan]";
  }
}

/**
 * Encrypts binary media into Buffer layout: [12-byte IV][16-byte AuthTag][Ciphertext]
 */
export function encryptBuffer(plainBuffer: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

export function decryptBuffer(encryptedBuffer: Buffer, key: Buffer): Buffer {
  if (encryptedBuffer.length <= IV_LENGTH + TAG_LENGTH) {
    throw new Error("Encrypted buffer too short");
  }
  const iv = encryptedBuffer.subarray(0, IV_LENGTH);
  const tag = encryptedBuffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = encryptedBuffer.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Per-user salted scrypt PIN hashing (stored in SecondChat data store, NOT .env)
 */
export function hashUserPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyUserPin(candidatePin: string, storedHash: string): boolean {
  if (!/^\d{6}$/.test(candidatePin)) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    const derived = crypto.scryptSync(candidatePin, salt, expected.length);
    if (expected.length !== derived.length) return false;
    return crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

/* ---------------- Short-lived signed tokens for SecondChat session & Admin add-user ---------------- */

export const SECONDCHAT_COOKIE_NAME = "sc_session";
const SECONDCHAT_SESSION_TTL = 60 * 60 * 8; // 8 hours
const ADMIN_TOKEN_TTL = 60 * 5; // 5 minutes

function b64urlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64urlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64").toString("utf8");
}

function signData(data: string, domain: string): string {
  const key = crypto
    .createHmac("sha256", getMasterKey())
    .update(domain)
    .digest();
  return b64urlEncode(crypto.createHmac("sha256", key).update(data).digest());
}

export function createSecondChatSessionToken(username: string): {
  token: string;
  maxAge: number;
} {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: username.toLowerCase(),
    iat: now,
    exp: now + SECONDCHAT_SESSION_TTL,
  };
  const encoded = b64urlEncode(JSON.stringify(payload));
  const sig = signData(encoded, "sc-session");
  return { token: `${encoded}.${sig}`, maxAge: SECONDCHAT_SESSION_TTL };
}

export function verifySecondChatSessionToken(
  token: string | undefined
): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  try {
    const expectedSig = signData(encoded, "sc-session");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const payload = JSON.parse(b64urlDecode(encoded)) as {
      sub?: unknown;
      exp?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof payload.sub === "string" &&
      typeof payload.exp === "number" &&
      payload.exp > now
    ) {
      return payload.sub;
    }
    return null;
  } catch {
    return null;
  }
}

export function createAdminGrantToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    role: "brigade-admin-add-user",
    jti: crypto.randomBytes(12).toString("hex"),
    iat: now,
    exp: now + ADMIN_TOKEN_TTL,
  };
  const encoded = b64urlEncode(JSON.stringify(payload));
  const sig = signData(encoded, "sc-admin-grant");
  return `${encoded}.${sig}`;
}

export function verifyAdminGrantToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return false;

  try {
    const expectedSig = signData(encoded, "sc-admin-grant");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

    const payload = JSON.parse(b64urlDecode(encoded)) as {
      role?: unknown;
      exp?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    return (
      payload.role === "brigade-admin-add-user" &&
      typeof payload.exp === "number" &&
      payload.exp > now
    );
  } catch {
    return false;
  }
}
