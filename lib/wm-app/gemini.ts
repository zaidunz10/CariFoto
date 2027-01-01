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

/**
 * Scan satu foto dengan key bergiliran: 429 = kuota key habis (ditandai, pindah key), 503 = Google sibuk
 * (coba key lain), error lain juga pindah key. Maksimal 5 percobaan, sama dengan aplikasi.
 */
export async function scanWithGemini(imageBase64: string, pool: GeminiKeyPool): Promise<AiTags | null> {
  const body = buildGeminiScanPayload(imageBase64);
  let key = pool.next();
  for (let attempt = 0; key && attempt < 5; attempt++) {
    try {
      const response = await callGemini(key.apiKey, body, 60_000);
      if (response.ok) {
        const text = await response.text();
        return parseAiTags(extractGeminiContent(text) ?? text);
      }
      if (response.status === 429) {
        pool.markQuotaExceeded(key.id);
        key = pool.next();
      } else if (response.status === 503) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        key = pool.next() ?? key;
      } else {
        key = pool.next();
      }
    } catch {
      key = pool.next();
    }
  }
  return null;
}
