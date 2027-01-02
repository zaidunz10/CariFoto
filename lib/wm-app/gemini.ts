// Mode Gratis: scan motor langsung ke Gemini dengan API key milik fotografer (sama dengan
// GeminiPhotoAnalyzer.analyzeWithFreeGeminiPool di aplikasi). Tidak memotong kredit.
import { supabase } from "../supabase";
import type { GeminiKeyPool } from "./gemini-keys";
import { parseAiTags, VEHICLE_SCAN_PROMPT_GEMINI, type AiTags } from "./rules";

/** Model bawaan aplikasi untuk Mode Gratis. */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const COLORS = ["Hitam", "Putih", "Abu-abu", "Merah", "Biru", "Hijau", "Kuning", "Oranye", "Ungu", "Pink"];

/** Isi permintaan yang sama dengan aplikasi (buildSingleRequestPayload): foto + instruksi + skema JSON. */
export function buildGeminiScanPayload(imageBase64: string, prompt: string = VEHICLE_SCAN_PROMPT_GEMINI) {
  return {
    contents: [{ parts: [{ inlineData: { mimeType: "image/jpeg", data: imageBase64 } }, { text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          plate_number: { type: "STRING", nullable: true },
          bike_model: {
            type: "STRING",
            description: "General motorcycle/vehicle model name e.g. Beat, Vario, Aerox, Nmax, Harley-Davidson, Xenia, etc.",
          },
          bike_color: { type: "STRING", enum: COLORS },
          jacket_color: { type: "STRING", nullable: true, enum: COLORS },
        },
        required: ["bike_model", "bike_color"],
      },
    },
  };
}

/** Teks jawaban Gemini (candidates[0].content.parts[0].text). */
export function extractGeminiContent(responseBody: string): string | null {
  try {
    const text = JSON.parse(responseBody)?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  }
}

async function callGemini(apiKey: string, body: unknown, timeoutMs: number): Promise<Response> {
  return fetch(GEMINI_URL, {
    method: "POST",
    // Key di header (bukan di alamat), supaya tidak tercatat di riwayat/alamat permintaan.
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey.trim() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** Cek key dengan permintaan kecil ("ping"), sama dengan aplikasi. */
export async function verifyGeminiKey(apiKey: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await callGemini(apiKey, { contents: [{ parts: [{ text: "ping" }] }] }, 20_000);
    if (response.ok) return { ok: true };
    let detail = `HTTP ${response.status}`;
    try {
      const message = (await response.json())?.error?.message;
      if (typeof message === "string" && message) detail = message;
    } catch {
      // pakai kode HTTP
    }
    return { ok: false, message: `API key ditolak Google (${detail}).` };
  } catch {
    return { ok: false, message: "Tidak tersambung ke Google. Cek koneksi internet, lalu coba lagi." };
  }
}

/** Sidik key untuk server: 32 huruf pertama SHA-256 (sama dengan aplikasi). Key aslinya tidak dikirim. */
export async function hashGeminiKey(apiKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(apiKey.trim()));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/** Daftarkan key ke akun ini di server (satu key maksimal 5 akun Gmail), sama dengan aplikasi. */
export async function registerGeminiKey(
  email: string,
  apiKey: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Website belum disetel (Supabase kosong)." };
  try {
    const { data, error } = await supabase.rpc("register_api_key_assignment", {
      p_api_key_hash: await hashGeminiKey(apiKey),
      p_user_email: email.trim().toLowerCase(),
    });
    if (error) {
      return error.message.includes("5 Akun Gmail")
        ? { ok: false, message: "API key ini sudah dipakai 5 akun Gmail lain. Buat atau pakai API key baru." }
        : { ok: false, message: "Batas 5 akun per key belum bisa dicek di server. Coba lagi." };
    }
    const result = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; message?: string } | null;
    if (result?.allowed) return { ok: true };
    return { ok: false, message: result?.message || "API key ini sudah dipakai 5 akun Gmail lain. Buat atau pakai API key baru." };
  } catch {
    return { ok: false, message: "Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi." };
  }
}

/** Jenis batas dari jawaban 429 Google: harian (key ditandai habis) atau per menit (tunggu sebentar). */
export interface GeminiRateLimit {
  perMinute: boolean;
  retryMs: number | null;
}

/**
 * Baca isi jawaban 429 Gemini (error.details: QuotaFailure.violations[].quotaId dan RetryInfo.retryDelay).
 * Kalau ada batas harian, atau jenisnya tidak bisa dibaca, dianggap kuota habis seperti aplikasi.
 */
export function parseGeminiRateLimit(responseBody: string): GeminiRateLimit {
  let details: unknown[] = [];
  try {
    const parsed = JSON.parse(responseBody)?.error?.details;
    if (Array.isArray(parsed)) details = parsed;
  } catch {
    return { perMinute: false, retryMs: null };
  }
  const quotaIds: string[] = [];
  let retryMs: number | null = null;
  for (const detail of details) {
    if (!detail || typeof detail !== "object") continue;
    const item = detail as { violations?: unknown; retryDelay?: unknown };
    if (Array.isArray(item.violations)) {
      for (const violation of item.violations) {
        const id = (violation as { quotaId?: unknown } | null)?.quotaId;
        if (typeof id === "string") quotaIds.push(id);
      }
    }
    if (typeof item.retryDelay === "string") {
      const match = /^(\d+(?:\.\d+)?)s$/.exec(item.retryDelay.trim());
      if (match) retryMs = Math.round(Number(match[1]) * 1000);
    }
  }
  const daily = quotaIds.some((id) => /PerDay/i.test(id));
  const minute = quotaIds.some((id) => /PerMinute/i.test(id));
  return { perMinute: !daily && (minute || (quotaIds.length === 0 && retryMs !== null)), retryMs };
}

const MINUTE_LIMIT_DEFAULT_MS = 30_000;
const MINUTE_LIMIT_MAX_MS = 90_000;
/** Berapa kali satu foto boleh menunggu key yang sedang didinginkan. */
const MAX_COOLDOWN_WAITS = 8;
/** Batas jumlah jawaban "batas per menit" untuk satu foto, supaya tidak berputar terus. */
const MAX_MINUTE_HITS = 12;

function waitOrAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Scan satu foto dengan key bergiliran.
 * - 429 kuota harian: key ditandai habis, pindah key (sama dengan aplikasi).
 * - 429 batas per menit: key didinginkan sesuai waktu tunggu dari Google; kalau semua key sedang
 *   didinginkan, foto ini menunggu lalu mencoba lagi. Dengan 10 scan bersamaan batas per menit
 *   sering tersentuh, dan key tidak boleh ikut ditandai habis karenanya.
 * - 503 = Google sibuk, error lain: coba key lain. Maksimal 5 kegagalan.
 */
export async function scanWithGemini(imageBase64: string, pool: GeminiKeyPool, signal?: AbortSignal): Promise<AiTags | null> {
  const body = buildGeminiScanPayload(imageBase64);
  let failures = 0;
  let waits = 0;
  let minuteHits = 0;
  while (failures < 5) {
    if (signal?.aborted) return null;
    const key = pool.next();
    if (!key) {
      const wait = pool.msUntilReady();
      if (wait === null || waits >= MAX_COOLDOWN_WAITS) return null;
      waits++;
      if (!(await waitOrAbort(Math.min(wait + 250, MINUTE_LIMIT_MAX_MS), signal))) return null;
      continue;
    }
    try {
      const response = await callGemini(key.apiKey, body, 60_000);
      if (response.ok) {
        const text = await response.text();
        return parseAiTags(extractGeminiContent(text) ?? text);
      }
      if (response.status === 429) {
        const limit = parseGeminiRateLimit(await response.text().catch(() => ""));
        if (limit.perMinute) {
          if (++minuteHits > MAX_MINUTE_HITS) return null;
          pool.coolDown(key.id, Math.min(Math.max(limit.retryMs ?? MINUTE_LIMIT_DEFAULT_MS, 1000), MINUTE_LIMIT_MAX_MS));
        } else {
          pool.markQuotaExceeded(key.id);
          failures++;
        }
      } else {
        failures++;
        if (response.status === 503) await waitOrAbort(500, signal);
      }
    } catch {
      failures++;
    }
  }
  return null;
}
