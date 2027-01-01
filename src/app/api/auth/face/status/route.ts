import { NextResponse } from "next/server";
import { getFaceEnrollmentStatus } from "@/lib/face-auth";

export async function GET() {
  try {
    const status = await getFaceEnrollmentStatus();
    return NextResponse.json(
      { ok: true, ...status },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: true, enrolled: false, count: 0 },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
