import { NextRequest, NextResponse } from "next/server";
import {
  getOpenWAConfig,
  OpenWAConfigError,
  openwaFetch,
  requireBrigadeAuth,
  unwrapArray,
} from "@/lib/openwa";

export interface NormalizedSession {
  id: string;
  name: string;
  status: string;
  phone?: string;
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const config = getOpenWAConfig();
  if (!config) {
    return NextResponse.json(
      {
        ok: true,
        configured: false,
        reachable: false,
        sessions: [],
        activeSession: null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const result = await openwaFetch("/api/sessions");
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: true,
          configured: true,
          reachable: false,
          error: result.error,
          sessions: [],
          activeSession: null,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawSessions = unwrapArray<Record<string, unknown>>(result.data);
    const sessions: NormalizedSession[] = rawSessions.map((s) => ({
      id: String(s.id ?? s.sessionId ?? s.name ?? ""),
      name: String(s.name ?? s.id ?? "Brigade WA"),
      status: String(s.status ?? s.state ?? "disconnected").toLowerCase(),
      phone:
        typeof s.phone === "string"
          ? s.phone
          : typeof s.phoneNumber === "string"
          ? s.phoneNumber
          : undefined,
    }));

    const requestedSessionId = request.nextUrl.searchParams.get("sessionId");
    const targetId = requestedSessionId || config.defaultSessionId;

    const activeSession =
      (targetId ? sessions.find((s) => s.id === targetId || s.name === targetId) : null) ??
      sessions[0] ??
      null;

    return NextResponse.json(
      {
        ok: true,
        configured: true,
        reachable: true,
        sessions,
        activeSession,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof OpenWAConfigError) {
      return NextResponse.json(
        {
          ok: true,
          configured: false,
          reachable: false,
          sessions: [],
          activeSession: null,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { ok: false, error: "OPENWA_ERROR" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
