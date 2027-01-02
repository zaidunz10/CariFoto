// Pilihan di halaman Ekspor yang diingat browser: lokasi terakhir, saklar AI, simpan ke folder komputer,
// dan akun Google Drive yang terakhir terhubung (beserta sisa penyimpanannya saat terakhir dicek).

export interface ExportPrefs {
  location: string;
  useAi: boolean;
  saveLocal: boolean;
}

export interface RememberedDriveAccount {
  email: string;
  usage: number;
  limit: number | null;
  /** Milidetik (epoch) saat terakhir dicek. */
  checkedAt: number;
}

const PREFS_KEY = "wmpro_web_export_prefs_v1";
const DRIVE_ACCOUNT_KEY = "wmpro_web_drive_account_v1";

export const DEFAULT_EXPORT_PREFS: ExportPrefs = { location: "", useAi: true, saveLocal: true };

export function normalizeExportPrefs(raw: unknown): ExportPrefs {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    location: typeof src.location === "string" ? src.location.slice(0, 60) : DEFAULT_EXPORT_PREFS.location,
    useAi: typeof src.useAi === "boolean" ? src.useAi : DEFAULT_EXPORT_PREFS.useAi,
    saveLocal: typeof src.saveLocal === "boolean" ? src.saveLocal : DEFAULT_EXPORT_PREFS.saveLocal,
  };
}

function readJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function loadExportPrefs(): ExportPrefs {
  return normalizeExportPrefs(readJson(PREFS_KEY));
}

export function saveExportPrefs(prefs: ExportPrefs) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

/** Akun Drive yang terakhir terhubung, hanya kalau sama dengan akun login sekarang. */
export function loadDriveAccount(loginEmail: string): RememberedDriveAccount | null {
  const raw = readJson(DRIVE_ACCOUNT_KEY) as Partial<RememberedDriveAccount> | null;
  if (!raw || typeof raw.email !== "string" || raw.email !== loginEmail) return null;
  return {
    email: raw.email,
    usage: Math.max(0, Number(raw.usage) || 0),
    limit: Number(raw.limit) > 0 ? Number(raw.limit) : null,
    checkedAt: Number(raw.checkedAt) || 0,
  };
}

export function saveDriveAccount(account: RememberedDriveAccount) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DRIVE_ACCOUNT_KEY, JSON.stringify(account));
}

export function clearDriveAccount() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(DRIVE_ACCOUNT_KEY);
}
