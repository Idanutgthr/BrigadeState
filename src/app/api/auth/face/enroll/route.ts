import { NextRequest, NextResponse } from "next/server";
import {
  clearFaceDescriptors,
  isValidDescriptor,
  saveFaceDescriptor,
} from "@/lib/face-auth";
import { requireBrigadeAuth } from "@/lib/openwa";

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json(
      { ok: false, error: "Masukkan passcode terlebih dahulu untuk mendaftarkan wajah." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: { descriptor?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format data tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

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

  await clearFaceDescriptors();
  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
