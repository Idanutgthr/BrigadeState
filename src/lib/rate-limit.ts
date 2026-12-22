interface AttemptRecord {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000; // 1 minute
const MAX_ATTEMPTS = 5;

const globalStore = globalThis as unknown as {
  __brigadeRateLimit?: Map<string, AttemptRecord>;
};

const attempts =
  globalStore.__brigadeRateLimit ?? new Map<string, AttemptRecord>();
globalStore.__brigadeRateLimit = attempts;

function cleanupExpired(now: number) {
  if (attempts.size < 200) return;
  for (const [key, record] of attempts.entries()) {
    if (record.resetAt <= now) {
      attempts.delete(key);
    }
  }
}

export function checkRateLimit(identifier: string): {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
} {
  const now = Date.now();
  cleanupExpired(now);

  const existing = attempts.get(identifier);
  if (!existing || existing.resetAt <= now) {
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS };
  }

  if (existing.count >= MAX_ATTEMPTS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_ATTEMPTS - existing.count),
  };
}

export function recordFailedAttempt(identifier: string): void {
  const now = Date.now();
  const existing = attempts.get(identifier);
  if (!existing || existing.resetAt <= now) {
    attempts.set(identifier, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    existing.count += 1;
    attempts.set(identifier, existing);
  }
}

export function clearAttempts(identifier: string): void {
  attempts.delete(identifier);
}
