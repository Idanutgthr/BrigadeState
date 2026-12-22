import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  let authenticated = false;
  try {
    authenticated = verifySessionToken(token);
  } catch {
    authenticated = false;
  }

  return NextResponse.json(
    { authenticated },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
