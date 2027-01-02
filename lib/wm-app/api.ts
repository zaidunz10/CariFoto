// Panggilan ke server CariFoto (fungsi Supabase) untuk halaman fotografer /app.
// Memakai fungsi yang sama dengan aplikasi HP: app-session, app-data, session-manage, openrouter-scan.
// Tabel sessions & photos ditulis dengan kunci publik, persis seperti aplikasi.
import { supabase } from "../supabase";
import { extractOpenRouterContent, parseAiTags, VEHICLE_SCAN_PROMPT, type AiTags } from "./rules";

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const SUPABASE_ANON_KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
const APP_SESSION_KEY = "wmpro_web_app_session_v1";

export interface AppSession {
  token: string;
  email: string;
  /** Detik (epoch). */
  expiresAt: number;
}

export interface PhotographerProfile {
  name: string;
  email: string;
  credits: number;
}

export interface OwnedSession {
  id: number;
  location: string | null;
  session_date: string | null;
  drive_folder_id: string | null;
  deleted_at: string | null;
  created_at?: string | null;
  instagram_link?: string | null;
  total_photos?: number | null;
}

export class AppApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "AppApiError";
  }
}

export function isAppTokenError(error: unknown): boolean {
  return error instanceof AppApiError && (error.code === "APP_TOKEN_INVALID" || error.status === 401);
}

function functionUrl(name: string): string {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new AppApiError("Website belum disetel (alamat Supabase kosong).", 503, "NOT_CONFIGURED");
  }
  return `${SUPABASE_URL}/functions/v1/${name}`;
}

async function callFunction<T>(name: string, body: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(functionUrl(name), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new AppApiError("Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi.", 0, "NETWORK");
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new AppApiError(
      String(data.error ?? `Server menolak permintaan (kode ${response.status}).`),
      response.status,
      typeof data.code === "string" ? data.code : undefined,
    );
  }
  return data as T;
}

// ---- Token aplikasi (30 hari), disimpan di browser ----

export function loadAppSession(): AppSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = JSON.parse(window.localStorage.getItem(APP_SESSION_KEY) ?? "null");
    if (!raw || typeof raw.token !== "string" || typeof raw.email !== "string") return null;
    const expiresAt = Number(raw.expiresAt) || 0;
    // Dianggap habis 1 jam lebih awal, supaya tidak habis di tengah ekspor.
    if (expiresAt * 1000 - Date.now() < 60 * 60 * 1000) return null;
    return { token: raw.token, email: raw.email, expiresAt };
  } catch {
    return null;
  }
}

export function saveAppSession(session: AppSession) {
  window.localStorage.setItem(APP_SESSION_KEY, JSON.stringify(session));
}

export function clearAppSession() {
  window.localStorage.removeItem(APP_SESSION_KEY);
}

/** ID token Google -> token aplikasi (fungsi app-session, sama dengan aplikasi HP). */
export async function exchangeGoogleIdToken(idToken: string): Promise<AppSession> {
  const data = await callFunction<{ token?: string; email?: string; expiresAt?: number }>("app-session", { idToken });
  if (!data.token || !data.email) throw new AppApiError("Login gagal, coba lagi.", 500);
  return { token: data.token, email: data.email.trim().toLowerCase(), expiresAt: Number(data.expiresAt) || 0 };
}

export async function fetchProfile(session: AppSession): Promise<PhotographerProfile> {
  const data = await callFunction<{ user?: { name?: string; email?: string; photo_credits?: number } | null }>(
    "app-data",
    { appToken: session.token, action: "me" },
  );
  return {
    name: String(data.user?.name ?? "").trim(),
    email: String(data.user?.email ?? session.email),
    credits: Math.max(0, Number(data.user?.photo_credits ?? 0) || 0),
  };
}

export async function fetchOwnedSessions(session: AppSession): Promise<OwnedSession[]> {
  const data = await callFunction<{ sessions?: OwnedSession[] }>("app-data", {
    appToken: session.token,
    action: "my-sessions",
  });
  return Array.isArray(data.sessions) ? data.sessions : [];
}

/** Pindahkan sesi ke "Sesi terhapus" (bisa dikembalikan 30 hari), lewat fungsi session-manage. */
export async function hideOwnedSession(session: AppSession, sessionId: number): Promise<void> {
  await callFunction("session-manage", { appToken: session.token, sessionId, action: "hide" });
}

/** Menghidupkan lagi sesi yang ada di "Sesi terhapus" (fungsi session-manage). */
export async function restoreOwnedSession(session: AppSession, sessionId: number): Promise<boolean> {
  try {
    await callFunction("session-manage", { appToken: session.token, sessionId, action: "restore" });
    return true;
  } catch (error) {
    if (isAppTokenError(error)) throw error;
    return false;
  }
}

export interface ScanResult {
  tags: AiTags | null;
  /** Saldo kredit dari server setelah scan, kalau dikirim. */
  creditsLeft: number | null;
  /** Kredit habis (402): scan foto berikutnya dilewati. */
  outOfCredits: boolean;
}

/** Scan motor lewat fungsi openrouter-scan. Kredit dipotong di server hanya kalau ada tag. */
export async function scanVehiclePhoto(session: AppSession, imageBase64: string): Promise<ScanResult> {
  const url = functionUrl("openrouter-scan");
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          photographerEmail: session.email,
          imageBase64,
          prompt: VEHICLE_SCAN_PROMPT,
          appToken: session.token,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      if (attempt === 3) return { tags: null, creditsLeft: null, outOfCredits: false };
      await sleep(800 * attempt);
      continue;
    }
    const creditsHeader = response.headers.get("x-photo-credits");
    const creditsLeft = creditsHeader !== null && creditsHeader !== "" ? Number(creditsHeader) : null;
    const body = await response.text().catch(() => "");
    if (response.ok) {
      const content = extractOpenRouterContent(body) ?? body;
      return { tags: parseAiTags(content), creditsLeft, outOfCredits: false };
    }
    if (response.status === 401 && body.includes("APP_TOKEN_INVALID")) {
      throw new AppApiError("Login kedaluwarsa. Keluar lalu login lagi.", 401, "APP_TOKEN_INVALID");
    }
    if (response.status === 402) return { tags: null, creditsLeft: 0, outOfCredits: true };
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 3) return { tags: null, creditsLeft, outOfCredits: false };
    const retryAfter = Number(response.headers.get("Retry-After"));
    await sleep(retryAfter > 0 ? Math.min(10_000, Math.max(500, retryAfter * 1000)) : Math.min(5000, 800 * attempt));
  }
  return { tags: null, creditsLeft: null, outOfCredits: false };
}

// ---- Tabel sessions & photos (kunci publik, sama dengan aplikasi) ----

export interface NewSession {
  photographer_id: string;
  location: string;
  session_date: string;
  drive_folder_id: string;
  whatsapp_number: string;
  instagram_link: string;
  price_single: number;
  min_qty_discount: number | null;
  price_discount: number | null;
  // Tabel sessions tidak punya kolom is_published (aplikasi HP juga tidak mengirimnya selama sesi tampil).
}

export interface PhotoRow {
  session_id: number;
  drive_file_id: string;
  file_name: string;
  exif_time: string | null;
  bike_model: string | null;
  plate_number: string | null;
  bike_color: string | null;
  jacket_color: string | null;
}

function db() {
  if (!supabase) throw new AppApiError("Website belum disetel (Supabase kosong).", 503, "NOT_CONFIGURED");
  return supabase;
}

export async function insertSession(row: NewSession): Promise<number> {
  const { data, error } = await db().from("sessions").insert(row).select("id").single();
  if (error || !data) throw new AppApiError(error?.message ?? "Sesi gagal dibuat.", 500);
  return Number(data.id);
}

/** Nama file yang sudah tercatat di tabel photos untuk sesi ini (dibaca per 1000 baris). */
export async function fetchSessionPhotoNames(sessionId: number): Promise<Set<string>> {
  const names = new Set<string>();
  const pageSize = 1000;
  for (let from = 0; from < 50_000; from += pageSize) {
    const { data, error } = await db()
      .from("photos")
      .select("file_name")
      .eq("session_id", sessionId)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new AppApiError(error.message, 500);
    for (const row of data ?? []) if (row.file_name) names.add(String(row.file_name));
    if (!data || data.length < pageSize) break;
  }
  return names;
}

/** Simpan hasil scan AI ke tabel photos, 50 baris sekali kirim (sama dengan aplikasi). */
export async function insertPhotoRows(rows: PhotoRow[]): Promise<number> {
  let saved = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const { error } = await db().from("photos").insert(chunk);
    if (!error) saved += chunk.length;
  }
  return saved;
}

/**
 * Lokasi hunting yang pernah dipakai di sesi CariFoto (sama dengan "Database Lokasi Hunting" di aplikasi),
 * yang paling sering dipakai lebih dulu. Huruf besar/kecil dianggap sama.
 */
export async function fetchLocationSuggestions(): Promise<string[]> {
  const { data, error } = await db().from("sessions").select("location").limit(5000);
  if (error) throw new AppApiError(error.message, 500);
  const counts = new Map<string, { label: string; count: number }>();
  for (const row of data ?? []) {
    const label = String(row.location ?? "").replace(/\s+/g, " ").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { label, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "id")).map((e) => e.label);
}

export async function updateSessionPhotoTotal(sessionId: number, total: number): Promise<void> {
  if (total <= 0) return;
  await db().from("sessions").update({ total_photos: total }).eq("id", sessionId);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
