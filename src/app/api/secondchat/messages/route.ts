import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import { sendPushNotificationToUser } from "@/lib/secondchat-push";
import {
  addEncryptedMessage,
  deleteMessage,
  editEncryptedMessage,
  getAuthenticatedSecondChatUser,
  getAuthenticatedSecondChatUsername,
  getSecondChatBundle,
  normalizeUsername,
} from "@/lib/secondchat";

export const preferredRegion = "sin1";

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  // Verify HMAC-signed SecondChat cookie locally (0 DB round trips!)
  const username = getAuthenticatedSecondChatUsername(request);
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  const peerParam = request.nextUrl.searchParams.get("peer");
  const shouldMarkRead =
    request.nextUrl.searchParams.get("markRead") === "1" ||
    request.nextUrl.searchParams.get("markRead") === "true";

  const peerUsername = peerParam ? normalizeUsername(peerParam) : null;
  if (peerParam && (!peerUsername || peerUsername === username)) {
    return NextResponse.json(
      { ok: false, error: "Pengguna tujuan tidak valid." },
      { status: 400 }
    );
  }

  // Single fast query bundle (replaces ~9 sequential round trips!)
  const bundle = await getSecondChatBundle({
    username,
    peerUsername,
    markRead: shouldMarkRead,
  });

  if (!bundle.me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  if (peerParam && !bundle.peer) {
    return NextResponse.json(
      { ok: false, error: "Pengguna tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    peerParam
      ? {
          ok: true,
          me: bundle.me,
          peer: bundle.peer,
          messages: bundle.messages,
          threads: bundle.threads,
        }
      : {
          ok: true,
          me: bundle.me,
          threads: bundle.threads,
        },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const me = await getAuthenticatedSecondChatUser(request);
  if (!me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  let body: { to?: string; text?: string; mediaId?: string; replyToId?: string };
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
  const replyToId = typeof body.replyToId === "string" ? body.replyToId.trim() : undefined;

  if (!text && !mediaId) {
    return NextResponse.json(
      { ok: false, error: "Pesan atau file tidak boleh kosong." },
      { status: 400 }
    );
  }

  const result = await addEncryptedMessage({
    from: me.username,
    to: toUsername,
    text,
    mediaId,
    replyToId,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400 }
    );
  }

  // Non-blocking background push notification (discreet: does not leak message text)
  void sendPushNotificationToUser({
    recipientUsername: toUsername,
    senderDisplayName: me.displayName,
    mediaType: result.message.mediaType,
  });

  return NextResponse.json(
    { ok: true, message: result.message },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const me = await getAuthenticatedSecondChatUser(request);
  if (!me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  let body: { id?: string; text?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const id = (body.id ?? "").trim();
  const text = (body.text ?? "").trim();
  if (!id || !text) {
    return NextResponse.json(
      { ok: false, error: "ID pesan dan teks baru wajib diisi." },
      { status: 400 }
    );
  }

  const result = await editEncryptedMessage({
    id,
    actor: me.username,
    newText: text,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, message: result.message },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const me = await getAuthenticatedSecondChatUser(request);
  if (!me) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  let body: { id?: string; scope?: "me" | "everyone" };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const id = (body.id ?? "").trim();
  const scope = body.scope === "everyone" ? "everyone" : "me";
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "ID pesan wajib diisi." },
      { status: 400 }
    );
  }

  const result = await deleteMessage({
    id,
    actor: me.username,
    scope,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      deletedForEveryone: result.deletedForEveryone,
      message: result.message,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
