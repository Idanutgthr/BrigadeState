import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import { getMediaFile } from "@/lib/secondchat";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const entry = getMediaFile(id);
  if (!entry) {
    return NextResponse.json(
      { ok: false, error: "MEDIA_NOT_FOUND" },
      { status: 404 }
    );
  }

  const { meta, buffer } = entry;
  const total = buffer.length;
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
          "Content-Type": meta.mimeType,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunk.length),
          "Cache-Control": "private, max-age=3600",
        },
      });
    }
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": meta.mimeType,
      "Accept-Ranges": "bytes",
      "Content-Length": String(total),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
