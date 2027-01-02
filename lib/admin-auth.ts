// Cek token aplikasi (login Google di carifotoku.com/app) dari server website.
// Token ditandatangani Edge Function Supabase; keasliannya dicek dengan memanggil app-data,
// jadi website tidak perlu menyimpan kunci tanda tangan. Server saja.
import { createHash } from "node:crypto";

// Sama dengan akun admin di aplikasi HP (Panel Admin). Tidak dikirim ke browser.
const ADMIN_EMAILS = new Set(["zdnsyh10@gmail.com"]);

const VERIFY_TTL_MS = 5 * 60_000;
const verified = new Map<string, { email: string; at: number }>();

export function isAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email) && ADMIN_EMAILS.has(String(email).trim().toLowerCase());
}

function functionUrl(name: string): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  return base ? `${base}/functions/v1/${name}` : null;
}

async function callAppData(appToken: string, action: string): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const url = functionUrl("app-data");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  if (!url || !anonKey) return { ok: false, data: {} };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      body: JSON.stringify({ appToken, action }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, data };
  } catch {
    return { ok: false, data: {} };
  }
}

/** Email di dalam token (belum tentu asli; pakai setelah app-data menerimanya). */
export function emailFromAppToken(appToken: string): string | null {
  const payload = appToken.split(".")[0];
  if (!payload) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof data.email === "string" ? data.email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Email pemilik token kalau tokennya asli dan belum habis, atau null. */
export async function verifyAppToken(appToken: unknown): Promise<string | null> {
  if (typeof appToken !== "string" || appToken.length < 20 || appToken.length > 4000) return null;
  const key = createHash("sha256").update(appToken).digest("hex");
  const cached = verified.get(key);
  if (cached && Date.now() - cached.at < VERIFY_TTL_MS) return cached.email;
  const email = emailFromAppToken(appToken);
  if (!email) return null;
  const result = await callAppData(appToken, "me");
  if (!result.ok) return null;
  verified.set(key, { email, at: Date.now() });
  if (verified.size > 500) verified.clear();
  return email;
}

/** ID sesi milik pemilik token (lewat app-data my-sessions), atau null kalau token ditolak. */
export async function ownedSessionIds(appToken: unknown): Promise<number[] | null> {
  if (typeof appToken !== "string" || appToken.length < 20) return null;
  const result = await callAppData(appToken, "my-sessions");
  if (!result.ok) return null;
  const sessions = Array.isArray(result.data.sessions) ? (result.data.sessions as Array<{ id?: unknown }>) : [];
  return sessions.map((s) => Number(s.id)).filter((id) => Number.isInteger(id) && id > 0);
}

/** Sidik pelapor (IP + rahasia server), supaya IP asli tidak disimpan. */
export function hashReporter(ip: string): string {
  return createHash("sha256")
    .update(`carifoto-report|${ip}|${process.env.SERVER_SECRET?.trim() || ""}`)
    .digest("hex")
    .slice(0, 40);
}
