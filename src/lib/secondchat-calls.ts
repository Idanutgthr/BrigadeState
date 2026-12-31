import crypto from "crypto";
import fs from "fs";
import path from "path";
import { isSupabaseEnabled, supabaseRest } from "@/lib/supabase";

export type CallMode = "audio" | "video";
export type CallStatus = "ringing" | "accepted" | "rejected" | "ended" | "missed";

export interface CallRecord {
  id: string;
  caller: string;
  callee: string;
  mode: CallMode;
  status: CallStatus;
  offer: RTCSessionDescriptionInit | null;
  answer: RTCSessionDescriptionInit | null;
  callerCandidates: RTCIceCandidateInit[];
  calleeCandidates: RTCIceCandidateInit[];
  createdAt: number;
  updatedAt: number;
}

interface DbCallRow {
  id: string;
  caller: string;
  callee: string;
  mode: CallMode;
  status: CallStatus;
  offer: RTCSessionDescriptionInit | null;
  answer: RTCSessionDescriptionInit | null;
  caller_candidates: RTCIceCandidateInit[] | null;
  callee_candidates: RTCIceCandidateInit[] | null;
  created_at: number | string;
  updated_at: number | string;
}

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");
const CALLS_FILE = path.join(DATA_ROOT, "calls.json");
const RING_TIMEOUT_MS = 60_000;

function mapRow(r: DbCallRow): CallRecord {
  return {
    id: r.id,
    caller: r.caller,
    callee: r.callee,
    mode: r.mode === "video" ? "video" : "audio",
    status: r.status,
    offer: r.offer ?? null,
    answer: r.answer ?? null,
    callerCandidates: Array.isArray(r.caller_candidates) ? r.caller_candidates : [],
    calleeCandidates: Array.isArray(r.callee_candidates) ? r.callee_candidates : [],
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function loadLocalCalls(): CallRecord[] {
  try {
    if (fs.existsSync(CALLS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CALLS_FILE, "utf8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveLocalCalls(calls: CallRecord[]) {
  try {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    fs.writeFileSync(CALLS_FILE, JSON.stringify(calls.slice(-50)), "utf8");
  } catch {
    // ignore
  }
}

export async function createCallRecord(input: {
  caller: string;
  callee: string;
  mode: CallMode;
  offer: RTCSessionDescriptionInit;
}): Promise<{ ok: true; call: CallRecord } | { ok: false; error: string }> {
  const now = Date.now();
  const record: CallRecord = {
    id: crypto.randomUUID(),
    caller: input.caller,
    callee: input.callee,
    mode: input.mode,
    status: "ringing",
    offer: input.offer,
    answer: null,
    callerCandidates: [],
    calleeCandidates: [],
    createdAt: now,
    updatedAt: now,
  };

  if (isSupabaseEnabled()) {
    const res = await supabaseRest("/sc_calls", {
      method: "POST",
      body: JSON.stringify({
        id: record.id,
        caller: record.caller,
        callee: record.callee,
        mode: record.mode,
        status: record.status,
        offer: record.offer,
        answer: null,
        caller_candidates: [],
        callee_candidates: [],
        created_at: record.createdAt,
        updated_at: record.updatedAt,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: res.error ?? "Gagal memulai panggilan." };
    }
    return { ok: true, call: record };
  }

  const all = loadLocalCalls();
  all.push(record);
  saveLocalCalls(all);
  return { ok: true, call: record };
}

export async function getCallById(id: string): Promise<CallRecord | null> {
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbCallRow[]>(
      `/sc_calls?id=eq.${encodeURIComponent(id)}&limit=1`
    );
    return res.ok && res.data?.[0] ? mapRow(res.data[0]) : null;
  }

  return loadLocalCalls().find((c) => c.id === id) ?? null;
}

export async function getIncomingRingingCall(
  username: string
): Promise<CallRecord | null> {
  const cutoff = Date.now() - RING_TIMEOUT_MS;
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<DbCallRow[]>(
      `/sc_calls?callee=eq.${encodeURIComponent(username)}&status=eq.ringing&created_at=gt.${cutoff}&order=created_at.desc&limit=1`
    );
    return res.ok && res.data?.[0] ? mapRow(res.data[0]) : null;
  }

  const matches = loadLocalCalls()
    .filter(
      (c) => c.callee === username && c.status === "ringing" && c.createdAt > cutoff
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  return matches[0] ?? null;
}

export async function updateCallRecord(input: {
  id: string;
  actor: string;
  action: "accept" | "reject" | "end" | "ice";
  answer?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  candidates?: RTCIceCandidateInit[];
}): Promise<{ ok: true; call: CallRecord } | { ok: false; error: string }> {
  const existing = await getCallById(input.id);
  if (!existing) {
    return { ok: false, error: "Panggilan tidak ditemukan." };
  }
  if (existing.caller !== input.actor && existing.callee !== input.actor) {
    return { ok: false, error: "Tidak diizinkan mengakses panggilan ini." };
  }

  const now = Date.now();
  const patchDb: Record<string, unknown> = { updated_at: now };

  if (input.action === "accept") {
    if (existing.callee !== input.actor || !input.answer) {
      return { ok: false, error: "Tidak dapat menerima panggilan." };
    }
    existing.status = "accepted";
    existing.answer = input.answer;
    patchDb.status = "accepted";
    patchDb.answer = input.answer;
  } else if (input.action === "reject") {
    existing.status = "rejected";
    patchDb.status = "rejected";
  } else if (input.action === "end") {
    existing.status = "ended";
    patchDb.status = "ended";
  } else if (input.action === "ice") {
    const incoming = [
      ...(input.candidate ? [input.candidate] : []),
      ...(Array.isArray(input.candidates) ? input.candidates : []),
    ];
    if (incoming.length > 0) {
      const mergeUnique = (
        prev: RTCIceCandidateInit[],
        next: RTCIceCandidateInit[]
      ) => {
        const seen = new Set(prev.map((c) => JSON.stringify(c)));
        const merged = [...prev];
        for (const c of next) {
          const k = JSON.stringify(c);
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(c);
          }
        }
        return merged;
      };

      if (existing.caller === input.actor) {
        existing.callerCandidates = mergeUnique(existing.callerCandidates, incoming);
        patchDb.caller_candidates = existing.callerCandidates;
      } else {
        existing.calleeCandidates = mergeUnique(existing.calleeCandidates, incoming);
        patchDb.callee_candidates = existing.calleeCandidates;
      }
    }
  }

  existing.updatedAt = now;

  if (isSupabaseEnabled()) {
    const res = await supabaseRest(
      `/sc_calls?id=eq.${encodeURIComponent(input.id)}`,
      { method: "PATCH", body: JSON.stringify(patchDb) }
    );
    if (!res.ok) {
      return { ok: false, error: res.error ?? "Gagal memperbarui panggilan." };
    }
    return { ok: true, call: existing };
  }

  const all = loadLocalCalls().map((c) => (c.id === existing.id ? existing : c));
  saveLocalCalls(all);
  return { ok: true, call: existing };
}
