import { NextRequest, NextResponse } from "next/server";
import { verifyPasscode } from "@/lib/auth";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  checkRateLimit,
  clearAttempts,
  recordFailedAttempt,
} from "@/lib/rate-limit";
import {
  createAdminGrantToken,
  verifyAdminGrantToken,
} from "@/lib/secondchat-crypto";
import { createSecondChatUser, listPublicUsers } from "@/lib/secondchat";

function getAdminLimitKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded
    ? forwarded.split(",")[0].trim()
    : request.headers.get("x-real-ip") ?? "local";
  return `sc:admin:${ip}`;
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "")
    .trim()
    .toLowerCase();

  const allUsers = await listPublicUsers();
  const users = allUsers.filter((u) => {
    if (!query) return true;
    return (
      u.username.toLowerCase().includes(query) ||
      u.displayName.toLowerCase().includes(query)
    );
  });

  return NextResponse.json(
    { ok: true, users },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: {
    action?: "verify-admin" | "create";
    adminPin?: string;
    adminToken?: string;
    username?: string;
    displayName?: string;
    pin?: string;
    bio?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  // Step 1: Verify Brigade State Admin PIN
  if (body.action === "verify-admin") {
    const limitKey = getAdminLimitKey(request);
    const limit = checkRateLimit(limitKey);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Terlalu banyak percobaan admin. Tunggu ${limit.retryAfterSeconds} detik.`,
        },
        { status: 429, headers: { "Cache-Control": "no-store" } }
      );
    }

    const adminPin = (body.adminPin ?? "").trim();
    let isValid = false;
    try {
      isValid = verifyPasscode(adminPin);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Konfigurasi kunci admin server belum tersedia." },
        { status: 500 }
      );
    }

    if (!isValid) {
      recordFailedAttempt(limitKey);
      await new Promise((r) => setTimeout(r, 250));
      return NextResponse.json(
        { ok: false, error: "PIN Admin Brigade State salah." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    clearAttempts(limitKey);
    const adminToken = createAdminGrantToken();
    return NextResponse.json(
      { ok: true, adminToken },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Step 2: Create new user using short-lived admin grant token
  if (body.action === "create") {
    if (!verifyAdminGrantToken(body.adminToken)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Otorisasi admin berakhir. Masukkan ulang PIN Brigade State.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await createSecondChatUser({
      username: body.username ?? "",
      displayName: body.displayName ?? "",
      pin: (body.pin ?? "").trim(),
      bio: body.bio,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { ok: true, user: result.user },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json({ ok: false, error: "INVALID_ACTION" }, { status: 400 });
}
