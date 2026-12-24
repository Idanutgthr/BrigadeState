import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import { normalizeUsername, saveMediaFile } from "@/lib/secondchat";

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (aman untuk batas body serverless Vercel)

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const ALLOWED_VIDEO_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

export async function POST(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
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

  const username = normalizeUsername(formData.get("username"));
  if (!username) {
    return NextResponse.json(
      { ok: false, error: "Username tidak valid." },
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
    return NextResponse.json(
      { ok: false, error: "File kosong." },
      { status: 400 }
    );
  }

  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: "Ukuran file maksimal 4 MB (batas serverless Vercel).",
      },
      { status: 413 }
    );
  }

  const mime = (file.type || "").toLowerCase();
  let mediaType: "image" | "video" | null = null;
  if (ALLOWED_IMAGE_TYPES.has(mime)) {
    mediaType = "image";
  } else if (ALLOWED_VIDEO_TYPES.has(mime)) {
    mediaType = "video";
  }

  if (!mediaType) {
    return NextResponse.json(
      {
        ok: false,
        error: "Format file tidak didukung. Gunakan JPG, PNG, WEBP, GIF, MP4, WEBM, atau MOV.",
      },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const meta = saveMediaFile({
    owner: username,
    buffer,
    mimeType: mime,
    fileName: file.name,
    mediaType,
  });

  return NextResponse.json(
    {
      ok: true,
      media: {
        ...meta,
        url: `/api/secondchat/media/${meta.id}`,
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
