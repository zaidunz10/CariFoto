// API key Gemini milik fotografer untuk Mode Gratis, disimpan di browser ini saja (sama dengan
// GeminiKeyManager di aplikasi: label, aktif/nonaktif, tanda kuota habis, dipakai bergiliran).
// Logika pemilihan key tidak memakai API browser, jadi bisa dites dengan node.

export interface GeminiKey {
  id: string;
  label: string;
  apiKey: string;
  isActive: boolean;
  isQuotaExceeded: boolean;
}

export const GEMINI_KEYS_STORAGE_KEY = "wmpro_web_gemini_keys_v1";

export function isKeyAvailable(key: GeminiKey): boolean {
  return key.isActive && !key.isQuotaExceeded && key.apiKey.trim().length > 0;
}

export function hasAvailableKey(keys: GeminiKey[]): boolean {
  return keys.some(isKeyAvailable);
}

/** "AIzaSyAbc...xyz9" -> "AIza...xyz9" untuk ditampilkan tanpa membuka seluruh key. */
export function maskApiKey(apiKey: string): string {
  const clean = apiKey.trim();
  return clean.length <= 10 ? "••••" : `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

export function normalizeGeminiKeys(raw: unknown): GeminiKey[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item, index) => ({
      id: typeof item.id === "string" && item.id ? item.id : `key-${index}`,
      label: typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 40) : `Akun ${index + 1}`,
      apiKey: typeof item.apiKey === "string" ? item.apiKey.trim() : "",
      isActive: item.isActive !== false,
      isQuotaExceeded: item.isQuotaExceeded === true,
    }))
    .filter((key) => key.apiKey.length > 0)
    .slice(0, 20);
}

/**
 * Key yang dipakai selama satu ekspor: bergiliran di antara key yang aktif dan masih berkuota.
 * Kuota harian habis (HTTP 429): key ditandai dan dilewati. Batas per menit: key hanya didinginkan
 * sebentar lalu dipakai lagi.
 */
export class GeminiKeyPool {
  private keys: GeminiKey[];
  private turn = 0;
  private coolUntil = new Map<string, number>();

  constructor(
    keys: GeminiKey[],
    private readonly onChange: (keys: GeminiKey[]) => void = () => undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.keys = keys.map((key) => ({ ...key }));
  }

  /** Masih ada key yang bisa dipakai (termasuk yang sedang didinginkan). */
  hasAvailable(): boolean {
    return hasAvailableKey(this.keys);
  }

  /** Key berikutnya yang siap dipakai sekarang, atau null kalau semua habis / sedang didinginkan. */
  next(): GeminiKey | null {
    const time = this.now();
    const ready = this.keys.filter((key) => isKeyAvailable(key) && (this.coolUntil.get(key.id) ?? 0) <= time);
    if (ready.length === 0) return null;
    return ready[this.turn++ % ready.length];
  }

  /** Batas per menit: key ini tidak dipakai selama `ms`. */
  coolDown(id: string, ms: number) {
    this.coolUntil.set(id, Math.max(this.coolUntil.get(id) ?? 0, this.now() + ms));
  }

  /** Milidetik sampai ada key yang siap lagi; null kalau semua key habis kuota / nonaktif. */
  msUntilReady(): number | null {
    const available = this.keys.filter(isKeyAvailable);
    if (available.length === 0) return null;
    const time = this.now();
    return Math.max(0, Math.min(...available.map((key) => (this.coolUntil.get(key.id) ?? 0) - time)));
  }

  markQuotaExceeded(id: string) {
    this.keys = this.keys.map((key) => (key.id === id ? { ...key, isQuotaExceeded: true } : key));
    this.onChange(this.keys.map((key) => ({ ...key })));
  }

  snapshot(): GeminiKey[] {
    return this.keys.map((key) => ({ ...key }));
  }
}

export function loadGeminiKeys(): GeminiKey[] {
  if (typeof window === "undefined") return [];
  try {
    return normalizeGeminiKeys(JSON.parse(window.localStorage.getItem(GEMINI_KEYS_STORAGE_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveGeminiKeys(keys: GeminiKey[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(GEMINI_KEYS_STORAGE_KEY, JSON.stringify(keys));
}
