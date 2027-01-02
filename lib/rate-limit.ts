// Pembatas permintaan sederhana di memori server (satu proses Node di Hostinger).
// Cukup untuk menahan iseng dan pengunduhan massal; bukan pengganti batas di database.

const buckets = new Map<string, number[]>();
const MAX_KEYS = 10_000;

/** true = boleh, false = sudah melewati `limit` permintaan dalam `windowMs`. */
export function takeRateLimit(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > MAX_KEYS) {
    for (const [bucketKey, times] of buckets) {
      if (times.every((time) => now - time >= windowMs)) buckets.delete(bucketKey);
      if (buckets.size <= MAX_KEYS / 2) break;
    }
  }
  return true;
}

/** Alamat IP pengunjung dari header proxy (Hostinger / Cloudflare), atau "unknown". */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Hanya untuk tes. */
export function resetRateLimits() {
  buckets.clear();
}
