import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";

function extractVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      !parsed.hostname.endsWith("tiktok.com")
    ) {
      return null;
    }
    const match = parsed.pathname.match(/\/video\/(\d+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function extractUsername(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.endsWith("tiktok.com")) {
      return null;
    }
    const match = parsed.pathname.match(/\/@([a-zA-Z0-9._]+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  if (!requireBrigadeAuth(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const targetUrl = (request.nextUrl.searchParams.get("url") ?? "").trim();
  if (!targetUrl) {
    return NextResponse.json(
      { ok: false, error: "URL TikTok wajib diisi." },
      { status: 400 }
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format URL tidak valid." },
      { status: 400 }
    );
  }

  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname.endsWith("tiktok.com")
  ) {
    return NextResponse.json(
      { ok: false, error: "Hanya mendukung link resmi tiktok.com." },
      { status: 400 }
    );
  }

  const videoId = extractVideoId(targetUrl);
  const username = extractUsername(targetUrl);

  try {
    const oembedEndpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(
      targetUrl
    )}`;
    const res = await fetch(oembedEndpoint, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          ok: true,
          videoId,
          username,
          title: null,
          authorName: username ? `@${username}` : null,
          thumbnailUrl: null,
          embedUrl: videoId
            ? `https://www.tiktok.com/embed/v2/${videoId}`
            : username
            ? `https://www.tiktok.com/embed/@${username}`
            : null,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
      embed_product_id?: string;
    };

    const resolvedVideoId = videoId ?? data.embed_product_id ?? null;
    const resolvedUsername =
      username ?? (data.author_url ? extractUsername(data.author_url) : null);

    return NextResponse.json(
      {
        ok: true,
        videoId: resolvedVideoId,
        username: resolvedUsername,
        title: data.title ?? null,
        authorName: data.author_name ?? (resolvedUsername ? `@${resolvedUsername}` : null),
        thumbnailUrl: data.thumbnail_url ?? null,
        embedUrl: resolvedVideoId
          ? `https://www.tiktok.com/embed/v2/${resolvedVideoId}`
          : resolvedUsername
          ? `https://www.tiktok.com/embed/@${resolvedUsername}`
          : null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: true,
        videoId,
        username,
        title: null,
        authorName: username ? `@${username}` : null,
        thumbnailUrl: null,
        embedUrl: videoId
          ? `https://www.tiktok.com/embed/v2/${videoId}`
          : username
          ? `https://www.tiktok.com/embed/@${username}`
          : null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
