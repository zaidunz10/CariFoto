// Pengaturan Watermark Pro versi web. Nilai bawaan sama dengan aplikasi (UserPreferencesDataStore),
// disimpan di browser (localStorage), bukan di server. Logo disimpan terpisah (lib/wm-app/logo-store.ts).

/** "free" = Mode Gratis (API key Gemini sendiri), "paid" = API Berbayar (kredit). */
export type AiMode = "free" | "paid";

export interface WmSettings {
  aiMode: AiMode;
  /** Folder induk di Google Drive. */
  rootFolder: string;
  /** Sub folder di bawah folder induk, berurutan. */
  subFolders: string[];
  maxPhotosPerFolder: number;
  showPart: boolean;
  startPartNumber: number;
  fileSuffix: string;
  /** "Resolusi ekspor" di aplikasi. */
  resizePercent: number;
  showFilename: boolean;
  showTimestamp: boolean;
  /** Dipakai hanya kalau belum ada logo. */
  watermarkText: string;
  logoOpacity: number;
  logoScale: number;
  logoX: number;
  logoY: number;
  infoX: number;
  infoY: number;
  infoSize: number;
  priceSingle: number;
  minQtyDiscount: number | null;
  priceDiscount: number | null;
  whatsapp: string;
  instagram: string;
}

export const DEFAULT_SETTINGS: WmSettings = {
  // Di web belum ada API key tersimpan, jadi bawaannya kredit; fotografer bisa pindah ke Mode Gratis.
  aiMode: "paid",
  rootFolder: "Folder indux Mu",
  subFolders: [],
  maxPhotosPerFolder: 200,
  showPart: true,
  startPartNumber: 1,
  fileSuffix: "",
  resizePercent: 100,
  showFilename: true,
  showTimestamp: true,
  watermarkText: "",
  logoOpacity: 0.8,
  logoScale: 1,
  logoX: 0.02,
  logoY: 0.02,
  infoX: 0.02,
  infoY: 0.05,
  infoSize: 0.04,
  priceSingle: 10000,
  minQtyDiscount: 3,
  priceDiscount: null,
  whatsapp: "",
  instagram: "",
};

/** Kualitas JPEG hasil ekspor: di aplikasi tidak bisa diubah dan selalu 85. */
export const EXPORT_JPEG_QUALITY = 85;

export const SETTINGS_STORAGE_KEY = "wmpro_web_settings_v1";

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(num(value, fallback, min, max));
}

function optionalInt(value: unknown, fallback: number | null, min: number, max: number): number | null {
  if (value === null || value === "") return null;
  if (value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n))) : fallback;
}

function text(value: unknown, fallback: string, maxLength: number): string {
  return typeof value === "string" ? value.slice(0, maxLength) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Membersihkan pengaturan dari localStorage: nilai aneh diganti nilai bawaan. */
export function normalizeSettings(raw: unknown): WmSettings {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  const subFolders = Array.isArray(src.subFolders)
    ? src.subFolders.filter((v): v is string => typeof v === "string").map((v) => v.slice(0, 80)).slice(0, 6)
    : d.subFolders;
  return {
    aiMode: src.aiMode === "free" || src.aiMode === "paid" ? src.aiMode : d.aiMode,
    rootFolder: text(src.rootFolder, d.rootFolder, 80),
    subFolders,
    maxPhotosPerFolder: int(src.maxPhotosPerFolder, d.maxPhotosPerFolder, 1, 5000),
    showPart: bool(src.showPart, d.showPart),
    startPartNumber: int(src.startPartNumber, d.startPartNumber, 1, 999),
    fileSuffix: text(src.fileSuffix, d.fileSuffix, 30),
    resizePercent: int(src.resizePercent, d.resizePercent, 10, 100),
    showFilename: bool(src.showFilename, d.showFilename),
    showTimestamp: bool(src.showTimestamp, d.showTimestamp),
    watermarkText: text(src.watermarkText, d.watermarkText, 60),
    logoOpacity: num(src.logoOpacity, d.logoOpacity, 0, 1),
    logoScale: num(src.logoScale, d.logoScale, 0.05, 1),
    logoX: num(src.logoX, d.logoX, 0, 1),
    logoY: num(src.logoY, d.logoY, 0, 1),
    infoX: num(src.infoX, d.infoX, 0, 1),
    infoY: num(src.infoY, d.infoY, 0, 1),
    infoSize: num(src.infoSize, d.infoSize, 0.01, 0.1),
    priceSingle: int(src.priceSingle, d.priceSingle, 0, 10_000_000),
    minQtyDiscount: optionalInt(src.minQtyDiscount, d.minQtyDiscount, 1, 1000),
    priceDiscount: optionalInt(src.priceDiscount, d.priceDiscount, 0, 10_000_000),
    whatsapp: text(src.whatsapp, d.whatsapp, 30),
    instagram: text(src.instagram, d.instagram, 120),
  };
}

/** Sub folder yang benar-benar dipakai (kosong dibuang), sama dengan aplikasi. */
export function activeSubFolders(settings: WmSettings): string[] {
  return settings.subFolders.map((name) => name.trim()).filter(Boolean);
}

/** Folder induk yang dipakai: kosong berarti "My Photo App", sama dengan aplikasi. */
export function activeRootFolder(settings: WmSettings): string {
  return settings.rootFolder.trim() || "My Photo App";
}

export function loadSettings(): WmSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: WmSettings): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
