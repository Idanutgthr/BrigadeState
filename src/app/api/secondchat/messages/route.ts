import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  addMessage,
  getConversation,
  markConversationRead,
  normalizeUsername,
} from "@/lib/secondchat";

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const username = normalizeUsername(
    request.nextUrl.searchParams.get("username")
  );
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "Username tidak valid. Gunakan wildan atau betha." },
      { status: 400 }
    );
  }

  const shouldMarkRead =
    request.nextUrl.searchParams.get("markRead") === "1" ||
    request.nextUrl.searchParams.get("markRead") === "true";

  if (shouldMarkRead) {
    markConversationRead(username);
  }

  const conversation = getConversation(username);
  return NextResponse.json(
    { ok: true, ...conversation },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { username?: string; text?: string; mediaId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const username = normalizeUsername(body.username);
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "Username tidak valid. Gunakan wildan atau betha." },
      { status: 400 }
    );
  }

  const text = (body.text ?? "").trim();
  const mediaId = typeof body.mediaId === "string" ? body.mediaId.trim() : undefined;

  if (!text && !mediaId) {
    return NextResponse.json(
      { ok: false, error: "Pesan atau media tidak boleh kosong." },
      { status: 400 }
    );
  }

  const message = addMessage({ from: username, text, mediaId });
  return NextResponse.json(
    { ok: true, message },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
