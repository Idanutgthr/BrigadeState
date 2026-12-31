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
import {
  isSupabaseEnabled,
  supabaseRest,
  supabaseStorageDownload,
  supabaseStorageUpload,
} from "@/lib/supabase";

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
  size: number;
  encryptedSize: number;
  createdAt: number;
  owner: string;
  recipient: string;
  isShared?: boolean;
  storagePath?: string;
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
  statuses: StoredStatus[];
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

/* ==================== CONFIG & CONSTANTS ==================== */

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");

const DB_FILE = path.join(DATA_ROOT, "store-v2.json");
const MEDIA_DIR = path.join(DATA_ROOT, "media");
const STATUS_TTL_MS = 24 * 60 * 60 * 1000;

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
  __secondChatSupaSeeded?: boolean;
  __secondChatUsersCache?: { map: Record<string, StoredUser>; fetchedAt: number };
};

const USERS_CACHE_TTL_MS = 20_000;

function invalidateUsersCache() {
  globalCache.__secondChatUsersCache = undefined;
}

async function getSupabaseUsersMap(): Promise<Record<string, StoredUser>> {
  const now = Date.now();
  const cached = globalCache.__secondChatUsersCache;
  if (cached && now - cached.fetchedAt < USERS_CACHE_TTL_MS) {
    return cached.map;
  }
  const res = await supabaseRest<DbUserRow[]>("/sc_users?select=*");
  const map: Record<string, StoredUser> = {};
  if (res.ok && res.data) {
    for (const r of res.data) map[r.username] = mapUserRow(r);
    globalCache.__secondChatUsersCache = { map, fetchedAt: now };
    return map;
  }
  return cached?.map ?? {};
}

const encryptedBuffers =
  globalCache.__secondChatEncBuffers ?? new Map<string, Buffer>();
globalCache.__secondChatEncBuffers = encryptedBuffers;

export function getStorageMode(): "supabase" | "local" {
  return isSupabaseEnabled() ? "supabase" : "local";
}

function ensureDirs() {
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  } catch {
    // Graceful fallback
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

function deriveStatusKey(statusId: string): Buffer {
  return deriveMediaKey(`status:${statusId}`);
}

function getDefaultUsers(): StoredUser[] {
  const now = Date.now();
  return [
    {
      username: "wildan",
      displayName: "Wildan",
      bio: "Brigade State",
      avatarColor: "#00a884",
      initials: "W",
      createdAt: now - 1000 * 60 * 60,
      pinHash: hashUserPin("070907"),
    },
    {
      username: "betha",
      displayName: "Betha",
      bio: "Brigade State",
      avatarColor: "#e17076",
      initials: "B",
      createdAt: now - 1000 * 60 * 50,
      pinHash: hashUserPin("070604"),
    },
  ];
}

function createInitialState(): StoreState {
  const defaults = getDefaultUsers();
  const users: Record<string, StoredUser> = {};
  for (const u of defaults) users[u.username] = u;
  return { users, messages: [], media: {}, statuses: [] };
}

/* ==================== SUPABASE ROW MAPPERS ==================== */

interface DbUserRow {
  username: string;
  display_name: string;
  bio: string;
  avatar_color: string;
  initials: string;
  avatar_media_id: string | null;
  pin_hash: string;
  created_at: number | string;
}

interface DbMessageRow {
  id: string;
  sender: string;
  recipient: string;
  cipher_text: string;
  timestamp: number | string;
  read: boolean;
  edited: boolean;
  deleted_for: string[] | null;
  deleted_for_everyone: boolean;
  reply_to_id: string | null;
  reply_to_from: string | null;
  encrypted_reply_text: string | null;
  reply_to_media_type: MediaCategory | null;
  media_id: string | null;
  media_type: MediaCategory | null;
  media_mime: string | null;
  encrypted_media_name: string | null;
  media_size: number | null;
}

interface DbMediaRow {
  id: string;
  mime_type: string;
  encrypted_file_name: string;
  media_type: MediaCategory;
  size: number;
  encrypted_size: number;
  created_at: number | string;
  owner: string;
  recipient: string;
  is_shared: boolean;
  storage_path: string;
}

interface DbStatusRow {
  id: string;
  username: string;
  cipher_text: string;
  bg_color: string;
  media_id: string | null;
  media_type: "image" | "video" | null;
  media_mime: string | null;
  created_at: number | string;
  expires_at: number | string;
  viewed_by: string[] | null;
}

function mapUserRow(r: DbUserRow): StoredUser {
  return {
    username: r.username,
    displayName: r.display_name,
    bio: r.bio,
    avatarColor: r.avatar_color,
    initials: r.initials,
    avatarMediaId: r.avatar_media_id ?? undefined,
    pinHash: r.pin_hash,
    createdAt: Number(r.created_at),
  };
}

function mapMessageRow(r: DbMessageRow): StoredMessage {
  return {
    id: r.id,
    from: r.sender,
    to: r.recipient,
    cipherText: r.cipher_text,
    timestamp: Number(r.timestamp),
    read: Boolean(r.read),
    edited: Boolean(r.edited),
    deletedFor: Array.isArray(r.deleted_for) ? r.deleted_for : [],
    deletedForEveryone: Boolean(r.deleted_for_everyone),
    replyToId: r.reply_to_id ?? undefined,
    replyToFrom: r.reply_to_from ?? undefined,
    encryptedReplyText: r.encrypted_reply_text ?? undefined,
    replyToMediaType: r.reply_to_media_type ?? undefined,
    mediaId: r.media_id ?? undefined,
    mediaType: r.media_type ?? undefined,
    mediaMime: r.media_mime ?? undefined,
    encryptedMediaName: r.encrypted_media_name ?? undefined,
    mediaSize: r.media_size ?? undefined,
  };
}

function toDbMessageRow(m: StoredMessage): DbMessageRow {
  return {
    id: m.id,
    sender: m.from,
    recipient: m.to,
    cipher_text: m.cipherText,
    timestamp: m.timestamp,
    read: m.read,
    edited: Boolean(m.edited),
    deleted_for: m.deletedFor ?? [],
    deleted_for_everyone: Boolean(m.deletedForEveryone),
    reply_to_id: m.replyToId ?? null,
    reply_to_from: m.replyToFrom ?? null,
    encrypted_reply_text: m.encryptedReplyText ?? null,
    reply_to_media_type: m.replyToMediaType ?? null,
    media_id: m.mediaId ?? null,
    media_type: m.mediaType ?? null,
    media_mime: m.mediaMime ?? null,
    encrypted_media_name: m.encryptedMediaName ?? null,
    media_size: m.mediaSize ?? null,
  };
}

async function ensureSupabaseSeeded(): Promise<void> {
  if (globalCache.__secondChatSupaSeeded) return;
  const check = await supabaseRest<DbUserRow[]>("/sc_users?select=username&limit=1");
  if (check.ok && Array.isArray(check.data) && check.data.length === 0) {
    const defaults = getDefaultUsers().map((u) => ({
      username: u.username,
      display_name: u.displayName,
      bio: u.bio,
      avatar_color: u.avatarColor,
      initials: u.initials,
      avatar_media_id: null,
      pin_hash: u.pinHash,
      created_at: u.createdAt,
    }));
    await supabaseRest("/sc_users", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(defaults),
    });
  }
  if (check.ok) {
    globalCache.__secondChatSupaSeeded = true;
  }
}

/* ==================== LOCAL DISK HELPERS (DEV FALLBACK) ==================== */

function loadLocalState(): StoreState {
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
        parsed.statuses = Array.isArray(parsed.statuses) ? parsed.statuses : [];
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
  saveLocalState(fresh);
  return fresh;
}

function saveLocalState(state: StoreState): void {
  globalCache.__secondChatStoreV2 = state;
  try {
    ensureDirs();
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmpFile, DB_FILE);
    const stat = fs.statSync(DB_FILE);
    globalCache.__secondChatStoreMtime = stat.mtimeMs;
  } catch {
    // stay in memory
  }
}

/* ==================== MESSAGE DECRYPTION ==================== */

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

function buildReplyFromParent(
  parent: StoredMessage | undefined,
  convKey: Buffer
): Pick<
  StoredMessage,
  "replyToId" | "replyToFrom" | "encryptedReplyText" | "replyToMediaType"
> {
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

/* ==================== USERS & AUTH ==================== */

export function getAuthenticatedSecondChatUsername(
  request: NextRequest
): string | null {
  const token = request.cookies.get(SECONDCHAT_COOKIE_NAME)?.value;
  return verifySecondChatSessionToken(token);
}

export async function getAuthenticatedSecondChatUser(
  request: NextRequest
): Promise<SecondChatPublicUser | null> {
  const username = getAuthenticatedSecondChatUsername(request);
  if (!username) return null;

  if (isSupabaseEnabled()) {
    const usersMap = await getSupabaseUsersMap();
    const user = usersMap[username];
    if (user) return toPublicUser(user);
    // Fallback fresh lookup in case user was just created on another instance
    const res = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(username)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) return null;
    invalidateUsersCache();
    return toPublicUser(mapUserRow(res.data[0]));
  }

  const state = loadLocalState();
  const user = state.users[username];
  return user ? toPublicUser(user) : null;
}

export async function listPublicUsers(): Promise<SecondChatPublicUser[]> {
  if (isSupabaseEnabled()) {
    await ensureSupabaseSeeded();
    const res = await supabaseRest<DbUserRow[]>(
      "/sc_users?select=*&order=display_name.asc"
    );
    if (!res.ok || !res.data) return [];
    return res.data.map((r) => toPublicUser(mapUserRow(r)));
  }

  const state = loadLocalState();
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

  if (isSupabaseEnabled()) {
    await ensureSupabaseSeeded();
    const res = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(username)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) return null;
    const stored = mapUserRow(res.data[0]);
    if (!verifyUserPin(pin, stored.pinHash)) return null;
    return toPublicUser(stored);
  }

  const state = loadLocalState();
  const user = state.users[username];
  if (!user || !verifyUserPin(pin, user.pinHash)) return null;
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

  const user: StoredUser = {
    username,
    displayName,
    bio,
    avatarColor: pickAvatarColor(username),
    initials: getInitials(displayName),
    createdAt: Date.now(),
    pinHash: hashUserPin(input.pin),
  };

  if (isSupabaseEnabled()) {
    await ensureSupabaseSeeded();
    const existing = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(username)}&select=username&limit=1`
    );
    if (existing.ok && existing.data && existing.data.length > 0) {
      return { ok: false, error: `Username "${username}" sudah terdaftar.` };
    }
    const insert = await supabaseRest("/sc_users", {
      method: "POST",
      body: JSON.stringify({
        username: user.username,
        display_name: user.displayName,
        bio: user.bio,
        avatar_color: user.avatarColor,
        initials: user.initials,
        avatar_media_id: null,
        pin_hash: user.pinHash,
        created_at: user.createdAt,
      }),
    });
    if (!insert.ok) {
      return { ok: false, error: insert.error ?? "Gagal menyimpan user ke Supabase." };
    }
    invalidateUsersCache();
    return { ok: true, user: toPublicUser(user) };
  }

  const state = loadLocalState();
  if (state.users[username]) {
    return { ok: false, error: `Username "${username}" sudah terdaftar.` };
  }
  state.users[username] = user;
  saveLocalState(state);
  return { ok: true, user: toPublicUser(user) };
}

/* ==================== FAST COMBINED BUNDLE (1 ROUND TRIP) ==================== */

export async function getSecondChatBundle(input: {
  username: string;
  peerUsername?: string | null;
  markRead?: boolean;
}): Promise<{
  me: SecondChatPublicUser | null;
  peer: SecondChatPublicUser | null;
  threads: ChatThreadSummary[];
  messages: SecondChatMessage[];
}> {
  let usersMap: Record<string, StoredUser> = {};
  let allMessages: StoredMessage[] = [];

  if (isSupabaseEnabled()) {
    const u = encodeURIComponent(input.username);
    const [uMap, msgsRes] = await Promise.all([
      getSupabaseUsersMap(),
      supabaseRest<DbMessageRow[]>(
        `/sc_messages?or=(sender.eq.${u},recipient.eq.${u})&order=timestamp.desc&limit=500`
      ),
    ]);
    usersMap = uMap;
    if (msgsRes.ok && msgsRes.data) {
      allMessages = msgsRes.data.map(mapMessageRow);
    }
  } else {
    const state = loadLocalState();
    usersMap = state.users;
    allMessages = state.messages;
  }

  const meStored = usersMap[input.username];
  const me = meStored ? toPublicUser(meStored) : null;

  const peerUsername = input.peerUsername ?? null;
  let hasUnreadFromPeer = false;

  if (input.markRead && peerUsername) {
    for (const msg of allMessages) {
      if (msg.to === input.username && msg.from === peerUsername && !msg.read) {
        msg.read = true;
        hasUnreadFromPeer = true;
      }
    }
    if (hasUnreadFromPeer) {
      // Only issue PATCH when there actually is an unread message (non-blocking)
      void markThreadRead(input.username, peerUsername);
    }
  }

  // Build threads summary from the same fetched dataset
  const threadMap = new Map<
    string,
    { latest: StoredMessage; unreadCount: number }
  >();

  for (const msg of allMessages) {
    if (msg.from !== input.username && msg.to !== input.username) continue;
    if (msg.deletedFor?.includes(input.username)) continue;
    const other = msg.from === input.username ? msg.to : msg.from;
    const existing = threadMap.get(other);
    const isUnreadIncoming = msg.to === input.username && !msg.read;

    if (!existing) {
      threadMap.set(other, {
        latest: msg,
        unreadCount: isUnreadIncoming ? 1 : 0,
      });
    } else {
      if (msg.timestamp >= existing.latest.timestamp) {
        existing.latest = msg;
      }
      if (isUnreadIncoming) existing.unreadCount += 1;
    }
  }

  const threads: ChatThreadSummary[] = [];
  for (const [other, entry] of threadMap.entries()) {
    const peerUser = usersMap[other];
    if (!peerUser) continue;
    const decrypted = decryptStoredMessage(entry.latest);
    threads.push({
      peer: toPublicUser(peerUser),
      lastMessage: decrypted.text,
      lastMediaType: decrypted.mediaType,
      lastFromMe: decrypted.from === input.username,
      lastRead: decrypted.read,
      lastTimestamp: decrypted.timestamp,
      unreadCount: entry.unreadCount,
    });
  }
  threads.sort((a, b) => b.lastTimestamp - a.lastTimestamp);

  let peer: SecondChatPublicUser | null = null;
  let messages: SecondChatMessage[] = [];
  if (peerUsername) {
    const pStored = usersMap[peerUsername];
    if (pStored) {
      peer = toPublicUser(pStored);
      messages = allMessages
        .filter(
          (m) =>
            ((m.from === input.username && m.to === peerUsername) ||
              (m.from === peerUsername && m.to === input.username)) &&
            !m.deletedFor?.includes(input.username)
        )
        .sort((a, b) => a.timestamp - b.timestamp)
        .map(decryptStoredMessage);
    }
  }

  return { me, peer, threads, messages };
}

/* ==================== THREADS & MESSAGES ==================== */

export async function getChatThreads(
  username: string
): Promise<ChatThreadSummary[]> {
  let usersMap: Record<string, StoredUser> = {};
  let messages: StoredMessage[] = [];

  if (isSupabaseEnabled()) {
    await ensureSupabaseSeeded();
    const u = encodeURIComponent(username);
    const [usersRes, msgsRes] = await Promise.all([
      supabaseRest<DbUserRow[]>("/sc_users?select=*"),
      supabaseRest<DbMessageRow[]>(
        `/sc_messages?or=(sender.eq.${u},recipient.eq.${u})&order=timestamp.desc&limit=500`
      ),
    ]);
    if (usersRes.ok && usersRes.data) {
      for (const r of usersRes.data) usersMap[r.username] = mapUserRow(r);
    }
    if (msgsRes.ok && msgsRes.data) {
      messages = msgsRes.data.map(mapMessageRow);
    }
  } else {
    const state = loadLocalState();
    usersMap = state.users;
    messages = state.messages;
  }

  const threadMap = new Map<
    string,
    { latest: StoredMessage; unreadCount: number }
  >();

  for (const msg of messages) {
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
      if (isUnreadIncoming) existing.unreadCount += 1;
    }
  }

  const summaries: ChatThreadSummary[] = [];
  for (const [peerName, entry] of threadMap.entries()) {
    const peerUser = usersMap[peerName];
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
  if (isSupabaseEnabled()) {
    const a = encodeURIComponent(meUsername);
    const b = encodeURIComponent(peerUsername);
    const [peerRes, msgsRes] = await Promise.all([
      supabaseRest<DbUserRow[]>(`/sc_users?username=eq.${b}&limit=1`),
      supabaseRest<DbMessageRow[]>(
        `/sc_messages?or=(and(sender.eq.${a},recipient.eq.${b}),and(sender.eq.${b},recipient.eq.${a}))&order=timestamp.asc&limit=500`
      ),
    ]);
    if (!peerRes.ok || !peerRes.data?.[0]) {
      return { messages: [], peer: null };
    }
    const peer = toPublicUser(mapUserRow(peerRes.data[0]));
    const messages = (msgsRes.ok && msgsRes.data ? msgsRes.data : [])
      .map(mapMessageRow)
      .filter((m) => !m.deletedFor?.includes(meUsername))
      .map(decryptStoredMessage);
    return { messages, peer };
  }

  const state = loadLocalState();
  const peerUser = state.users[peerUsername];
  if (!peerUser) return { messages: [], peer: null };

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
  if (isSupabaseEnabled()) {
    await supabaseRest(
      `/sc_messages?recipient=eq.${encodeURIComponent(reader)}&sender=eq.${encodeURIComponent(peer)}&read=eq.false`,
      { method: "PATCH", body: JSON.stringify({ read: true }) }
    );
    return;
  }

  const state = loadLocalState();
  let changed = false;
  for (const msg of state.messages) {
    if (msg.to === reader && msg.from === peer && !msg.read) {
      msg.read = true;
      changed = true;
    }
  }
  if (changed) saveLocalState(state);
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
  const key = deriveConversationKey(input.from, input.to);
  const cleanText = input.text.trim().slice(0, 4096);

  if (isSupabaseEnabled()) {
    let parent: StoredMessage | undefined;
    if (input.replyToId) {
      const pRes = await supabaseRest<DbMessageRow[]>(
        `/sc_messages?id=eq.${encodeURIComponent(input.replyToId)}&limit=1`
      );
      if (pRes.ok && pRes.data?.[0]) parent = mapMessageRow(pRes.data[0]);
    }

    const stored: StoredMessage = {
      id: crypto.randomUUID(),
      from: input.from,
      to: input.to,
      cipherText: encryptText(cleanText, key),
      timestamp: Date.now(),
      read: false,
      ...buildReplyFromParent(parent, key),
    };

    const insert = await supabaseRest("/sc_messages", {
      method: "POST",
      body: JSON.stringify(toDbMessageRow(stored)),
    });
    if (!insert.ok) {
      return { ok: false, error: insert.error ?? "Gagal mengirim pesan." };
    }
    return { ok: true, message: decryptStoredMessage(stored) };
  }

  const state = loadLocalState();
  if (!state.users[input.from] || !state.users[input.to]) {
    return { ok: false, error: "Pengguna tidak ditemukan." };
  }
  const parent = input.replyToId
    ? state.messages.find((m) => m.id === input.replyToId)
    : undefined;

  const stored: StoredMessage = {
    id: crypto.randomUUID(),
    from: input.from,
    to: input.to,
    cipherText: encryptText(cleanText, key),
    timestamp: Date.now(),
    read: false,
    ...buildReplyFromParent(parent, key),
  };

  if (input.mediaId) {
    const meta = state.media[input.mediaId];
    if (!meta || (meta.owner !== input.from && meta.recipient !== input.from)) {
      return {
        ok: false,
        error: "Lampiran media tidak ditemukan. Silakan kirim ulang.",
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
  if (state.messages.length > 1000) state.messages = state.messages.slice(-1000);
  saveLocalState(state);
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
  if (!cleanText) return { ok: false, error: "Pesan tidak boleh kosong." };

  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbMessageRow[]>(
      `/sc_messages?id=eq.${encodeURIComponent(input.id)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) {
      return { ok: false, error: "Pesan tidak ditemukan." };
    }
    const target = mapMessageRow(res.data[0]);
    if (target.from !== input.actor) {
      return { ok: false, error: "Anda hanya bisa mengedit pesan sendiri." };
    }
    if (target.deletedForEveryone) {
      return { ok: false, error: "Pesan yang sudah dihapus tidak bisa diedit." };
    }

    const key = deriveConversationKey(target.from, target.to);
    target.cipherText = encryptText(cleanText, key);
    target.edited = true;

    const patch = await supabaseRest(
      `/sc_messages?id=eq.${encodeURIComponent(input.id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ cipher_text: target.cipherText, edited: true }),
      }
    );
    if (!patch.ok) {
      return { ok: false, error: patch.error ?? "Gagal mengedit pesan." };
    }
    return { ok: true, message: decryptStoredMessage(target) };
  }

  const state = loadLocalState();
  const target = state.messages.find((m) => m.id === input.id);
  if (!target) return { ok: false, error: "Pesan tidak ditemukan." };
  if (target.from !== input.actor) {
    return { ok: false, error: "Anda hanya bisa mengedit pesan sendiri." };
  }
  if (target.deletedForEveryone) {
    return { ok: false, error: "Pesan yang sudah dihapus tidak bisa diedit." };
  }
  const key = deriveConversationKey(target.from, target.to);
  target.cipherText = encryptText(cleanText, key);
  target.edited = true;
  saveLocalState(state);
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
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbMessageRow[]>(
      `/sc_messages?id=eq.${encodeURIComponent(input.id)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) {
      return { ok: false, error: "Pesan tidak ditemukan." };
    }
    const target = mapMessageRow(res.data[0]);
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
      await supabaseRest(`/sc_messages?id=eq.${encodeURIComponent(input.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          cipher_text: target.cipherText,
          deleted_for_everyone: true,
          edited: false,
          media_id: null,
          media_type: null,
          media_mime: null,
          encrypted_media_name: null,
          media_size: null,
        }),
      });
      return {
        ok: true,
        deletedForEveryone: true,
        message: decryptStoredMessage(target),
      };
    }

    const updatedDeletedFor = Array.from(
      new Set([...(target.deletedFor ?? []), input.actor])
    );
    await supabaseRest(`/sc_messages?id=eq.${encodeURIComponent(input.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ deleted_for: updatedDeletedFor }),
    });
    return { ok: true, deletedForEveryone: false };
  }

  const state = loadLocalState();
  const target = state.messages.find((m) => m.id === input.id);
  if (!target) return { ok: false, error: "Pesan tidak ditemukan." };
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
    saveLocalState(state);
    return {
      ok: true,
      deletedForEveryone: true,
      message: decryptStoredMessage(target),
    };
  }

  const current = new Set(target.deletedFor ?? []);
  current.add(input.actor);
  target.deletedFor = Array.from(current);
  saveLocalState(state);
  return { ok: true, deletedForEveryone: false };
}

/* ==================== ENCRYPTED MEDIA UPLOAD & STREAMING ==================== */

async function storeEncryptedBytes(id: string, payload: Buffer): Promise<string> {
  const storagePath = `media/${id}.enc`;
  encryptedBuffers.set(id, payload);

  if (isSupabaseEnabled()) {
    const ok = await supabaseStorageUpload(storagePath, payload);
    if (!ok) {
      throw new Error("Gagal mengunggah file terenkripsi ke Supabase Storage.");
    }
    return storagePath;
  }

  try {
    ensureDirs();
    fs.writeFileSync(path.join(MEDIA_DIR, `${id}.enc`), payload);
  } catch {
    // stay in memory
  }
  return storagePath;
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
  const id = crypto.randomUUID();
  const safeName =
    input.fileName
      .replace(/[^a-zA-Z0-9._-\s]/g, "_")
      .trim()
      .slice(0, 96) || input.mediaType;

  const mediaKey = deriveMediaKey(id);
  const encryptedPayload = encryptBuffer(input.buffer, mediaKey);

  let storagePath: string;
  try {
    storagePath = await storeEncryptedBytes(id, encryptedPayload);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan file.",
    };
  }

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
    storagePath,
  };

  const convKey = deriveConversationKey(input.owner, input.recipient);
  const cleanCaption = (input.caption ?? "").trim().slice(0, 4096);

  if (isSupabaseEnabled()) {
    let parent: StoredMessage | undefined;
    if (input.replyToId) {
      const pRes = await supabaseRest<DbMessageRow[]>(
        `/sc_messages?id=eq.${encodeURIComponent(input.replyToId)}&limit=1`
      );
      if (pRes.ok && pRes.data?.[0]) parent = mapMessageRow(pRes.data[0]);
    }

    const mediaInsert = await supabaseRest("/sc_media", {
      method: "POST",
      body: JSON.stringify({
        id: meta.id,
        mime_type: meta.mimeType,
        encrypted_file_name: meta.encryptedFileName,
        media_type: meta.mediaType,
        size: meta.size,
        encrypted_size: meta.encryptedSize,
        created_at: meta.createdAt,
        owner: meta.owner,
        recipient: meta.recipient,
        is_shared: false,
        storage_path: storagePath,
      }),
    });
    if (!mediaInsert.ok) {
      return { ok: false, error: mediaInsert.error ?? "Gagal menyimpan metadata media." };
    }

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
      ...buildReplyFromParent(parent, convKey),
    };

    const msgInsert = await supabaseRest("/sc_messages", {
      method: "POST",
      body: JSON.stringify(toDbMessageRow(storedMsg)),
    });
    if (!msgInsert.ok) {
      return { ok: false, error: msgInsert.error ?? "Gagal menyimpan pesan media." };
    }

    return {
      ok: true,
      media: { id, mediaType: meta.mediaType, fileName: safeName, size: meta.size },
      message: decryptStoredMessage(storedMsg),
    };
  }

  const state = loadLocalState();
  state.media[id] = meta;
  const parent = input.replyToId
    ? state.messages.find((m) => m.id === input.replyToId)
    : undefined;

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
    ...buildReplyFromParent(parent, convKey),
  };

  state.messages.push(storedMsg);
  if (state.messages.length > 1000) state.messages = state.messages.slice(-1000);
  saveLocalState(state);

  return {
    ok: true,
    media: { id, mediaType: meta.mediaType, fileName: safeName, size: meta.size },
    message: decryptStoredMessage(storedMsg),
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

  let meta: MediaMeta | undefined;
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbMediaRow[]>(
      `/sc_media?id=eq.${encodeURIComponent(id)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) return null;
    const r = res.data[0];
    meta = {
      id: r.id,
      mimeType: r.mime_type,
      encryptedFileName: r.encrypted_file_name,
      mediaType: r.media_type,
      size: r.size,
      encryptedSize: r.encrypted_size,
      createdAt: Number(r.created_at),
      owner: r.owner,
      recipient: r.recipient,
      isShared: Boolean(r.is_shared),
      storagePath: r.storage_path,
    };
  } else {
    const state = loadLocalState();
    meta = state.media[id];
  }

  if (!meta) return null;
  if (!meta.isShared && meta.owner !== requester && meta.recipient !== requester) {
    return null;
  }

  let encBuffer = encryptedBuffers.get(id);
  if (!encBuffer) {
    if (isSupabaseEnabled() && meta.storagePath) {
      encBuffer = (await supabaseStorageDownload(meta.storagePath)) ?? undefined;
      if (encBuffer) encryptedBuffers.set(id, encBuffer);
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
    return {
      buffer: decryptBuffer(encBuffer, mediaKey),
      mimeType: meta.mimeType,
      fileName: decryptText(meta.encryptedFileName, mediaKey),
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
  const cleanName =
    typeof input.displayName === "string"
      ? input.displayName.trim().slice(0, 40)
      : undefined;
  if (typeof cleanName === "string" && cleanName.length < 1) {
    return { ok: false, error: "Nama tampilan tidak boleh kosong." };
  }
  const cleanBio =
    typeof input.bio === "string"
      ? input.bio.trim().slice(0, 120) || "Brigade State"
      : undefined;

  let newAvatarId: string | undefined;
  let newAvatarMeta: MediaMeta | undefined;
  if (input.avatarBuffer && input.avatarMime) {
    const id = crypto.randomUUID();
    const safeName =
      (input.avatarFileName ?? "avatar.jpg")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 60) || "avatar.jpg";
    const mediaKey = deriveMediaKey(id);
    const enc = encryptBuffer(input.avatarBuffer, mediaKey);
    const storagePath = await storeEncryptedBytes(id, enc);

    newAvatarId = id;
    newAvatarMeta = {
      id,
      mimeType: input.avatarMime,
      encryptedFileName: encryptText(safeName, mediaKey),
      mediaType: "image",
      size: input.avatarBuffer.length,
      encryptedSize: enc.length,
      createdAt: Date.now(),
      owner: input.username,
      recipient: "*",
      isShared: true,
      storagePath,
    };
  }

  if (isSupabaseEnabled()) {
    if (newAvatarMeta) {
      await supabaseRest("/sc_media", {
        method: "POST",
        body: JSON.stringify({
          id: newAvatarMeta.id,
          mime_type: newAvatarMeta.mimeType,
          encrypted_file_name: newAvatarMeta.encryptedFileName,
          media_type: newAvatarMeta.mediaType,
          size: newAvatarMeta.size,
          encrypted_size: newAvatarMeta.encryptedSize,
          created_at: newAvatarMeta.createdAt,
          owner: newAvatarMeta.owner,
          recipient: newAvatarMeta.recipient,
          is_shared: true,
          storage_path: newAvatarMeta.storagePath,
        }),
      });
    }

    const patchBody: Record<string, unknown> = {};
    if (typeof cleanName === "string") {
      patchBody.display_name = cleanName;
      patchBody.initials = getInitials(cleanName);
    }
    if (typeof cleanBio === "string") patchBody.bio = cleanBio;
    if (newAvatarId) patchBody.avatar_media_id = newAvatarId;

    await supabaseRest(
      `/sc_users?username=eq.${encodeURIComponent(input.username)}`,
      { method: "PATCH", body: JSON.stringify(patchBody) }
    );
    invalidateUsersCache();

    const refreshed = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(input.username)}&limit=1`
    );
    if (!refreshed.ok || !refreshed.data?.[0]) {
      return { ok: false, error: "Pengguna tidak ditemukan." };
    }
    return { ok: true, user: toPublicUser(mapUserRow(refreshed.data[0])) };
  }

  const state = loadLocalState();
  const user = state.users[input.username];
  if (!user) return { ok: false, error: "Pengguna tidak ditemukan." };

  if (typeof cleanName === "string") {
    user.displayName = cleanName;
    user.initials = getInitials(cleanName);
  }
  if (typeof cleanBio === "string") user.bio = cleanBio;
  if (newAvatarMeta && newAvatarId) {
    state.media[newAvatarId] = newAvatarMeta;
    user.avatarMediaId = newAvatarId;
  }

  state.users[input.username] = user;
  saveLocalState(state);
  return { ok: true, user: toPublicUser(user) };
}

export async function changeUserPin(input: {
  username: string;
  currentPin: string;
  newPin: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{6}$/.test(input.currentPin)) {
    return { ok: false, error: "PIN lama wajib 6 digit angka." };
  }
  if (!/^\d{6}$/.test(input.newPin)) {
    return { ok: false, error: "PIN baru wajib 6 digit angka." };
  }
  if (input.currentPin === input.newPin) {
    return { ok: false, error: "PIN baru tidak boleh sama dengan PIN lama." };
  }

  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(input.username)}&limit=1`
    );
    if (!res.ok || !res.data?.[0]) {
      return { ok: false, error: "Pengguna tidak ditemukan." };
    }
    const stored = mapUserRow(res.data[0]);
    if (!verifyUserPin(input.currentPin, stored.pinHash)) {
      return { ok: false, error: "PIN lama salah." };
    }

    const nextHash = hashUserPin(input.newPin);
    const patch = await supabaseRest(
      `/sc_users?username=eq.${encodeURIComponent(input.username)}`,
      { method: "PATCH", body: JSON.stringify({ pin_hash: nextHash }) }
    );
    if (!patch.ok) {
      return { ok: false, error: patch.error ?? "Gagal memperbarui PIN." };
    }
    invalidateUsersCache();
    return { ok: true };
  }

  const state = loadLocalState();
  const user = state.users[input.username];
  if (!user) return { ok: false, error: "Pengguna tidak ditemukan." };
  if (!verifyUserPin(input.currentPin, user.pinHash)) {
    return { ok: false, error: "PIN lama salah." };
  }
  user.pinHash = hashUserPin(input.newPin);
  state.users[input.username] = user;
  saveLocalState(state);
  return { ok: true };
}

/* ==================== 24H STATUS ==================== */

export async function listActiveStatuses(): Promise<SecondChatStatus[]> {
  const now = Date.now();

  if (isSupabaseEnabled()) {
    const [uRes, sRes] = await Promise.all([
      supabaseRest<DbUserRow[]>("/sc_users?select=*"),
      supabaseRest<DbStatusRow[]>(
        `/sc_statuses?expires_at=gt.${now}&order=created_at.asc`
      ),
    ]);
    const usersMap: Record<string, StoredUser> = {};
    if (uRes.ok && uRes.data) {
      for (const r of uRes.data) usersMap[r.username] = mapUserRow(r);
    }
    return (sRes.ok && sRes.data ? sRes.data : []).map((s) => ({
      id: s.id,
      username: s.username,
      text: decryptText(s.cipher_text, deriveStatusKey(s.id)),
      bgColor: s.bg_color,
      mediaId: s.media_id ?? undefined,
      mediaType: s.media_type ?? undefined,
      mediaMime: s.media_mime ?? undefined,
      createdAt: Number(s.created_at),
      expiresAt: Number(s.expires_at),
      viewedBy: Array.isArray(s.viewed_by) ? s.viewed_by : [],
      user: usersMap[s.username] ? toPublicUser(usersMap[s.username]) : undefined,
    }));
  }

  const state = loadLocalState();
  return (state.statuses ?? [])
    .filter((s) => s.expiresAt > now)
    .map((s) => ({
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
      user: state.users[s.username]
        ? toPublicUser(state.users[s.username])
        : undefined,
    }))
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
  const cleanText = input.text.trim().slice(0, 700);
  if (!cleanText && !input.mediaBuffer) {
    return { ok: false, error: "Isi teks atau lampirkan foto/video status." };
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  let mediaId: string | undefined;
  let mediaMeta: MediaMeta | undefined;

  if (input.mediaBuffer && input.mediaMime && input.mediaType) {
    const mId = crypto.randomUUID();
    const safeName =
      (input.mediaFileName ?? input.mediaType)
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 60) || input.mediaType;
    const mediaKey = deriveMediaKey(mId);
    const enc = encryptBuffer(input.mediaBuffer, mediaKey);
    const storagePath = await storeEncryptedBytes(mId, enc);
    mediaId = mId;
    mediaMeta = {
      id: mId,
      mimeType: input.mediaMime,
      encryptedFileName: encryptText(safeName, mediaKey),
      mediaType: input.mediaType,
      size: input.mediaBuffer.length,
      encryptedSize: enc.length,
      createdAt: now,
      owner: input.username,
      recipient: "*",
      isShared: true,
      storagePath,
    };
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

  if (isSupabaseEnabled()) {
    if (mediaMeta) {
      await supabaseRest("/sc_media", {
        method: "POST",
        body: JSON.stringify({
          id: mediaMeta.id,
          mime_type: mediaMeta.mimeType,
          encrypted_file_name: mediaMeta.encryptedFileName,
          media_type: mediaMeta.mediaType,
          size: mediaMeta.size,
          encrypted_size: mediaMeta.encryptedSize,
          created_at: mediaMeta.createdAt,
          owner: mediaMeta.owner,
          recipient: "*",
          is_shared: true,
          storage_path: mediaMeta.storagePath,
        }),
      });
    }

    const insert = await supabaseRest("/sc_statuses", {
      method: "POST",
      body: JSON.stringify({
        id: stored.id,
        username: stored.username,
        cipher_text: stored.cipherText,
        bg_color: stored.bgColor,
        media_id: stored.mediaId ?? null,
        media_type: stored.mediaType ?? null,
        media_mime: stored.mediaMime ?? null,
        created_at: stored.createdAt,
        expires_at: stored.expiresAt,
        viewed_by: [],
      }),
    });
    if (!insert.ok) {
      return { ok: false, error: insert.error ?? "Gagal membuat status." };
    }
    const uRes = await supabaseRest<DbUserRow[]>(
      `/sc_users?username=eq.${encodeURIComponent(input.username)}&limit=1`
    );
    const user = uRes.data?.[0] ? toPublicUser(mapUserRow(uRes.data[0])) : undefined;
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
        user,
      },
    };
  }

  const state = loadLocalState();
  const user = state.users[input.username];
  if (!user) return { ok: false, error: "Pengguna tidak ditemukan." };
  if (mediaMeta && mediaId) state.media[mediaId] = mediaMeta;
  state.statuses = (state.statuses ?? []).filter((s) => s.expiresAt > now);
  state.statuses.push(stored);
  saveLocalState(state);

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
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbStatusRow[]>(
      `/sc_statuses?id=eq.${encodeURIComponent(statusId)}&limit=1`
    );
    const target = res.data?.[0];
    if (!target || target.username === viewer) return;
    const viewed = Array.isArray(target.viewed_by) ? target.viewed_by : [];
    if (viewed.includes(viewer)) return;
    viewed.push(viewer);
    await supabaseRest(
      `/sc_statuses?id=eq.${encodeURIComponent(statusId)}`,
      { method: "PATCH", body: JSON.stringify({ viewed_by: viewed }) }
    );
    return;
  }

  const state = loadLocalState();
  const target = (state.statuses ?? []).find((s) => s.id === statusId);
  if (!target || target.username === viewer) return;
  if (target.viewedBy.includes(viewer)) return;
  target.viewedBy.push(viewer);
  saveLocalState(state);
}

export async function deleteStatus(
  statusId: string,
  actor: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbStatusRow[]>(
      `/sc_statuses?id=eq.${encodeURIComponent(statusId)}&limit=1`
    );
    const target = res.data?.[0];
    if (!target) return { ok: false, error: "Status tidak ditemukan." };
    if (target.username !== actor) {
      return { ok: false, error: "Hanya pemilik yang bisa menghapus status." };
    }
    await supabaseRest(
      `/sc_statuses?id=eq.${encodeURIComponent(statusId)}`,
      { method: "DELETE" }
    );
    return { ok: true };
  }

  const state = loadLocalState();
  const idx = (state.statuses ?? []).findIndex((s) => s.id === statusId);
  if (idx === -1) return { ok: false, error: "Status tidak ditemukan." };
  if (state.statuses[idx].username !== actor) {
    return { ok: false, error: "Hanya pemilik yang bisa menghapus status." };
  }
  state.statuses.splice(idx, 1);
  saveLocalState(state);
  return { ok: true };
}
