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
 * Key yang kena batas (HTTP 429) ditandai, lalu key berikutnya dipakai.
 */
export class GeminiKeyPool {
  private keys: GeminiKey[];
  private turn = 0;

  constructor(
    keys: GeminiKey[],
    private readonly onChange: (keys: GeminiKey[]) => void = () => undefined,
  ) {
    this.keys = keys.map((key) => ({ ...key }));
  }

  hasAvailable(): boolean {
    return hasAvailableKey(this.keys);
  }

  next(): GeminiKey | null {
    const available = this.keys.filter(isKeyAvailable);
    if (available.length === 0) return null;
    return available[this.turn++ % available.length];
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
