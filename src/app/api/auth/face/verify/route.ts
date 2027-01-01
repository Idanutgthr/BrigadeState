import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { isValidDescriptor, verifyFaceDescriptor } from "@/lib/face-auth";
import {
  checkRateLimit,
  clearAttempts,
  recordFailedAttempt,
} from "@/lib/rate-limit";

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "local";
}

export async function POST(request: NextRequest) {
  const ip = `face:${getClientIp(request)}`;
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Terlalu banyak percobaan. Tunggu ${limit.retryAfterSeconds} detik.`,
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

  let body: { descriptor?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!isValidDescriptor(body.descriptor)) {
    return NextResponse.json(
      { ok: false, error: "Data vektor wajah tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await verifyFaceDescriptor(body.descriptor);
  if (!result.enrolled) {
    return NextResponse.json(
      {
        ok: false,
        code: "NOT_ENROLLED",
        error: "Belum ada wajah terdaftar. Login dengan PIN lalu daftarkan wajah.",
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!result.matched) {
    recordFailedAttempt(ip);
    await new Promise((r) => setTimeout(r, 250));
    return NextResponse.json(
      {
        ok: false,
        code: "NO_MATCH",
        error: "Wajah tidak cocok. Posisikan wajah di tengah & coba lagi.",
      },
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
