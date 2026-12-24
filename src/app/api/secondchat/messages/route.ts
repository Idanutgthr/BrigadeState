import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  addEncryptedMessage,
  getAuthenticatedSecondChatUser,
  getChatThreads,
  getConversationWithPeer,
  markThreadRead,
  normalizeUsername,
} from "@/lib/secondchat";

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const me = getAuthenticatedSecondChatUser(request);
  if (!me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  const peerParam = request.nextUrl.searchParams.get("peer");
  const shouldMarkRead =
    request.nextUrl.searchParams.get("markRead") === "1" ||
    request.nextUrl.searchParams.get("markRead") === "true";

  const threads = getChatThreads(me.username);

  if (!peerParam) {
    return NextResponse.json(
      { ok: true, me, threads },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const peerUsername = normalizeUsername(peerParam);
  if (!peerUsername || peerUsername === me.username) {
    return NextResponse.json(
      { ok: false, error: "Pengguna tujuan tidak valid." },
      { status: 400 }
    );
  }

  if (shouldMarkRead) {
    markThreadRead(me.username, peerUsername);
  }

  const conversation = getConversationWithPeer(me.username, peerUsername);
  if (!conversation.peer) {
    return NextResponse.json(
      { ok: false, error: "Pengguna tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      me,
      peer: conversation.peer,
      messages: conversation.messages,
      threads: getChatThreads(me.username),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const me = getAuthenticatedSecondChatUser(request);
  if (!me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  let body: { to?: string; text?: string; mediaId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const toUsername = normalizeUsername(body.to);
  if (!toUsername || toUsername === me.username) {
    return NextResponse.json(
      { ok: false, error: "Penerima tidak valid." },
      { status: 400 }
    );
  }

  const text = (body.text ?? "").trim();
  const mediaId = typeof body.mediaId === "string" ? body.mediaId.trim() : undefined;

  if (!text && !mediaId) {
    return NextResponse.json(
      { ok: false, error: "Pesan atau file tidak boleh kosong." },
      { status: 400 }
    );
  }

  const result = addEncryptedMessage({
    from: me.username,
    to: toUsername,
    text,
    mediaId,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400 }
    );
  }

  return NextResponse.json(
    { ok: true, message: result.message },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
