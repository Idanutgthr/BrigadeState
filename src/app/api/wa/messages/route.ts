import { NextRequest, NextResponse } from "next/server";
import {
  extractTimestampMs,
  isValidSessionId,
  normalizeChatId,
  OpenWAConfigError,
  openwaFetch,
  requireBrigadeAuth,
  unwrapArray,
} from "@/lib/openwa";

export interface NormalizedMessage {
  id: string;
  chatId: string;
  body: string;
  fromMe: boolean;
  timestamp: number;
  senderName?: string;
  ack?: number;
  type?: string;
}

function mapMessages(
  rawList: Record<string, unknown>[],
  fallbackChatId: string
): NormalizedMessage[] {
  return rawList
    .map((m, idx) => {
      const id = String(m.id ?? m.messageId ?? m._id ?? `${fallbackChatId}-${idx}`);
      const body = String(m.body ?? m.text ?? m.content ?? m.caption ?? "");
      const fromMe = Boolean(m.fromMe ?? m.isFromMe ?? m.direction === "outbound");
      const timestamp = extractTimestampMs(
        m.timestamp ?? m.createdAt ?? m.sentAt ?? Date.now()
      );
      const senderName =
        typeof m.senderName === "string"
          ? m.senderName
          : typeof m.pushName === "string"
          ? m.pushName
          : typeof m.notifyName === "string"
          ? m.notifyName
          : undefined;

      return {
        id,
        chatId: String(m.chatId ?? fallbackChatId),
        body,
        fromMe,
        timestamp,
        senderName,
        ack: typeof m.ack === "number" ? m.ack : undefined,
        type: typeof m.type === "string" ? m.type : "chat",
      };
    })
    .filter((m) => m.body.length > 0 || (m.type && m.type !== "chat"))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const sessionId = (request.nextUrl.searchParams.get("sessionId") ?? "").trim();
  const rawChatId = (request.nextUrl.searchParams.get("chatId") ?? "").trim();
  const limitRaw = Number(request.nextUrl.searchParams.get("limit") ?? "60");
  const limit = Math.min(100, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 60));

  if (!isValidSessionId(sessionId)) {
    return NextResponse.json(
      { ok: false, error: "INVALID_SESSION_ID" },
      { status: 400 }
    );
  }

  const chatId = normalizeChatId(rawChatId);
  if (!chatId) {
    return NextResponse.json({ ok: false, error: "INVALID_CHAT_ID" }, { status: 400 });
  }

  try {
    // 1. Standard local OpenWA message store
    const encodedChat = encodeURIComponent(chatId);
    const primary = await openwaFetch(
      `/api/sessions/${sessionId}/messages?chatId=${encodedChat}&limit=${limit}`
    );

    let messages = primary.ok
      ? mapMessages(unwrapArray<Record<string, unknown>>(primary.data), chatId)
      : [];

    // 2. Fallback to live history endpoint if local store is empty
    if (messages.length === 0) {
      const historyRes = await openwaFetch(
        `/api/sessions/${sessionId}/messages/${encodedChat}/history`
      );
      if (historyRes.ok) {
        messages = mapMessages(
          unwrapArray<Record<string, unknown>>(historyRes.data),
          chatId
        );
      }
    }

    return NextResponse.json(
      { ok: true, chatId, messages },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof OpenWAConfigError) {
      return NextResponse.json(
        { ok: false, error: "OPENWA_NOT_CONFIGURED", messages: [] },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "OPENWA_ERROR", messages: [] },
      { status: 502 }
    );
  }
}

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { sessionId?: string; chatId?: string; text?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const sessionId = (body.sessionId ?? "").trim();
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json(
      { ok: false, error: "INVALID_SESSION_ID" },
      { status: 400 }
    );
  }

  const chatId = normalizeChatId(body.chatId ?? "");
  if (!chatId) {
    return NextResponse.json(
      { ok: false, error: "Nomor atau ID chat tidak valid." },
      { status: 400 }
    );
  }

  const text = (body.text ?? "").trim();
  if (!text || text.length > 4096) {
    return NextResponse.json(
      { ok: false, error: "Pesan harus berisi 1–4096 karakter." },
      { status: 400 }
    );
  }

  try {
    const res = await openwaFetch<Record<string, unknown>>(
      `/api/sessions/${sessionId}/messages/send-text`,
      {
        method: "POST",
        body: JSON.stringify({ chatId, text }),
      }
    );

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error ?? "Gagal mengirim pesan." },
        { status: res.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Best-effort mark chat as read
    void openwaFetch(`/api/sessions/${sessionId}/chats/read`, {
      method: "POST",
      body: JSON.stringify({ chatId }),
    }).catch(() => undefined);

    return NextResponse.json(
      {
        ok: true,
        message: {
          id: String(res.data?.id ?? res.data?.messageId ?? `local-${Date.now()}`),
          chatId,
          body: text,
          fromMe: true,
          timestamp: Date.now(),
          ack: 1,
        } satisfies NormalizedMessage,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof OpenWAConfigError) {
      return NextResponse.json(
        { ok: false, error: "OPENWA_NOT_CONFIGURED" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "Gagal menghubungi OpenWA." },
      { status: 502 }
    );
  }
}
