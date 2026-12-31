import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  getAuthenticatedSecondChatUser,
  getAuthenticatedSecondChatUsername,
  normalizeUsername,
} from "@/lib/secondchat";
import {
  createCallRecord,
  getCallById,
  getIncomingRingingCall,
  updateCallRecord,
  type CallMode,
} from "@/lib/secondchat-calls";
import { sendPushNotificationToUser } from "@/lib/secondchat-push";

export const preferredRegion = "sin1";

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const username = getAuthenticatedSecondChatUsername(request);
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  const callId = request.nextUrl.searchParams.get("callId");
  if (callId) {
    const call = await getCallById(callId);
    if (!call || (call.caller !== username && call.callee !== username)) {
      return NextResponse.json(
        { ok: false, error: "CALL_NOT_FOUND" },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { ok: true, call },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const incoming = await getIncomingRingingCall(username);
  return NextResponse.json(
    { ok: true, incoming },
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

  let body: {
    to?: string;
    mode?: CallMode;
    offer?: RTCSessionDescriptionInit;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const to = normalizeUsername(body.to);
  if (!to || to === me.username || !body.offer) {
    return NextResponse.json(
      { ok: false, error: "Parameter panggilan tidak valid." },
      { status: 400 }
    );
  }

  const mode: CallMode = body.mode === "video" ? "video" : "audio";
  const result = await createCallRecord({
    caller: me.username,
    callee: to,
    mode,
    offer: body.offer,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 500 }
    );
  }

  // Send discreet incoming call push notification
  void sendPushNotificationToUser({
    recipientUsername: to,
    senderDisplayName: me.displayName,
    customBody:
      mode === "video" ? "Panggilan video masuk" : "Panggilan suara masuk",
    tag: `sc-call-${result.call.id}`,
  });

  return NextResponse.json(
    { ok: true, call: result.call },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const username = getAuthenticatedSecondChatUsername(request);
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "SECONDCHAT_LOGIN_REQUIRED" },
      { status: 401 }
    );
  }

  let body: {
    id?: string;
    action?: "accept" | "reject" | "end" | "ice";
    answer?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
    candidates?: RTCIceCandidateInit[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  if (!body.id || !body.action) {
    return NextResponse.json(
      { ok: false, error: "ID dan aksi panggilan wajib diisi." },
      { status: 400 }
    );
  }

  const result = await updateCallRecord({
    id: body.id,
    actor: username,
    action: body.action,
    answer: body.answer,
    candidate: body.candidate,
    candidates: body.candidates,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400 }
    );
  }

  return NextResponse.json(
    { ok: true, call: result.call },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
