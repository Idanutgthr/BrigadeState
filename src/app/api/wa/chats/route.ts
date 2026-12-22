import { NextRequest, NextResponse } from "next/server";
import {
  extractTimestampMs,
  isValidSessionId,
  OpenWAConfigError,
  openwaFetch,
  requireBrigadeAuth,
  unwrapArray,
} from "@/lib/openwa";

export interface NormalizedChat {
  id: string;
  name: string;
  isGroup: boolean;
  unreadCount: number;
  lastMessage: string;
  timestamp: number;
  fromMe?: boolean;
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const sessionId = (request.nextUrl.searchParams.get("sessionId") ?? "").trim();
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json(
      { ok: false, error: "INVALID_SESSION_ID" },
      { status: 400 }
    );
  }

  try {
    const res = await openwaFetch(`/api/sessions/${sessionId}/chats`);
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error, chats: [] },
        { status: res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawChats = unwrapArray<Record<string, unknown>>(res.data);
    const chats: NormalizedChat[] = rawChats
      .map((c) => {
        const id = String(c.id ?? c.chatId ?? c.jid ?? "");
        const lastMsgObj =
          c.lastMessage && typeof c.lastMessage === "object"
            ? (c.lastMessage as Record<string, unknown>)
            : null;

        const lastMessage =
          typeof c.lastMessage === "string"
            ? c.lastMessage
            : typeof lastMsgObj?.body === "string"
            ? lastMsgObj.body
            : typeof lastMsgObj?.text === "string"
            ? lastMsgObj.text
            : typeof lastMsgObj?.content === "string"
            ? lastMsgObj.content
            : typeof c.lastMessageText === "string"
            ? c.lastMessageText
            : "";

        const timestamp = extractTimestampMs(
          c.timestamp ?? lastMsgObj?.timestamp ?? c.updatedAt ?? c.lastMessageTime
        );

        const rawName = String(
          c.name ??
            c.pushName ??
            c.subject ??
            c.formattedTitle ??
            id.replace(/@(c\.us|g\.us|s\.whatsapp\.net|lid)$/, "")
        );

        return {
          id,
          name: rawName || id,
          isGroup: Boolean(c.isGroup) || id.endsWith("@g.us"),
          unreadCount: Number(c.unreadCount ?? 0) || 0,
          lastMessage,
          timestamp,
          fromMe: Boolean(lastMsgObj?.fromMe),
        };
      })
      .filter((c) => Boolean(c.id))
      .sort((a, b) => b.timestamp - a.timestamp);

    return NextResponse.json(
      { ok: true, chats },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof OpenWAConfigError) {
      return NextResponse.json(
        { ok: false, error: "OPENWA_NOT_CONFIGURED", chats: [] },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "OPENWA_ERROR", chats: [] },
      { status: 502 }
    );
  }
}
