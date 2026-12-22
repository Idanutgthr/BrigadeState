import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  verifyPasscode,
} from "@/lib/auth";
import {
  checkRateLimit,
  clearAttempts,
  recordFailedAttempt,
} from "@/lib/rate-limit";

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "local";
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(ip);

  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "TOO_MANY_ATTEMPTS",
        retryAfter: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let passcode = "";
  try {
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (contentLength > 256) {
      return NextResponse.json(
        { ok: false, error: "INVALID_REQUEST" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = (await request.json()) as { passcode?: unknown };
    if (typeof body?.passcode !== "string") {
      return NextResponse.json(
        { ok: false, error: "INVALID_PASSCODE_FORMAT" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    passcode = body.passcode.trim();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!/^\d{6}$/.test(passcode)) {
    return NextResponse.json(
      { ok: false, error: "INVALID_PASSCODE_FORMAT" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  let valid = false;
  try {
    valid = verifyPasscode(passcode);
  } catch (error) {
    console.error("[BrigadeState Auth] Configuration error:", error);
    return NextResponse.json(
      { ok: false, error: "SERVER_MISCONFIGURED" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!valid) {
    recordFailedAttempt(ip);
    // Small uniform delay to slow down automated guessing
    await new Promise((resolve) => setTimeout(resolve, 250));
    return NextResponse.json(
      { ok: false, error: "WRONG_PASSWORD" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  clearAttempts(ip);
  const { token, maxAge } = createSessionToken();
  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions(maxAge));
  return response;
}
