import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  createStatus,
  deleteStatus,
  getAuthenticatedSecondChatUser,
  listActiveStatuses,
  markStatusViewed,
} from "@/lib/secondchat";

const MAX_STATUS_BYTES = 4 * 1024 * 1024;
const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export async function GET(request: NextRequest) {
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

  const statuses = await listActiveStatuses();
  return NextResponse.json(
    { ok: true, statuses },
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

  const contentType = request.headers.get("content-type") ?? "";
  let text = "";
  let bgColor = "#005c4b";
  let mediaBuffer: Buffer | undefined;
  let mediaMime: string | undefined;
  let mediaFileName: string | undefined;
  let mediaType: "image" | "video" | undefined;

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, error: "Format upload tidak valid." },
        { status: 400 }
      );
    }

    text = typeof formData.get("text") === "string" ? String(formData.get("text")) : "";
    if (typeof formData.get("bgColor") === "string") {
      bgColor = String(formData.get("bgColor"));
    }

    const file = formData.get("file");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_STATUS_BYTES) {
        return NextResponse.json(
          { ok: false, error: "Ukuran media status maksimal 4 MB." },
          { status: 413 }
        );
      }
      const mime = (file.type || "").toLowerCase();
      if (IMAGE_MIMES.has(mime)) {
        mediaType = "image";
      } else if (VIDEO_MIMES.has(mime)) {
        mediaType = "video";
      } else {
        return NextResponse.json(
          { ok: false, error: "Status hanya mendukung foto atau video." },
          { status: 400 }
        );
      }
      mediaBuffer = Buffer.from(await file.arrayBuffer());
      mediaMime = mime;
      mediaFileName = file.name;
    }
  } else {
    let body: { text?: string; bgColor?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
    }
    text = (body.text ?? "").trim();
    if (body.bgColor) bgColor = body.bgColor;
  }

  const result = await createStatus({
    username: me.username,
    text,
    bgColor,
    mediaBuffer,
    mediaMime,
    mediaFileName,
    mediaType,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, status: result.status },
    { status: 201, headers: { "Cache-Control": "no-store" } }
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

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  if (body.id) {
    await markStatusViewed(body.id, me.username);
  }

  return NextResponse.json(
    { ok: true },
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

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  if (!body.id) {
    return NextResponse.json({ ok: false, error: "ID status wajib." }, { status: 400 });
  }

  const result = await deleteStatus(body.id, me.username);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
