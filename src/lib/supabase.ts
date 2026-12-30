const SUPABASE_BUCKET = "secondchat-media";

export function getSupabaseConfig(): { url: string; key: string } | null {
  const rawUrl = (process.env.SUPABASE_URL ?? "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!rawUrl || !key) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    // Always normalize to origin (strips accidental /rest/v1, /storage/v1, or trailing slashes)
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}

export function isSupabaseEnabled(): boolean {
  return getSupabaseConfig() !== null;
}

function buildAuthHeaders(key: string, extra?: Record<string, string>) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...(extra ?? {}),
  };
}

export async function supabaseRest<T = unknown>(
  pathWithQuery: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const config = getSupabaseConfig();
  if (!config) {
    return {
      ok: false,
      status: 500,
      data: null,
      error: "SUPABASE_NOT_CONFIGURED",
    };
  }

  const normalizedPath = pathWithQuery.startsWith("/")
    ? pathWithQuery
    : `/${pathWithQuery}`;

  try {
    const res = await fetch(`${config.url}/rest/v1${normalizedPath}`, {
      ...options,
      cache: "no-store",
      headers: buildAuthHeaders(config.key, {
        "Content-Type": "application/json",
        ...((options.headers as Record<string, string>) ?? {}),
      }),
    });

    const text = await res.text();
    let parsed: T | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const errObj = parsed as { message?: string; error?: string } | null;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: errObj?.message || errObj?.error || `Supabase HTTP ${res.status}`,
      };
    }

    return { ok: true, status: res.status, data: parsed };
  } catch {
    return {
      ok: false,
      status: 502,
      data: null,
      error: "Gagal terhubung ke Supabase.",
    };
  }
}

export async function supabaseStorageUpload(
  objectPath: string,
  buffer: Buffer,
  contentType = "application/octet-stream"
): Promise<boolean> {
  const config = getSupabaseConfig();
  if (!config) return false;

  const cleanPath = objectPath.replace(/^\/+/, "");
  try {
    const res = await fetch(
      `${config.url}/storage/v1/object/${SUPABASE_BUCKET}/${cleanPath}`,
      {
        method: "POST",
        cache: "no-store",
        headers: buildAuthHeaders(config.key, {
          "Content-Type": contentType,
          "x-upsert": "true",
        }),
        body: new Uint8Array(buffer),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function supabaseStorageDownload(
  objectPath: string
): Promise<Buffer | null> {
  const config = getSupabaseConfig();
  if (!config) return null;

  const cleanPath = objectPath.replace(/^\/+/, "");
  try {
    const res = await fetch(
      `${config.url}/storage/v1/object/${SUPABASE_BUCKET}/${cleanPath}`,
      {
        method: "GET",
        cache: "no-store",
        headers: buildAuthHeaders(config.key),
      }
    );
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}
