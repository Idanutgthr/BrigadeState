import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import { sendPushNotificationToUser } from "@/lib/secondchat-push";
import {
  getAuthenticatedSecondChatUser,
  normalizeUsername,
  saveEncryptedMediaAndMessage,
  type MediaCategory,
} from "@/lib/secondchat";

export const preferredRegion = "sin1";

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (batas serverless Vercel)

const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const VIDEO_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

const AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/aac",
  "audio/x-m4a",
  "audio/m4a",
]);

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "text/plain",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format upload tidak valid." },
      { status: 400 }
    );
  }

  const recipient = normalizeUsername(formData.get("to"));
  if (!recipient || recipient === me.username) {
    return NextResponse.json(
      { ok: false, error: "Penerima file tidak valid." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "File tidak ditemukan." },
      { status: 400 }
    );
  }

  if (file.size <= 0) {
    return NextResponse.json({ ok: false, error: "File kosong." }, { status: 400 });
  }

  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Ukuran file maksimal 4 MB." },
      { status: 413 }
    );
  }

  const rawMime = (file.type || "application/octet-stream")
    .split(";")[0]
    .trim()
    .toLowerCase();
  let mediaType: MediaCategory | null = null;
  if (IMAGE_MIMES.has(rawMime)) {
    mediaType = "image";
  } else if (VIDEO_MIMES.has(rawMime)) {
    mediaType = "video";
  } else if (AUDIO_MIMES.has(rawMime) || /\.(webm|m4a|mp3|ogg|wav|aac)$/i.test(file.name)) {
    mediaType = "audio";
  } else if (ALLOWED_DOC_MIMES.has(rawMime)) {
    mediaType = "file";
  } else if (/\.(pdf|txt|doc|docx|xls|xlsx|ppt|pptx|zip)$/i.test(file.name)) {
    mediaType = "file";
  }

  if (!mediaType) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Format tidak didukung. Gunakan gambar (JPG/PNG/WEBP/GIF), video (MP4/WEBM/MOV), atau dokumen (PDF/DOCX/XLSX/PPTX/TXT/ZIP).",
      },
      { status: 400 }
    );
  }

  const caption =
    typeof formData.get("text") === "string"
      ? String(formData.get("text"))
      : "";
  const replyToId =
    typeof formData.get("replyToId") === "string"
      ? String(formData.get("replyToId")).trim() || undefined
      : undefined;

  const buffer = Buffer.from(await file.arrayBuffer());
  const saved = await saveEncryptedMediaAndMessage({
    owner: me.username,
    recipient,
    buffer,
    mimeType: rawMime,
    fileName: file.name,
    mediaType,
    caption,
    replyToId,
  });

  if (!saved.ok) {
    return NextResponse.json(
      { ok: false, error: saved.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Non-blocking background push notification
  void sendPushNotificationToUser({
    recipientUsername: recipient,
    senderDisplayName: me.displayName,
    mediaType: saved.media.mediaType,
  });

  return NextResponse.json(
    {
      ok: true,
      media: {
        ...saved.media,
        encrypted: true,
        url: `/api/secondchat/media/${saved.media.id}`,
      },
      message: saved.message,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
