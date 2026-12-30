import crypto from "crypto";
import fs from "fs";
import path from "path";
import { list, put } from "@vercel/blob";
import { NextRequest } from "next/server";
import {
  decryptBuffer,
  decryptText,
  deriveConversationKey,
  deriveMediaKey,
  encryptBuffer,
  encryptText,
  hashUserPin,
  SECONDCHAT_COOKIE_NAME,
  verifySecondChatSessionToken,
  verifyUserPin,
} from "@/lib/secondchat-crypto";

export interface SecondChatPublicUser {
  username: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  initials: string;
  createdAt: number;
}

interface StoredUser extends SecondChatPublicUser {
  pinHash: string;
}

export type MediaCategory = "image" | "video" | "file";

export interface SecondChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  timestamp: number;
  read: boolean;
  encrypted: true;
  mediaId?: string;
  mediaType?: MediaCategory;
  mediaMime?: string;
  mediaName?: string;
  mediaSize?: number;
}

interface StoredMessage {
  id: string;
  from: string;
  to: string;
  cipherText: string; // AES-256-GCM encrypted
  timestamp: number;
  read: boolean;
  mediaId?: string;
  mediaType?: MediaCategory;
  mediaMime?: string;
  encryptedMediaName?: string;
  mediaSize?: number;
}

interface MediaMeta {
  id: string;
  mimeType: string;
  encryptedFileName: string;
  mediaType: MediaCategory;
  size: number; // original plaintext byte length
  encryptedSize: number;
  createdAt: number;
  owner: string;
  recipient: string;
  blobUrl?: string;
}

interface StoreState {
  users: Record<string, StoredUser>;
  messages: StoredMessage[];
  media: Record<string, MediaMeta>;
}

export interface ChatThreadSummary {
  peer: SecondChatPublicUser;
  lastMessage: string;
  lastMediaType?: MediaCategory;
  lastFromMe: boolean;
  lastRead: boolean;
  lastTimestamp: number;
  unreadCount: number;
}

const USE_VERCEL_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const BLOB_STATE_PATH = "secondchat/store-v2.json";
const BLOB_MEDIA_PREFIX = "secondchat/media/";

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");

const DB_FILE = path.join(DATA_ROOT, "store-v2.json");
const MEDIA_DIR = path.join(DATA_ROOT, "media");

const AVATAR_PALETTE = [
  "#00a884",
  "#e17076",
  "#65aadd",
  "#a695e7",
  "#ee7aae",
  "#6ec9cb",
  "#faa774",
  "#7bc862",
];

const globalCache = globalThis as unknown as {
  __secondChatStoreV2?: StoreState;
  __secondChatStoreMtime?: number;
  __secondChatBlobUrl?: string;
  __secondChatLastWriteAt?: number;
  __secondChatEncBuffers?: Map<string, Buffer>;
};

const encryptedBuffers =
  globalCache.__secondChatEncBuffers ?? new Map<string, Buffer>();
globalCache.__secondChatEncBuffers = encryptedBuffers;

export function getStorageMode(): "vercel-blob" | "local" {
  return USE_VERCEL_BLOB ? "vercel-blob" : "local";
}

function ensureDirs() {
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  } catch {
    // Graceful fallback to memory-only
  }
}

export function normalizeUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,24}$/.test(cleaned)) return null;
  return cleaned;
}

export function getInitials(displayName: string): string {
  const clean = displayName.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function toPublicUser(user: StoredUser): SecondChatPublicUser {
  return {
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarColor: user.avatarColor,
    initials: user.initials,
    createdAt: user.createdAt,
  };
}

function pickAvatarColor(username: string): string {
  let sum = 0;
  for (let i = 0; i < username.length; i += 1) {
    sum += username.charCodeAt(i);
  }
  return AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
}

function createInitialState(): StoreState {
  const now = Date.now();
  return {
    users: {
      wildan: {
        username: "wildan",
        displayName: "Wildan",
        bio: "Brigade State",
        avatarColor: "#00a884",
        initials: "W",
        createdAt: now - 1000 * 60 * 60,
        pinHash: hashUserPin("070907"),
      },
      betha: {
        username: "betha",
        displayName: "Betha",
        bio: "Brigade State",
        avatarColor: "#e17076",
        initials: "B",
        createdAt: now - 1000 * 60 * 50,
        pinHash: hashUserPin("070604"),
      },
    },
    messages: [],
    media: {},
  };
}

async function loadStateAsync(): Promise<StoreState> {
  if (USE_VERCEL_BLOB) {
    try {
      let targetUrl = globalCache.__secondChatBlobUrl;
      if (!targetUrl) {
        const { blobs } = await list({ prefix: BLOB_STATE_PATH, limit: 1 });
        const stateBlob = blobs.find((b) => b.pathname === BLOB_STATE_PATH);
        if (stateBlob?.url) {
          targetUrl = stateBlob.url;
          globalCache.__secondChatBlobUrl = targetUrl;
        }
      }

      if (targetUrl) {
        const res = await fetch(`${targetUrl}?v=${Date.now()}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const parsed = (await res.json()) as StoreState;
          if (parsed.users && Array.isArray(parsed.messages) && parsed.media) {
            const cached = globalCache.__secondChatStoreV2;
            const recentlyWrote =
              cached &&
              typeof globalCache.__secondChatLastWriteAt === "number" &&
              Date.now() - globalCache.__secondChatLastWriteAt < 15_000;

            // Prevent Vercel Blob CDN eventual-consistency lag from reverting a just-written message/user
            if (recentlyWrote && cached) {
              const mergedUsers = { ...parsed.users, ...cached.users };
              const msgMap = new Map<string, StoredMessage>();
              for (const m of parsed.messages) msgMap.set(m.id, m);
              for (const m of cached.messages) {
                const prev = msgMap.get(m.id);
                if (!prev || (m.read && !prev.read)) {
                  msgMap.set(m.id, m);
                }
              }
              const mergedMedia = { ...parsed.media, ...cached.media };
              const merged: StoreState = {
                users: mergedUsers,
                messages: Array.from(msgMap.values()).sort(
                  (a, b) => a.timestamp - b.timestamp
                ),
                media: mergedMedia,
              };
              globalCache.__secondChatStoreV2 = merged;
              return merged;
            }

            globalCache.__secondChatStoreV2 = parsed;
            return parsed;
          }
        }
      }
    } catch (err) {
      console.error("[SecondChat Blob] Failed to load state:", err);
      if (globalCache.__secondChatStoreV2) {
        return globalCache.__secondChatStoreV2;
      }
    }

    if (globalCache.__secondChatStoreV2) {
      return globalCache.__secondChatStoreV2;
    }

    const fresh = createInitialState();
    await saveStateAsync(fresh);
    return fresh;
  }

  // Local disk storage with mtime check
  ensureDirs();
  try {
    if (fs.existsSync(DB_FILE)) {
      const stat = fs.statSync(DB_FILE);
      if (
        globalCache.__secondChatStoreV2 &&
        globalCache.__secondChatStoreMtime === stat.mtimeMs
      ) {
        return globalCache.__secondChatStoreV2;
      }

      const raw = fs.readFileSync(DB_FILE, "utf8");
      const parsed = JSON.parse(raw) as StoreState;
      if (parsed.users && Array.isArray(parsed.messages) && parsed.media) {
        globalCache.__secondChatStoreV2 = parsed;
        globalCache.__secondChatStoreMtime = stat.mtimeMs;
        return parsed;
      }
    }
  } catch {
    if (globalCache.__secondChatStoreV2) {
      return globalCache.__secondChatStoreV2;
    }
  }

  if (globalCache.__secondChatStoreV2) {
    return globalCache.__secondChatStoreV2;
  }

  const fresh = createInitialState();
  await saveStateAsync(fresh);
  return fresh;
}

async function saveStateAsync(state: StoreState): Promise<void> {
  globalCache.__secondChatStoreV2 = state;
  globalCache.__secondChatLastWriteAt = Date.now();

  if (USE_VERCEL_BLOB) {
    const uploaded = await put(BLOB_STATE_PATH, JSON.stringify(state), {
      access: "public",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
    });
    globalCache.__secondChatBlobUrl = uploaded.url;
    return;
  }

  try {
    ensureDirs();
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, DB_FILE);
    const stat = fs.statSync(DB_FILE);
    globalCache.__secondChatStoreMtime = stat.mtimeMs;
  } catch {
    // Keep in-memory state if disk write fails
  }
}

export async function getAuthenticatedSecondChatUser(
  request: NextRequest
): Promise<SecondChatPublicUser | null> {
  const token = request.cookies.get(SECONDCHAT_COOKIE_NAME)?.value;
  const username = verifySecondChatSessionToken(token);
  if (!username) return null;
  const state = await loadStateAsync();
  const user = state.users[username];
  return user ? toPublicUser(user) : null;
}

export async function listPublicUsers(): Promise<SecondChatPublicUser[]> {
  const state = await loadStateAsync();
  return Object.values(state.users)
    .map(toPublicUser)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function verifyUserLogin(
  rawUsername: string,
  pin: string
): Promise<SecondChatPublicUser | null> {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const state = await loadStateAsync();
  const user = state.users[username];
  if (!user) return null;
  if (!verifyUserPin(pin, user.pinHash)) return null;
  return toPublicUser(user);
}

export async function createSecondChatUser(input: {
  username: string;
  displayName: string;
  pin: string;
  bio?: string;
}): Promise<
  { ok: true; user: SecondChatPublicUser } | { ok: false; error: string }
> {
  const username = normalizeUsername(input.username);
  if (!username) {
    return {
      ok: false,
      error:
        "Username hanya boleh huruf kecil, angka, titik, garis bawah/strip (2–24 karakter).",
    };
  }
  if (!/^\d{6}$/.test(input.pin)) {
    return { ok: false, error: "PIN user wajib 6 digit angka." };
  }

  const displayName = input.displayName.trim().slice(0, 40) || username;
  const bio =
    (input.bio ?? "Brigade State").trim().slice(0, 80) || "Brigade State";

  const state = await loadStateAsync();
  if (state.users[username]) {
    return { ok: false, error: `Username "${username}" sudah terdaftar.` };
  }

  const user: StoredUser = {
    username,
    displayName,
    bio,
    avatarColor: pickAvatarColor(username),
    initials: getInitials(displayName),
    createdAt: Date.now(),
    pinHash: hashUserPin(input.pin),
  };

  state.users[username] = user;
  await saveStateAsync(state);
  return { ok: true, user: toPublicUser(user) };
}

function decryptStoredMessage(msg: StoredMessage): SecondChatMessage {
  const key = deriveConversationKey(msg.from, msg.to);
  return {
    id: msg.id,
    from: msg.from,
    to: msg.to,
    text: decryptText(msg.cipherText, key),
    timestamp: msg.timestamp,
    read: msg.read,
    encrypted: true,
    mediaId: msg.mediaId,
    mediaType: msg.mediaType,
    mediaMime: msg.mediaMime,
    mediaName: msg.encryptedMediaName
      ? decryptText(msg.encryptedMediaName, key)
      : undefined,
    mediaSize: msg.mediaSize,
  };
}

export async function getChatThreads(
  username: string
): Promise<ChatThreadSummary[]> {
  const state = await loadStateAsync();
  const threadMap = new Map<
    string,
    { latest: StoredMessage; unreadCount: number }
  >();

  for (const msg of state.messages) {
    if (msg.from !== username && msg.to !== username) continue;
    const peerName = msg.from === username ? msg.to : msg.from;
    const existing = threadMap.get(peerName);
    const isUnreadIncoming = msg.to === username && !msg.read;

    if (!existing) {
      threadMap.set(peerName, {
        latest: msg,
        unreadCount: isUnreadIncoming ? 1 : 0,
      });
    } else {
      if (msg.timestamp >= existing.latest.timestamp) {
        existing.latest = msg;
      }
      if (isUnreadIncoming) {
        existing.unreadCount += 1;
      }
    }
  }

  const summaries: ChatThreadSummary[] = [];
  for (const [peerName, entry] of threadMap.entries()) {
    const peerUser = state.users[peerName];
    if (!peerUser) continue;
    const decrypted = decryptStoredMessage(entry.latest);
    summaries.push({
      peer: toPublicUser(peerUser),
      lastMessage: decrypted.text,
      lastMediaType: decrypted.mediaType,
      lastFromMe: decrypted.from === username,
      lastRead: decrypted.read,
      lastTimestamp: decrypted.timestamp,
      unreadCount: entry.unreadCount,
    });
  }

  return summaries.sort((a, b) => b.lastTimestamp - a.lastTimestamp);
}

export async function getConversationWithPeer(
  meUsername: string,
  peerUsername: string
): Promise<{
  messages: SecondChatMessage[];
  peer: SecondChatPublicUser | null;
}> {
  const state = await loadStateAsync();
  const peerUser = state.users[peerUsername];
  if (!peerUser) {
    return { messages: [], peer: null };
  }

  const messages = state.messages
    .filter(
      (m) =>
        (m.from === meUsername && m.to === peerUsername) ||
        (m.from === peerUsername && m.to === meUsername)
    )
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(decryptStoredMessage);

  return { messages, peer: toPublicUser(peerUser) };
}

export async function markThreadRead(
  reader: string,
  peer: string
): Promise<void> {
  const state = await loadStateAsync();
  let changed = false;
  for (const msg of state.messages) {
    if (msg.to === reader && msg.from === peer && !msg.read) {
      msg.read = true;
      changed = true;
    }
  }
  if (changed) {
    await saveStateAsync(state);
  }
}

export async function addEncryptedMessage(input: {
  from: string;
  to: string;
  text: string;
  mediaId?: string;
}): Promise<
  { ok: true; message: SecondChatMessage } | { ok: false; error: string }
> {
  const state = await loadStateAsync();
  if (!state.users[input.from] || !state.users[input.to]) {
    return { ok: false, error: "Pengguna tidak ditemukan." };
  }

  const key = deriveConversationKey(input.from, input.to);
  const cleanText = input.text.trim().slice(0, 4096);

  const stored: StoredMessage = {
    id: crypto.randomUUID(),
    from: input.from,
    to: input.to,
    cipherText: encryptText(cleanText, key),
    timestamp: Date.now(),
    read: false,
  };

  if (input.mediaId) {
    const meta = state.media[input.mediaId];
    if (!meta || (meta.owner !== input.from && meta.recipient !== input.from)) {
      return {
        ok: false,
        error: "Lampiran media tidak ditemukan atau belum tersinkronisasi. Silakan kirim ulang.",
      };
    }
    const plainFileName = decryptText(
      meta.encryptedFileName,
      deriveMediaKey(meta.id)
    );
    stored.mediaId = meta.id;
    stored.mediaType = meta.mediaType;
    stored.mediaMime = meta.mimeType;
    stored.encryptedMediaName = encryptText(plainFileName, key);
    stored.mediaSize = meta.size;
  }

  state.messages.push(stored);
  if (state.messages.length > 1000) {
    state.messages = state.messages.slice(-1000);
  }
  await saveStateAsync(state);

  return { ok: true, message: decryptStoredMessage(stored) };
}

export async function saveEncryptedMediaAndMessage(input: {
  owner: string;
  recipient: string;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
  caption?: string;
}): Promise<
  | {
      ok: true;
      media: { id: string; mediaType: MediaCategory; fileName: string; size: number };
      message: SecondChatMessage;
    }
  | { ok: false; error: string }
> {
  const state = await loadStateAsync();
  if (!state.users[input.owner] || !state.users[input.recipient]) {
    return { ok: false, error: "Pengguna tidak ditemukan." };
  }

  const id = crypto.randomUUID();
  const safeName =
    input.fileName
      .replace(/[^a-zA-Z0-9._-\s]/g, "_")
      .trim()
      .slice(0, 96) || input.mediaType;

  const mediaKey = deriveMediaKey(id);
  const encryptedPayload = encryptBuffer(input.buffer, mediaKey);

  let blobUrl: string | undefined;
  if (USE_VERCEL_BLOB) {
    const uploaded = await put(
      `${BLOB_MEDIA_PREFIX}${id}.enc`,
      encryptedPayload,
      {
        access: "public",
        contentType: "application/octet-stream",
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60 * 60 * 24 * 30,
      }
    );
    blobUrl = uploaded.url;
  } else {
    try {
      ensureDirs();
      fs.writeFileSync(path.join(MEDIA_DIR, `${id}.enc`), encryptedPayload);
    } catch {
      // Keep encrypted bytes in memory
    }
  }

  encryptedBuffers.set(id, encryptedPayload);

  const meta: MediaMeta = {
    id,
    mimeType: input.mimeType,
    encryptedFileName: encryptText(safeName, mediaKey),
    mediaType: input.mediaType,
    size: input.buffer.length,
    encryptedSize: encryptedPayload.length,
    createdAt: Date.now(),
    owner: input.owner,
    recipient: input.recipient,
    blobUrl,
  };

  state.media[id] = meta;

  const convKey = deriveConversationKey(input.owner, input.recipient);
  const cleanCaption = (input.caption ?? "").trim().slice(0, 4096);

  const storedMsg: StoredMessage = {
    id: crypto.randomUUID(),
    from: input.owner,
    to: input.recipient,
    cipherText: encryptText(cleanCaption, convKey),
    timestamp: Date.now(),
    read: false,
    mediaId: meta.id,
    mediaType: meta.mediaType,
    mediaMime: meta.mimeType,
    encryptedMediaName: encryptText(safeName, convKey),
    mediaSize: meta.size,
  };

  state.messages.push(storedMsg);
  if (state.messages.length > 1000) {
    state.messages = state.messages.slice(-1000);
  }

  // Single atomic save so media metadata & message are ALWAYS committed together
  await saveStateAsync(state);

  return {
    ok: true,
    media: {
      id,
      mediaType: meta.mediaType,
      fileName: safeName,
      size: meta.size,
    },
    message: decryptStoredMessage(storedMsg),
  };
}

export async function saveEncryptedMedia(input: {
  owner: string;
  recipient: string;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
}): Promise<{ id: string; mediaType: MediaCategory; fileName: string; size: number }> {
  const state = await loadStateAsync();
  const id = crypto.randomUUID();
  const safeName =
    input.fileName
      .replace(/[^a-zA-Z0-9._-\s]/g, "_")
      .trim()
      .slice(0, 96) || input.mediaType;

  const mediaKey = deriveMediaKey(id);
  const encryptedPayload = encryptBuffer(input.buffer, mediaKey);

  let blobUrl: string | undefined;
  if (USE_VERCEL_BLOB) {
    const uploaded = await put(
      `${BLOB_MEDIA_PREFIX}${id}.enc`,
      encryptedPayload,
      {
        access: "public",
        contentType: "application/octet-stream",
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60 * 60 * 24 * 30,
      }
    );
    blobUrl = uploaded.url;
  } else {
    try {
      ensureDirs();
      fs.writeFileSync(path.join(MEDIA_DIR, `${id}.enc`), encryptedPayload);
    } catch {
      // Keep encrypted bytes in memory
    }
  }

  encryptedBuffers.set(id, encryptedPayload);

  const meta: MediaMeta = {
    id,
    mimeType: input.mimeType,
    encryptedFileName: encryptText(safeName, mediaKey),
    mediaType: input.mediaType,
    size: input.buffer.length,
    encryptedSize: encryptedPayload.length,
    createdAt: Date.now(),
    owner: input.owner,
    recipient: input.recipient,
    blobUrl,
  };

  state.media[id] = meta;
  await saveStateAsync(state);

  return {
    id,
    mediaType: meta.mediaType,
    fileName: safeName,
    size: meta.size,
  };
}

export async function getDecryptedMediaForUser(
  id: string,
  requester: string
): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
} | null> {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const state = await loadStateAsync();
  const meta = state.media[id];
  if (!meta) return null;

  // Only sender or recipient can decrypt and read this media
  if (meta.owner !== requester && meta.recipient !== requester) {
    return null;
  }

  let encBuffer = encryptedBuffers.get(id);
  if (!encBuffer) {
    if (USE_VERCEL_BLOB && meta.blobUrl) {
      try {
        const res = await fetch(meta.blobUrl, { cache: "no-store" });
        if (res.ok) {
          encBuffer = Buffer.from(await res.arrayBuffer());
          encryptedBuffers.set(id, encBuffer);
        }
      } catch {
        return null;
      }
    } else {
      try {
        const filePath = path.join(MEDIA_DIR, `${id}.enc`);
        if (fs.existsSync(filePath)) {
          encBuffer = fs.readFileSync(filePath);
          encryptedBuffers.set(id, encBuffer);
        }
      } catch {
        return null;
      }
    }
  }
  if (!encBuffer) return null;

  const mediaKey = deriveMediaKey(id);
  try {
    const plainBuffer = decryptBuffer(encBuffer, mediaKey);
    const fileName = decryptText(meta.encryptedFileName, mediaKey);
    return {
      buffer: plainBuffer,
      mimeType: meta.mimeType,
      fileName,
      mediaType: meta.mediaType,
    };
  } catch {
    return null;
  }
}
