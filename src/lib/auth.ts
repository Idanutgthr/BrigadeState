import crypto from "crypto";

export const SESSION_COOKIE_NAME = "bs_session";
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

interface SessionPayload {
  sub: "brigade-user";
  jti: string;
  iat: number;
  exp: number;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET is missing or too short (minimum 32 characters).");
  }
  return secret;
}

function getPasscodeHash(): string {
  const stored = process.env.BRIGADE_PASSCODE_HASH;
  if (!stored || !stored.includes(":")) {
    throw new Error("BRIGADE_PASSCODE_HASH is missing or malformed.");
  }
  return stored;
}

export function verifyPasscode(candidate: string): boolean {
  if (!/^\d{6}$/.test(candidate)) {
    return false;
  }

  const stored = getPasscodeHash();
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) {
    return false;
  }

  const expected = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(candidate, salt, expected.length);

  if (expected.length !== derived.length) {
    return false;
  }

  return crypto.timingSafeEqual(expected, derived);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLength), "base64").toString("utf8");
}

function signTokenData(data: string): string {
  const secret = getSessionSecret();
  return base64UrlEncode(
    crypto.createHmac("sha256", secret).update(data).digest()
  );
}

export function createSessionToken(): { token: string; maxAge: number } {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: "brigade-user",
    jti: crypto.randomBytes(16).toString("hex"),
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signTokenData(encodedPayload);

  return {
    token: `${encodedPayload}.${signature}`,
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return false;

  try {
    const expectedSig = signTokenData(encodedPayload);
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<SessionPayload>;
    const now = Math.floor(Date.now() / 1000);

    return (
      payload.sub === "brigade-user" &&
      typeof payload.exp === "number" &&
      payload.exp > now &&
      typeof payload.iat === "number" &&
      payload.iat <= now + 30
    );
  } catch {
    return false;
  }
}

export function getSessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
