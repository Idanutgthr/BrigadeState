import { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

export class OpenWAConfigError extends Error {
  constructor(message = "OpenWA belum dikonfigurasi.") {
    super(message);
    this.name = "OpenWAConfigError";
  }
}

export function getOpenWAConfig() {
  const baseUrl = (process.env.OPENWA_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.OPENWA_API_KEY ?? "").trim();
  const defaultSessionId = (process.env.OPENWA_SESSION_ID ?? "").trim();

  if (!baseUrl || !apiKey) {
    return null;
  }

  // Ensure valid HTTP(S) URL
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
  } catch {
    return null;
  }

  return { baseUrl, apiKey, defaultSessionId };
}

export function requireBrigadeAuth(request: NextRequest): boolean {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  try {
    return verifySessionToken(token);
  } catch {
    return false;
  }
}

export function normalizeChatId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Already a valid JID
  if (/^[a-zA-Z0-9._-]+@(c\.us|g\.us|s\.whatsapp\.net|lid)$/.test(trimmed)) {
    return trimmed;
  }

  // Raw phone number -> Indonesian/international digits
  let digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 16) return null;

  // Convert local Indonesian 08xxx to 628xxx
  if (digits.startsWith("0")) {
    digits = "62" + digits.slice(1);
  }

  return `${digits}@c.us`;
}

export function isValidSessionId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

interface OpenWARequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function openwaFetch<T = unknown>(
  path: string,
  options: OpenWARequestOptions = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const config = getOpenWAConfig();
  if (!config) {
    throw new OpenWAConfigError();
  }

  const { timeoutMs = 15_000, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const response = await fetch(`${config.baseUrl}${normalizedPath}`, {
      ...rest,
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.apiKey,
        Authorization: `Bearer ${config.apiKey}`,
        ...(headers ?? {}),
      },
    });

    const text = await response.text();
    let parsed: T | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const errObj = parsed as { message?: string; error?: string } | null;
      return {
        ok: false,
        status: response.status,
        data: parsed,
        error:
          errObj?.message ||
          errObj?.error ||
          `OpenWA merespons HTTP ${response.status}`,
      };
    }

    return { ok: true, status: response.status, data: parsed };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      data: null,
      error: isAbort
        ? "Koneksi ke server OpenWA timeout."
        : "Tidak dapat terhubung ke server OpenWA.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalizes different OpenWA response envelopes ({ data: [...] } vs [...])
 */
export function unwrapArray<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as T[];
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.chats)) return obj.chats as T[];
    if (Array.isArray(obj.messages)) return obj.messages as T[];
    if (Array.isArray(obj.sessions)) return obj.sessions as T[];
  }
  return [];
}

export function extractTimestampMs(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 10_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === "string") {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum < 10_000_000_000 ? asNum * 1000 : asNum;
    }
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}
