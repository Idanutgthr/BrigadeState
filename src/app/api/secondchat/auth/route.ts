import { NextRequest, NextResponse } from "next/server";
import { getSessionCookieOptions } from "@/lib/auth";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  checkRateLimit,
  clearAttempts,
  recordFailedAttempt,
} from "@/lib/rate-limit";
import {
  createSecondChatSessionToken,
  SECONDCHAT_COOKIE_NAME,
} from "@/lib/secondchat-crypto";
import {
  getAuthenticatedSecondChatUser,
  verifyUserLogin,
} from "@/lib/secondchat";

function getClientKey(request: NextRequest, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded
    ? forwarded.split(",")[0].trim()
    : request.headers.get("x-real-ip") ?? "local";
  return `sc:${scope}:${ip}`;
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const user = await getAuthenticatedSecondChatUser(request);
  return NextResponse.json(
    { ok: true, user },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { username?: string; pin?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const username = (body.username ?? "").trim().toLowerCase();
  const pin = (body.pin ?? "").trim();

  if (!username || !/^\d{6}$/.test(pin)) {
    return NextResponse.json(
      { ok: false, error: "Username dan PIN 6 digit wajib diisi." },
      { status: 400 }
    );
  }

  const limitKey = getClientKey(request, `login:${username}`);
  const limit = checkRateLimit(limitKey);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await verifyUserLogin(username, pin);
  if (!user) {
    recordFailedAttempt(limitKey);
    await new Promise((r) => setTimeout(r, 220));
    return NextResponse.json(
      { ok: false, error: "PIN salah untuk akun ini." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  clearAttempts(limitKey);
  const { token, maxAge } = createSecondChatSessionToken(user.username);
  const response = NextResponse.json(
    { ok: true, user },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(
    SECONDCHAT_COOKIE_NAME,
    token,
    getSessionCookieOptions(maxAge)
  );
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(SECONDCHAT_COOKIE_NAME, "", getSessionCookieOptions(0));
  return response;
}
