import fs from "fs";
import path from "path";
import {
  decryptText,
  deriveMediaKey,
  encryptText,
} from "@/lib/secondchat-crypto";
import { isSupabaseEnabled, supabaseRest } from "@/lib/supabase";

const FACE_ROW_ID = "primary";
const DESCRIPTOR_LENGTH = 128;
const MATCH_THRESHOLD = 0.48; // strict Euclidean distance threshold

const DATA_ROOT = process.env.VERCEL
  ? path.join("/tmp", ".secondchat-data")
  : path.join(process.cwd(), ".secondchat-data");
const FACE_FILE = path.join(DATA_ROOT, "face-auth.json");

interface StoredFaceRecord {
  id: string;
  encrypted_descriptor: string;
  created_at: number | string;
  updated_at: number | string;
}

function getFaceKey(): Buffer {
  return deriveMediaKey("brigadestate:face-auth:v1");
}

export function isValidDescriptor(value: unknown): value is number[] {
  if (!Array.isArray(value) || value.length !== DESCRIPTOR_LENGTH) {
    return false;
  }
  return value.every(
    (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 10
  );
}

function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < DESCRIPTOR_LENGTH; i += 1) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

function readLocalFile(): string | null {
  try {
    if (fs.existsSync(FACE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FACE_FILE, "utf8")) as {
        encrypted_descriptor?: string;
      };
      return typeof parsed.encrypted_descriptor === "string"
        ? parsed.encrypted_descriptor
        : null;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeLocalFile(encrypted: string): void {
  try {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    fs.writeFileSync(
      FACE_FILE,
      JSON.stringify({
        id: FACE_ROW_ID,
        encrypted_descriptor: encrypted,
        updated_at: Date.now(),
      }),
      "utf8"
    );
  } catch {
    // ignore
  }
}

function deleteLocalFile(): void {
  try {
    if (fs.existsSync(FACE_FILE)) {
      fs.unlinkSync(FACE_FILE);
    }
  } catch {
    // ignore
  }
}

async function loadEncryptedDescriptors(): Promise<string | null> {
  if (isSupabaseEnabled()) {
    const res = await supabaseRest<StoredFaceRecord[]>(
      `/sc_face_auth?id=eq.${FACE_ROW_ID}&limit=1`
    );
    if (res.ok && res.data?.[0]?.encrypted_descriptor) {
      return res.data[0].encrypted_descriptor;
    }
    if (!res.ok) {
      // Fallback to local file if sc_face_auth table has not been created yet
      return readLocalFile();
    }
    return null;
  }

  return readLocalFile();
}

export async function getFaceEnrollmentStatus(): Promise<{
  enrolled: boolean;
  count: number;
}> {
  const encrypted = await loadEncryptedDescriptors();
  if (!encrypted) return { enrolled: false, count: 0 };

  try {
    const plain = decryptText(encrypted, getFaceKey());
    const parsed = JSON.parse(plain) as unknown;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidDescriptor);
      return { enrolled: valid.length > 0, count: valid.length };
    }
  } catch {
    // ignore corrupted data
  }
  return { enrolled: false, count: 0 };
}

export async function saveFaceDescriptor(
  descriptor: number[]
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (!isValidDescriptor(descriptor)) {
    return { ok: false, error: "Data vektor wajah tidak valid." };
  }

  const key = getFaceKey();
  let existing: number[][] = [];
  const prevEnc = await loadEncryptedDescriptors();
  if (prevEnc) {
    try {
      const parsed = JSON.parse(decryptText(prevEnc, key)) as unknown;
      if (Array.isArray(parsed)) {
        existing = parsed.filter(isValidDescriptor);
      }
    } catch {
      existing = [];
    }
  }

  // Keep up to 3 enrolled face samples (for better accuracy across lighting/angles)
  const nextList = [...existing, descriptor].slice(-3);
  const encrypted = encryptText(JSON.stringify(nextList), key);
  const now = Date.now();

  if (isSupabaseEnabled()) {
    const res = await supabaseRest("/sc_face_auth?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        id: FACE_ROW_ID,
        encrypted_descriptor: encrypted,
        created_at: now,
        updated_at: now,
      }),
    });
    if (!res.ok) {
      // Save locally as fallback so enrollment still works if SQL hasn't run yet
      writeLocalFile(encrypted);
      return { ok: true, count: nextList.length };
    }
    return { ok: true, count: nextList.length };
  }

  writeLocalFile(encrypted);
  return { ok: true, count: nextList.length };
}

export async function clearFaceDescriptors(): Promise<void> {
  if (isSupabaseEnabled()) {
    await supabaseRest(`/sc_face_auth?id=eq.${FACE_ROW_ID}`, {
      method: "DELETE",
    });
  }
  deleteLocalFile();
}

export async function verifyFaceDescriptor(candidate: number[]): Promise<{
  enrolled: boolean;
  matched: boolean;
  distance: number;
}> {
  const encrypted = await loadEncryptedDescriptors();
  if (!encrypted) {
    return { enrolled: false, matched: false, distance: 1 };
  }

  let stored: number[][] = [];
  try {
    const parsed = JSON.parse(decryptText(encrypted, getFaceKey())) as unknown;
    if (Array.isArray(parsed)) {
      stored = parsed.filter(isValidDescriptor);
    }
  } catch {
    return { enrolled: false, matched: false, distance: 1 };
  }

  if (stored.length === 0) {
    return { enrolled: false, matched: false, distance: 1 };
  }

  let minDistance = Infinity;
  for (const sample of stored) {
    const d = euclideanDistance(candidate, sample);
    if (d < minDistance) minDistance = d;
  }

  return {
    enrolled: true,
    matched: minDistance <= MATCH_THRESHOLD,
    distance: Number(minDistance.toFixed(4)),
  };
}
