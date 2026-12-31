import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  getAuthenticatedSecondChatUser,
  getDecryptedMediaForUser,
} from "@/lib/secondchat";

export const preferredRegion = "sin1";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  const entry = await getDecryptedMediaForUser(id, me.username);
  if (!entry) {
    return NextResponse.json(
      { ok: false, error: "MEDIA_NOT_FOUND" },
      { status: 404 }
    );
  }

  const { buffer, mimeType, fileName, mediaType } = entry;
  const total = buffer.length;
  const safeDownloadName = fileName.replace(/["\\\r\n]/g, "_");
  const baseHeaders: Record<string, string> = {
    "Content-Type": mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=86400, immutable",
    "X-Content-Type-Options": "nosniff",
  };

  if (mediaType === "file") {
    baseHeaders["Content-Disposition"] = `attachment; filename="${safeDownloadName}"`;
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const [startRaw, endRaw] = rangeHeader.replace("bytes=", "").split("-");
    const start = Number.parseInt(startRaw, 10);
    const end = endRaw ? Number.parseInt(endRaw, 10) : total - 1;

    if (
      !Number.isNaN(start) &&
      !Number.isNaN(end) &&
      start >= 0 &&
      end < total &&
      start <= end
    ) {
      const chunk = buffer.subarray(start, end + 1);
      return new NextResponse(new Uint8Array(chunk), {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(chunk.length),
        },
      });
    }
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(total),
    },
  });
}
