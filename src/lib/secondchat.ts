import crypto from "crypto";
import fs from "fs";
import path from "path";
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
  __secondChatEncBuffers?: Map<string, Buffer>;
};

const encryptedBuffers =
  globalCache.__secondChatEncBuffers ?? new Map<string, Buffer>();
globalCache.__secondChatEncBuffers = encryptedBuffers;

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

function loadState(): StoreState {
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
  globalCache.__secondChatStoreV2 = fresh;
  saveState(fresh);
  return fresh;
}

function saveState(state: StoreState) {
  globalCache.__secondChatStoreV2 = state;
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

export function getAuthenticatedSecondChatUser(
  request: NextRequest
): SecondChatPublicUser | null {
  const token = request.cookies.get(SECONDCHAT_COOKIE_NAME)?.value;
  const username = verifySecondChatSessionToken(token);
  if (!username) return null;
  const state = loadState();
  const user = state.users[username];
  return user ? toPublicUser(user) : null;
}

export function listPublicUsers(): SecondChatPublicUser[] {
  const state = loadState();
  return Object.values(state.users)
    .map(toPublicUser)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export function verifyUserLogin(
  rawUsername: string,
  pin: string
): SecondChatPublicUser | null {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const state = loadState();
  const user = state.users[username];
  if (!user) return null;
  if (!verifyUserPin(pin, user.pinHash)) return null;
  return toPublicUser(user);
}

export function createSecondChatUser(input: {
  username: string;
  displayName: string;
  pin: string;
  bio?: string;
}): { ok: true; user: SecondChatPublicUser } | { ok: false; error: string } {
  const username = normalizeUsername(input.username);
  if (!username) {
    return {
      ok: false,
      error: "Username hanya boleh huruf kecil, angka, titik, garis bawah/strip (2–24 karakter).",
    };
  }
  if (!/^\d{6}$/.test(input.pin)) {
    return { ok: false, error: "PIN user wajib 6 digit angka." };
  }

  const displayName = input.displayName.trim().slice(0, 40) || username;
  const bio = (input.bio ?? "Brigade State").trim().slice(0, 80) || "Brigade State";

  const state = loadState();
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
  saveState(state);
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

/**
 * Returns only peers with whom `username` already has at least 1 message (like WhatsApp chat history).
 */
export function getChatThreads(username: string): ChatThreadSummary[] {
  const state = loadState();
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

export function getConversationWithPeer(
  meUsername: string,
  peerUsername: string
): {
  messages: SecondChatMessage[];
  peer: SecondChatPublicUser | null;
} {
  const state = loadState();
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

export function markThreadRead(reader: string, peer: string): void {
  const state = loadState();
  let changed = false;
  for (const msg of state.messages) {
    if (msg.to === reader && msg.from === peer && !msg.read) {
      msg.read = true;
      changed = true;
    }
  }
  if (changed) saveState(state);
}

export function addEncryptedMessage(input: {
  from: string;
  to: string;
  text: string;
  mediaId?: string;
}): { ok: true; message: SecondChatMessage } | { ok: false; error: string } {
  const state = loadState();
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

  if (input.mediaId && state.media[input.mediaId]) {
    const meta = state.media[input.mediaId];
    if (meta.owner === input.from || meta.recipient === input.from) {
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
  }

  state.messages.push(stored);
  if (state.messages.length > 1000) {
    state.messages = state.messages.slice(-1000);
  }
  saveState(state);

  return { ok: true, message: decryptStoredMessage(stored) };
}

export function saveEncryptedMedia(input: {
  owner: string;
  recipient: string;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
}): { id: string; mediaType: MediaCategory; fileName: string; size: number } {
  const state = loadState();
  const id = crypto.randomUUID();
  const safeName = input.fileName
    .replace(/[^a-zA-Z0-9._-\s]/g, "_")
    .trim()
    .slice(0, 96) || input.mediaType;

  const mediaKey = deriveMediaKey(id);
  const encryptedPayload = encryptBuffer(input.buffer, mediaKey);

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
  };

  encryptedBuffers.set(id, encryptedPayload);
  try {
    ensureDirs();
    fs.writeFileSync(path.join(MEDIA_DIR, `${id}.enc`), encryptedPayload);
  } catch {
    // Keep encrypted bytes in memory
  }

  state.media[id] = meta;
  saveState(state);

  return {
    id,
    mediaType: meta.mediaType,
    fileName: safeName,
    size: meta.size,
  };
}

export function getDecryptedMediaForUser(
  id: string,
  requester: string
): {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: MediaCategory;
} | null {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const state = loadState();
  const meta = state.media[id];
  if (!meta) return null;

  // Only sender or recipient can decrypt and read this media
  if (meta.owner !== requester && meta.recipient !== requester) {
    return null;
  }

  let encBuffer = encryptedBuffers.get(id);
  if (!encBuffer) {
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
