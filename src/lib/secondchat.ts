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
  avatarMediaId?: string;
  createdAt: number;
}

interface StoredUser extends SecondChatPublicUser {
  pinHash: string;
}

export type MediaCategory = "image" | "video" | "audio" | "file";

export interface ReplyPreview {
  id: string;
  from: string;
  text: string;
  mediaType?: MediaCategory;
}

export interface SecondChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  timestamp: number;
  read: boolean;
  encrypted: true;
  edited?: boolean;
  deletedForEveryone?: boolean;
  replyTo?: ReplyPreview;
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
  edited?: boolean;
  deletedFor?: string[];
  deletedForEveryone?: boolean;
  replyToId?: string;
  replyToFrom?: string;
  encryptedReplyText?: string;
  replyToMediaType?: MediaCategory;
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
  isShared?: boolean; // true for profile avatars & 24h statuses
  blobUrl?: string;
}

export interface SecondChatStatus {
  id: string;
  username: string;
  text: string;
  bgColor?: string;
  mediaId?: string;
  mediaType?: "image" | "video";
  mediaMime?: string;
  createdAt: number;
  expiresAt: number;
  viewedBy: string[];
  user?: SecondChatPublicUser;
}

interface StoredStatus {
  id: string;
  username: string;
  cipherText: string;
  bgColor?: string;
  mediaId?: string;
  mediaType?: "image" | "video";
  mediaMime?: string;
  createdAt: number;
  expiresAt: number;
  viewedBy: string[];
}

interface StoreState {
  users: Record<string, StoredUser>;
  messages: StoredMessage[];
  media: Record<string, MediaMeta>;
  statuses?: StoredStatus[];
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
    avatarMediaId: user.avatarMediaId,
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
    statuses: [],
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
  if (msg.deletedForEveryone) {
    return {
      id: msg.id,
      from: msg.from,
      to: msg.to,
      text: "",
      timestamp: msg.timestamp,
      read: msg.read,
      encrypted: true,
      deletedForEveryone: true,
    };
  }
  const key = deriveConversationKey(msg.from, msg.to);
  const replyTo: ReplyPreview | undefined =
    msg.replyToId && msg.replyToFrom
      ? {
          id: msg.replyToId,
          from: msg.replyToFrom,
          text: msg.encryptedReplyText
            ? decryptText(msg.encryptedReplyText, key)
            : "",
          mediaType: msg.replyToMediaType,
        }
      : undefined;

  return {
    id: msg.id,
    from: msg.from,
    to: msg.to,
    text: decryptText(msg.cipherText, key),
    timestamp: msg.timestamp,
    read: msg.read,
    encrypted: true,
    edited: msg.edited,
    deletedForEveryone: false,
    replyTo,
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
    if (msg.deletedFor?.includes(username)) continue;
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
        ((m.from === meUsername && m.to === peerUsername) ||
          (m.from === peerUsername && m.to === meUsername)) &&
        !m.deletedFor?.includes(meUsername)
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

function buildReplyFields(
  state: StoreState,
  replyToId: string | undefined,
  convKey: Buffer
): Pick<
  StoredMessage,
  "replyToId" | "replyToFrom" | "encryptedReplyText" | "replyToMediaType"
> {
  if (!replyToId) return {};
  const parent = state.messages.find((m) => m.id === replyToId);
  if (!parent) return {};
  const parentKey = deriveConversationKey(parent.from, parent.to);
  const snippet = parent.deletedForEveryone
    ? "Pesan telah dihapus"
    : decryptText(parent.cipherText, parentKey).slice(0, 140);
  return {
    replyToId: parent.id,
    replyToFrom: parent.from,
    encryptedReplyText: encryptText(snippet, convKey),
    replyToMediaType: parent.deletedForEveryone ? undefined : parent.mediaType,
  };
}

export async function addEncryptedMessage(input: {
  from: string;
  to: string;
  text: string;
  mediaId?: string;
  replyToId?: string;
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
    ...buildReplyFields(state, input.replyToId, key),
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

export async function editEncryptedMessage(input: {
  id: string;
  actor: string;
  newText: string;
}): Promise<
  { ok: true; message: SecondChatMessage } | { ok: false; error: string }
> {
  const cleanText = input.newText.trim().slice(0, 4096);
  if (!cleanText) {
    return { ok: false, error: "Pesan tidak boleh kosong." };
  }

  const state = await loadStateAsync();
  const target = state.messages.find((m) => m.id === input.id);
  if (!target) {
    return { ok: false, error: "Pesan tidak ditemukan." };
  }
  if (target.from !== input.actor) {
    return { ok: false, error: "Anda hanya bisa mengedit pesan sendiri." };
  }
  if (target.deletedForEveryone) {
    return { ok: false, error: "Pesan yang sudah dihapus tidak bisa diedit." };
  }

  const key = deriveConversationKey(target.from, target.to);
  target.cipherText = encryptText(cleanText, key);
  target.edited = true;
  await saveStateAsync(state);

  return { ok: true, message: decryptStoredMessage(target) };
}

export async function deleteMessage(input: {
  id: string;
  actor: string;
  scope: "me" | "everyone";
}): Promise<
  | { ok: true; deletedForEveryone: boolean; message?: SecondChatMessage }
  | { ok: false; error: string }
> {
  const state = await loadStateAsync();
  const target = state.messages.find((m) => m.id === input.id);
  if (!target) {
    return { ok: false, error: "Pesan tidak ditemukan." };
  }

  if (target.from !== input.actor && target.to !== input.actor) {
    return { ok: false, error: "Tidak memiliki akses ke pesan ini." };
  }

  if (input.scope === "everyone") {
    if (target.from !== input.actor) {
      return {
        ok: false,
        error: "Hanya pengirim yang bisa menghapus pesan untuk semua.",
      };
    }
    const key = deriveConversationKey(target.from, target.to);
    target.cipherText = encryptText("", key);
    target.deletedForEveryone = true;
    target.edited = false;
    delete target.mediaId;
    delete target.mediaType;
    delete target.mediaMime;
    delete target.encryptedMediaName;
    delete target.mediaSize;
    await saveStateAsync(state);
    return {
      ok: true,
      deletedForEveryone: true,
      message: decryptStoredMessage(target),
    };
  }

  // Delete for me only
  const current = new Set(target.deletedFor ?? []);
  current.add(input.actor);
  target.deletedFor = Array.from(current);
  await saveStateAsync(state);
  return { ok: true, deletedForEveryone: false };
}

export async function saveEncryptedMediaAndMessage(input: {
  owner: string;
  recipient: string;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
  caption?: string;
  replyToId?: string;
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
    ...buildReplyFields(state, input.replyToId, convKey),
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

  // Allow any authenticated SecondChat user to view shared media (avatars & statuses)
  if (
    !meta.isShared &&
    meta.owner !== requester &&
    meta.recipient !== requester
  ) {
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

/* ==================== PROFILE UPDATE ==================== */

export async function updateUserProfile(input: {
  username: string;
  displayName?: string;
  bio?: string;
  avatarBuffer?: Buffer;
  avatarMime?: string;
  avatarFileName?: string;
}): Promise<
  { ok: true; user: SecondChatPublicUser } | { ok: false; error: string }
> {
  const state = await loadStateAsync();
  const user = state.users[input.username];
  if (!user) {
    return { ok: false, error: "Pengguna tidak ditemukan." };
  }

  if (typeof input.displayName === "string") {
    const trimmed = input.displayName.trim().slice(0, 40);
    if (trimmed.length < 1) {
      return { ok: false, error: "Nama tampilan tidak boleh kosong." };
    }
    user.displayName = trimmed;
    user.initials = getInitials(trimmed);
  }

  if (typeof input.bio === "string") {
    user.bio = input.bio.trim().slice(0, 120) || "Brigade State";
  }

  if (input.avatarBuffer && input.avatarMime) {
    const id = crypto.randomUUID();
    const safeName =
      (input.avatarFileName ?? "avatar.jpg")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 60) || "avatar.jpg";
    const mediaKey = deriveMediaKey(id);
    const encryptedPayload = encryptBuffer(input.avatarBuffer, mediaKey);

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
        // keep in memory
      }
    }

    encryptedBuffers.set(id, encryptedPayload);

    state.media[id] = {
      id,
      mimeType: input.avatarMime,
      encryptedFileName: encryptText(safeName, mediaKey),
      mediaType: "image",
      size: input.avatarBuffer.length,
      encryptedSize: encryptedPayload.length,
      createdAt: Date.now(),
      owner: input.username,
      recipient: "*",
      isShared: true,
      blobUrl,
    };

    user.avatarMediaId = id;
  }

  state.users[input.username] = user;
  await saveStateAsync(state);
  return { ok: true, user: toPublicUser(user) };
}

/* ==================== 24H STATUS (WHATSAPP-STYLE) ==================== */

const STATUS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function deriveStatusKey(statusId: string): Buffer {
  return deriveMediaKey(`status:${statusId}`);
}

export async function listActiveStatuses(): Promise<SecondChatStatus[]> {
  const state = await loadStateAsync();
  const now = Date.now();
  const rawList = (state.statuses ?? []).filter((s) => s.expiresAt > now);

  return rawList
    .map((s) => {
      const u = state.users[s.username];
      return {
        id: s.id,
        username: s.username,
        text: decryptText(s.cipherText, deriveStatusKey(s.id)),
        bgColor: s.bgColor,
        mediaId: s.mediaId,
        mediaType: s.mediaType,
        mediaMime: s.mediaMime,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        viewedBy: s.viewedBy ?? [],
        user: u ? toPublicUser(u) : undefined,
      };
    })
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function createStatus(input: {
  username: string;
  text: string;
  bgColor?: string;
  mediaBuffer?: Buffer;
  mediaMime?: string;
  mediaFileName?: string;
  mediaType?: "image" | "video";
}): Promise<
  { ok: true; status: SecondChatStatus } | { ok: false; error: string }
> {
  const state = await loadStateAsync();
  const user = state.users[input.username];
  if (!user) {
    return { ok: false, error: "Pengguna tidak ditemukan." };
  }

  const cleanText = input.text.trim().slice(0, 700);
  if (!cleanText && !input.mediaBuffer) {
    return { ok: false, error: "Isi teks atau lampirkan foto/video status." };
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  let mediaId: string | undefined;

  if (input.mediaBuffer && input.mediaMime && input.mediaType) {
    const mId = crypto.randomUUID();
    const safeName =
      (input.mediaFileName ?? input.mediaType)
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 60) || input.mediaType;
    const mediaKey = deriveMediaKey(mId);
    const encryptedPayload = encryptBuffer(input.mediaBuffer, mediaKey);

    let blobUrl: string | undefined;
    if (USE_VERCEL_BLOB) {
      const uploaded = await put(
        `${BLOB_MEDIA_PREFIX}${mId}.enc`,
        encryptedPayload,
        {
          access: "public",
          contentType: "application/octet-stream",
          addRandomSuffix: false,
          allowOverwrite: true,
          cacheControlMaxAge: 60 * 60 * 24,
        }
      );
      blobUrl = uploaded.url;
    } else {
      try {
        ensureDirs();
        fs.writeFileSync(path.join(MEDIA_DIR, `${mId}.enc`), encryptedPayload);
      } catch {
        // keep in memory
      }
    }

    encryptedBuffers.set(mId, encryptedPayload);

    state.media[mId] = {
      id: mId,
      mimeType: input.mediaMime,
      encryptedFileName: encryptText(safeName, mediaKey),
      mediaType: input.mediaType,
      size: input.mediaBuffer.length,
      encryptedSize: encryptedPayload.length,
      createdAt: now,
      owner: input.username,
      recipient: "*",
      isShared: true,
      blobUrl,
    };

    mediaId = mId;
  }

  const stored: StoredStatus = {
    id,
    username: input.username,
    cipherText: encryptText(cleanText, deriveStatusKey(id)),
    bgColor: input.bgColor || "#005c4b",
    mediaId,
    mediaType: input.mediaType,
    mediaMime: input.mediaMime,
    createdAt: now,
    expiresAt: now + STATUS_TTL_MS,
    viewedBy: [],
  };

  state.statuses = (state.statuses ?? []).filter((s) => s.expiresAt > now);
  state.statuses.push(stored);
  await saveStateAsync(state);

  return {
    ok: true,
    status: {
      id: stored.id,
      username: stored.username,
      text: cleanText,
      bgColor: stored.bgColor,
      mediaId: stored.mediaId,
      mediaType: stored.mediaType,
      mediaMime: stored.mediaMime,
      createdAt: stored.createdAt,
      expiresAt: stored.expiresAt,
      viewedBy: [],
      user: toPublicUser(user),
    },
  };
}

export async function markStatusViewed(
  statusId: string,
  viewer: string
): Promise<void> {
  const state = await loadStateAsync();
  const target = (state.statuses ?? []).find((s) => s.id === statusId);
  if (!target || target.username === viewer) return;
  if (target.viewedBy.includes(viewer)) return;
  target.viewedBy.push(viewer);
  await saveStateAsync(state);
}

export async function deleteStatus(
  statusId: string,
  actor: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const state = await loadStateAsync();
  const idx = (state.statuses ?? []).findIndex((s) => s.id === statusId);
  if (idx === -1) {
    return { ok: false, error: "Status tidak ditemukan." };
  }
  const target = state.statuses![idx];
  if (target.username !== actor) {
    return { ok: false, error: "Hanya pemilik yang bisa menghapus status." };
  }
  state.statuses!.splice(idx, 1);
  await saveStateAsync(state);
  return { ok: true };
}
