import crypto from "crypto";
import fs from "fs";
import path from "path";
import * as webpush from "web-push";
import { isSupabaseEnabled, supabaseRest } from "@/lib/supabase";

export interface PushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface StoredSubscription {
  id: string;
  username: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: number;
}

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");
const SUBS_FILE = path.join(DATA_ROOT, "push-subs.json");

export function getVapidConfig(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} | null {
  const publicKey = (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ??
    process.env.VAPID_PUBLIC_KEY ??
    ""
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  const subject = (
    process.env.VAPID_SUBJECT ?? "mailto:admin@brigadestate.local"
  ).trim();

  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

function loadLocalSubs(): StoredSubscription[] {
  try {
    if (fs.existsSync(SUBS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, "utf8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveLocalSubs(subs: StoredSubscription[]) {
  try {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    fs.writeFileSync(SUBS_FILE, JSON.stringify(subs, null, 2), "utf8");
  } catch {
    // ignore
  }
}

export async function savePushSubscription(
  username: string,
  sub: PushSubscriptionInput
): Promise<{ ok: boolean; error?: string }> {
  const id = crypto
    .createHash("sha256")
    .update(sub.endpoint)
    .digest("hex")
    .slice(0, 32);

  const record: StoredSubscription = {
    id,
    username,
    endpoint: sub.endpoint,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    createdAt: Date.now(),
  };

  if (isSupabaseEnabled()) {
    const res = await supabaseRest("/sc_push_subscriptions?on_conflict=endpoint", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        id: record.id,
        username: record.username,
        endpoint: record.endpoint,
        p256dh: record.p256dh,
        auth: record.auth,
        created_at: record.createdAt,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error ?? "Gagal menyimpan langganan notifikasi.",
      };
    }
    return { ok: true };
  }

  const all = loadLocalSubs().filter((s) => s.endpoint !== record.endpoint);
  all.push(record);
  saveLocalSubs(all);
  return { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  if (isSupabaseEnabled()) {
    await supabaseRest(
      `/sc_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
      { method: "DELETE" }
    );
    return;
  }

  const all = loadLocalSubs().filter((s) => s.endpoint !== endpoint);
  saveLocalSubs(all);
}

async function listSubscriptionsForUser(
  username: string
): Promise<StoredSubscription[]> {
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<
      Array<{
        id: string;
        username: string;
        endpoint: string;
        p256dh: string;
        auth: string;
        created_at: number | string;
      }>
    >(
      `/sc_push_subscriptions?username=eq.${encodeURIComponent(username)}`
    );
    if (!res.ok || !res.data) return [];
    return res.data.map((r) => ({
      id: r.id,
      username: r.username,
      endpoint: r.endpoint,
      p256dh: r.p256dh,
      auth: r.auth,
      createdAt: Number(r.created_at),
    }));
  }

  return loadLocalSubs().filter((s) => s.username === username);
}

/**
 * Sends a discreet Web Push notification (does NOT include raw secret chat text).
 * Best-effort & non-blocking. Automatically cleans up expired endpoints.
 */
export async function sendPushNotificationToUser(input: {
  recipientUsername: string;
  senderDisplayName: string;
  mediaType?: "image" | "video" | "audio" | "file";
  customBody?: string;
  tag?: string;
}): Promise<void> {
  const vapid = getVapidConfig();
  if (!vapid) return;

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const subs = await listSubscriptionsForUser(input.recipientUsername);
    if (subs.length === 0) return;

    const kindLabel =
      input.customBody ??
      (input.mediaType === "image"
        ? "Mengirim foto"
        : input.mediaType === "video"
        ? "Mengirim video"
        : input.mediaType === "audio"
        ? "Mengirim pesan suara"
        : input.mediaType === "file"
        ? "Mengirim file"
        : "Pesan baru masuk");

    const payload = JSON.stringify({
      title: input.senderDisplayName,
      body: `${kindLabel} · Ketuk untuk membuka`,
      tag: input.tag ?? `sc-${input.recipientUsername}`,
      url: "/",
    });

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payload
          );
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" &&
            err !== null &&
            "statusCode" in err &&
            typeof (err as { statusCode?: unknown }).statusCode === "number"
              ? (err as { statusCode: number }).statusCode
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await removePushSubscription(sub.endpoint);
          }
        }
      })
    );
  } catch {
    // Never break message sending because of push failures
  }
}
