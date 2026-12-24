import { NextRequest, NextResponse } from "next/server";
import {
  isValidSessionId,
  OpenWAConfigError,
  openwaFetch,
  requireBrigadeAuth,
} from "@/lib/openwa";

type SessionAction = "create" | "start" | "stop" | "logout" | "qr" | "pair";

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: {
    action?: SessionAction;
    sessionId?: string;
    name?: string;
    phoneNumber?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const action = body.action;
  if (!action) {
    return NextResponse.json({ ok: false, error: "MISSING_ACTION" }, { status: 400 });
  }

  try {
    if (action === "create") {
      const safeName = (body.name ?? "brigade-wa")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "-")
        .slice(0, 48);
      const res = await openwaFetch("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ name: safeName || "brigade-wa" }),
      });
      return NextResponse.json(
        { ok: res.ok, data: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const sessionId = (body.sessionId ?? "").trim();
    if (!isValidSessionId(sessionId)) {
      return NextResponse.json(
        { ok: false, error: "INVALID_SESSION_ID" },
        { status: 400 }
      );
    }

    if (action === "start") {
      const res = await openwaFetch(`/api/sessions/${sessionId}/start`, {
        method: "POST",
      });
      return NextResponse.json(
        { ok: res.ok, data: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "stop") {
      const res = await openwaFetch(`/api/sessions/${sessionId}/stop`, {
        method: "POST",
      });
      return NextResponse.json(
        { ok: res.ok, data: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "logout") {
      const res = await openwaFetch(`/api/sessions/${sessionId}/logout`, {
        method: "POST",
      });
      return NextResponse.json(
        { ok: res.ok, data: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "qr") {
      const res = await openwaFetch<Record<string, unknown>>(
        `/api/sessions/${sessionId}/qr`
      );
      const raw = res.data ?? {};
      const qr =
        typeof raw.qr === "string"
          ? raw.qr
          : typeof raw.qrCode === "string"
          ? raw.qrCode
          : typeof raw.qrcode === "string"
          ? raw.qrcode
          : typeof raw.data === "string"
          ? raw.data
          : null;

      return NextResponse.json(
        { ok: res.ok, qr, raw: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "pair") {
      let digits = (body.phoneNumber ?? "").replace(/\D/g, "");
      if (digits.startsWith("0")) digits = "62" + digits.slice(1);
      if (digits.length < 8 || digits.length > 16) {
        return NextResponse.json(
          { ok: false, error: "Nomor telepon tidak valid." },
          { status: 400 }
        );
      }

      const res = await openwaFetch<Record<string, unknown>>(
        `/api/sessions/${sessionId}/pair`,
        {
          method: "POST",
          body: JSON.stringify({ phoneNumber: digits, phone: digits }),
        }
      );
      const raw = res.data ?? {};
      const pairingCode =
        typeof raw.code === "string"
          ? raw.code
          : typeof raw.pairingCode === "string"
          ? raw.pairingCode
          : null;

      return NextResponse.json(
        { ok: res.ok, pairingCode, data: res.data, error: res.error },
        { status: res.ok ? 200 : res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json({ ok: false, error: "UNKNOWN_ACTION" }, { status: 400 });
  } catch (err) {
    if (err instanceof OpenWAConfigError) {
      return NextResponse.json(
        { ok: false, error: "OPENWA_NOT_CONFIGURED" },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: false, error: "OPENWA_ERROR" }, { status: 502 });
  }
}
