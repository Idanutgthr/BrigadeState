import crypto from "crypto";
import fs from "fs";
import path from "path";

export type SecondChatUsername = "wildan" | "betha";

export interface SecondChatAccount {
  username: SecondChatUsername;
  displayName: string;
  bio: string;
  avatarColor: string;
  initials: string;
}

export const SECONDCHAT_ACCOUNTS: Record<SecondChatUsername, SecondChatAccount> = {
  wildan: {
    username: "wildan",
    displayName: "Wildan",
    bio: "Ada di Brigade State",
    avatarColor: "#00a884",
    initials: "W",
  },
  betha: {
    username: "betha",
    displayName: "Betha",
    bio: "Ada di Brigade State",
    avatarColor: "#e17076",
    initials: "B",
  },
};

export interface SecondChatMessage {
  id: string;
  from: SecondChatUsername;
  to: SecondChatUsername;
  text: string;
  timestamp: number;
  read: boolean;
  mediaId?: string;
  mediaType?: "image" | "video";
  mediaMime?: string;
  mediaName?: string;
  mediaSize?: number;
}

interface MediaMeta {
  id: string;
  mimeType: string;
  fileName: string;
  mediaType: "image" | "video";
  size: number;
  createdAt: number;
  owner: SecondChatUsername;
}

interface StoreState {
  messages: SecondChatMessage[];
  media: Record<string, MediaMeta>;
}

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");

const DB_FILE = path.join(DATA_ROOT, "messages.json");
const MEDIA_DIR = path.join(DATA_ROOT, "media");

const globalCache = globalThis as unknown as {
  __secondChatState?: StoreState;
  __secondChatBuffers?: Map<string, Buffer>;
};

const memoryBuffers =
  globalCache.__secondChatBuffers ?? new Map<string, Buffer>();
globalCache.__secondChatBuffers = memoryBuffers;

export function isValidUsername(value: unknown): value is SecondChatUsername {
  return value === "wildan" || value === "betha";
}

export function normalizeUsername(value: unknown): SecondChatUsername | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return isValidUsername(normalized) ? normalized : null;
}

export function getPeerUsername(username: SecondChatUsername): SecondChatUsername {
  return username === "wildan" ? "betha" : "wildan";
}

function ensureDirs() {
  try {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  } catch {
    // Graceful fallback to memory-only if filesystem is unavailable
  }
}

function createInitialState(): StoreState {
  const now = Date.now();
  return {
    messages: [
      {
        id: "welcome-1",
        from: "wildan",
        to: "betha",
        text: "Halo Betha, selamat datang di SecondChat 👋",
        timestamp: now - 1000 * 60 * 8,
        read: true,
      },
      {
        id: "welcome-2",
        from: "betha",
        to: "wildan",
        text: "Hai Wildan! Keren banget tampilannya mirip WhatsApp asli ✨",
        timestamp: now - 1000 * 60 * 5,
        read: true,
      },
    ],
    media: {},
  };
}

function loadState(): StoreState {
  if (globalCache.__secondChatState) {
    return globalCache.__secondChatState;
  }

  ensureDirs();
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, "utf8");
      const parsed = JSON.parse(raw) as StoreState;
      if (Array.isArray(parsed.messages) && parsed.media) {
        globalCache.__secondChatState = parsed;
        return parsed;
      }
    }
  } catch {
    // Fallback to initial state
  }

  const fresh = createInitialState();
  globalCache.__secondChatState = fresh;
  saveState(fresh);
  return fresh;
}

function saveState(state: StoreState) {
  globalCache.__secondChatState = state;
  try {
    ensureDirs();
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Keep state in memory if write fails
  }
}

export function getConversation(username: SecondChatUsername): {
  messages: SecondChatMessage[];
  peer: SecondChatAccount;
  me: SecondChatAccount;
  unreadFromPeer: number;
} {
  const state = loadState();
  const peerUsername = getPeerUsername(username);
  const messages = state.messages
    .filter(
      (m) =>
        (m.from === username && m.to === peerUsername) ||
        (m.from === peerUsername && m.to === username)
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  const unreadFromPeer = messages.filter(
    (m) => m.from === peerUsername && !m.read
  ).length;

  return {
    messages,
    me: SECONDCHAT_ACCOUNTS[username],
    peer: SECONDCHAT_ACCOUNTS[peerUsername],
    unreadFromPeer,
  };
}

export function markConversationRead(reader: SecondChatUsername): void {
  const state = loadState();
  let changed = false;
  for (const msg of state.messages) {
    if (msg.to === reader && !msg.read) {
      msg.read = true;
      changed = true;
    }
  }
  if (changed) {
    saveState(state);
  }
}

export function addMessage(input: {
  from: SecondChatUsername;
  text: string;
  mediaId?: string;
}): SecondChatMessage {
  const state = loadState();
  const to = getPeerUsername(input.from);
  const message: SecondChatMessage = {
    id: crypto.randomUUID(),
    from: input.from,
    to,
    text: input.text.trim().slice(0, 4096),
    timestamp: Date.now(),
    read: false,
  };

  if (input.mediaId && state.media[input.mediaId]) {
    const meta = state.media[input.mediaId];
    message.mediaId = meta.id;
    message.mediaType = meta.mediaType;
    message.mediaMime = meta.mimeType;
    message.mediaName = meta.fileName;
    message.mediaSize = meta.size;
  }

  state.messages.push(message);
  // Keep latest 500 messages to stay lightweight
  if (state.messages.length > 500) {
    state.messages = state.messages.slice(-500);
  }
  saveState(state);
  return message;
}

export function saveMediaFile(input: {
  owner: SecondChatUsername;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  mediaType: "image" | "video";
}): MediaMeta {
  const state = loadState();
  const id = crypto.randomUUID();
  const safeName = input.fileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);

  const meta: MediaMeta = {
    id,
    mimeType: input.mimeType,
    fileName: safeName || (input.mediaType === "image" ? "image" : "video"),
    mediaType: input.mediaType,
    size: input.buffer.length,
    createdAt: Date.now(),
    owner: input.owner,
  };

  memoryBuffers.set(id, input.buffer);
  try {
    ensureDirs();
    fs.writeFileSync(path.join(MEDIA_DIR, id), input.buffer);
  } catch {
    // Stay in memory buffer
  }

  state.media[id] = meta;
  saveState(state);
  return meta;
}

export function getMediaFile(id: string): { meta: MediaMeta; buffer: Buffer } | null {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const state = loadState();
  const meta = state.media[id];
  if (!meta) return null;

  const mem = memoryBuffers.get(id);
  if (mem) {
    return { meta, buffer: mem };
  }

  try {
    const filePath = path.join(MEDIA_DIR, id);
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      memoryBuffers.set(id, buffer);
      return { meta, buffer };
    }
  } catch {
    return null;
  }

  return null;
}
