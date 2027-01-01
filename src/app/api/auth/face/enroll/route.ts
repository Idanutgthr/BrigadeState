import { NextRequest, NextResponse } from "next/server";
import { verifyPasscode } from "@/lib/auth";
import {
  clearFaceDescriptors,
  isValidDescriptor,
  saveFaceDescriptor,
} from "@/lib/face-auth";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  checkRateLimit,
  clearAttempts,
  recordFailedAttempt,
} from "@/lib/rate-limit";

function getClientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded
    ? forwarded.split(",")[0].trim()
    : request.headers.get("x-real-ip") ?? "local";
  return `face-enroll:${ip}`;
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json(
      { ok: false, error: "Sesi belum login. Masukkan passcode terlebih dahulu." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const limitKey = getClientKey(request);
  const limit = checkRateLimit(limitKey);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Terlalu banyak percobaan. Tunggu ${limit.retryAfterSeconds} detik.`,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: { descriptor?: unknown; pin?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format data tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!/^\d{6}$/.test(pin) || !verifyPasscode(pin)) {
    recordFailedAttempt(limitKey);
    await new Promise((r) => setTimeout(r, 220));
    return NextResponse.json(
      { ok: false, error: "PIN Brigade State salah." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  clearAttempts(limitKey);

  if (!isValidDescriptor(body.descriptor)) {
    return NextResponse.json(
      { ok: false, error: "Data wajah tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await saveFaceDescriptor(body.descriptor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, count: result.count },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json(
      { ok: false, error: "UNAUTHORIZED" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const limitKey = getClientKey(request);
  const limit = checkRateLimit(limitKey);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Terlalu banyak percobaan. Tunggu ${limit.retryAfterSeconds} detik.`,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: { pin?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!/^\d{6}$/.test(pin) || !verifyPasscode(pin)) {
    recordFailedAttempt(limitKey);
    await new Promise((r) => setTimeout(r, 220));
    return NextResponse.json(
      { ok: false, error: "PIN Brigade State salah." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  clearAttempts(limitKey);

  await clearFaceDescriptors();
  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
