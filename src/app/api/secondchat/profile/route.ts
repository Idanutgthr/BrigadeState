import { NextRequest, NextResponse } from "next/server";
import { requireBrigadeAuth } from "@/lib/openwa";
import {
  getAuthenticatedSecondChatUser,
  updateUserProfile,
} from "@/lib/secondchat";

const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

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

  const contentType = request.headers.get("content-type") ?? "";
  let displayName: string | undefined;
  let bio: string | undefined;
  let avatarBuffer: Buffer | undefined;
  let avatarMime: string | undefined;
  let avatarFileName: string | undefined;

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, error: "Format form tidak valid." },
        { status: 400 }
      );
    }

    const rawName = formData.get("displayName");
    const rawBio = formData.get("bio");
    if (typeof rawName === "string") displayName = rawName;
    if (typeof rawBio === "string") bio = rawBio;

    const file = formData.get("avatar");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_AVATAR_BYTES) {
        return NextResponse.json(
          { ok: false, error: "Ukuran foto profil maksimal 4 MB." },
          { status: 413 }
        );
      }
      const mime = (file.type || "").toLowerCase();
      if (!IMAGE_MIMES.has(mime)) {
        return NextResponse.json(
          {
            ok: false,
            error: "Format foto profil harus JPG, PNG, WEBP, atau GIF.",
          },
          { status: 400 }
        );
      }
      avatarBuffer = Buffer.from(await file.arrayBuffer());
      avatarMime = mime;
      avatarFileName = file.name;
    }
  } else {
    let body: { displayName?: string; bio?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
    }
    if (typeof body.displayName === "string") displayName = body.displayName;
    if (typeof body.bio === "string") bio = body.bio;
  }

  const result = await updateUserProfile({
    username: me.username,
    displayName,
    bio,
    avatarBuffer,
    avatarMime,
    avatarFileName,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, user: result.user },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
