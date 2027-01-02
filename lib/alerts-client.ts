// "Kabari saya" di browser: izin notifikasi, langganan push, kunci perangkat, dan daftar
// pantauan yang disimpan di perangkat ini (untuk mengisi pencarian saat notifikasi diketuk).
import { detectInAppBrowser } from "./client-download";

const MANAGE_KEY = "cf_kabar_key_v1";
const LOCAL_ALERTS = "cf_kabar_alerts_v1";

export interface LocalAlert {
  id: string;
  locationSlug: string;
  locationLabel: string;
  dateFrom: string;
  dateTo: string;
  bikeModel: string | null;
  bikeColor: string | null;
  jacketColor: string | null;
  plate: string | null;
  expiresAt: string;
}

export interface ServerAlert {
  id: string;
  location_slug: string;
  location_label: string;
  date_from: string;
  date_to: string;
  bike_model: string | null;
  bike_color: string | null;
  jacket_color: string | null;
  plate: string | null;
  expires_at: string;
}

export function toLocalAlert(row: ServerAlert): LocalAlert {
  return {
    id: row.id,
    locationSlug: row.location_slug,
    locationLabel: row.location_label,
    dateFrom: row.date_from,
    dateTo: row.date_to,
    bikeModel: row.bike_model,
    bikeColor: row.bike_color,
    jacketColor: row.jacket_color,
    plate: row.plate,
    expiresAt: row.expires_at,
  };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Kunci acak perangkat ini untuk melihat & menghapus Kabari saya (tanpa login). */
export function getManageKey(create: boolean): string | null {
  try {
    const existing = window.localStorage.getItem(MANAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{32,100}$/.test(existing)) return existing;
    if (!create) return null;
    const key = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    window.localStorage.setItem(MANAGE_KEY, key);
    return key;
  } catch {
    return null;
  }
}

export function loadLocalAlerts(): LocalAlert[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(LOCAL_ALERTS) ?? "[]");
    return Array.isArray(list) ? (list as LocalAlert[]).filter((a) => a && typeof a.id === "string") : [];
  } catch {
    return [];
  }
}

export function saveLocalAlerts(list: LocalAlert[]) {
  try {
    window.localStorage.setItem(LOCAL_ALERTS, JSON.stringify(list.slice(0, 50)));
  } catch {
    // Penyimpanan penuh / diblokir: Kabari saya tetap jalan, hanya isian otomatis yang hilang.
  }
}

export function findLocalAlert(id: string): LocalAlert | null {
  return loadLocalAlerts().find((alert) => alert.id === id) ?? null;
}

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: "inapp" | "ios-install" | "unsupported" | "denied"; appName?: string | null; isAndroid?: boolean };

/** Bisakah browser ini menerima notifikasi? Kalau tidak, kenapa (untuk petunjuk ke rider). */
export function detectPushSupport(): PushSupport {
  const ua = navigator.userAgent || "";
  const inApp = detectInAppBrowser(ua);
  if (inApp.isInApp) return { ok: false, reason: "inapp", appName: inApp.appName, isAndroid: inApp.isAndroid };
  const isIOS = /\b(iPhone|iPad|iPod)\b/i.test(ua);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches;
  if (isIOS && !standalone) return { ok: false, reason: "ios-install" };
  if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, reason: "unsupported" };
  }
  if (Notification.permission === "denied") return { ok: false, reason: "denied" };
  return { ok: true };
}

/** Minta izin (harus dari klik), pasang service worker, lalu langganan push. */
export async function subscribeToPush(publicKey: string): Promise<PushSubscriptionJSON> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Izin notifikasi belum diberikan. Ketuk Izinkan saat diminta, lalu coba lagi.");
  }
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const serverKey = base64UrlToBytes(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    const currentKey = existing.options.applicationServerKey;
    const same =
      currentKey && base64Url(new Uint8Array(currentKey)) === base64Url(serverKey);
    if (same) return existing.toJSON();
    await existing.unsubscribe().catch(() => false);
  }
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  return subscription.toJSON();
}

async function post<T>(url: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new Error("Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi.");
  }
  const json = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(json.error || "Server sedang bermasalah. Coba lagi sebentar.");
  return json;
}

export async function fetchAlertConfig(): Promise<{ enabled: boolean; publicKey: string | null }> {
  try {
    const response = await fetch("/api/alerts/config", { cache: "no-store" });
    if (!response.ok) return { enabled: false, publicKey: null };
    return (await response.json()) as { enabled: boolean; publicKey: string | null };
  } catch {
    return { enabled: false, publicKey: null };
  }
}

export async function createAlert(body: Record<string, unknown>): Promise<ServerAlert> {
  const json = await post<{ alert: ServerAlert | null }>("/api/alerts", body);
  if (!json.alert) throw new Error("Kabari saya belum tersimpan. Coba lagi sebentar.");
  return json.alert;
}

export async function listAlerts(manageKey: string): Promise<ServerAlert[]> {
  const json = await post<{ alerts: ServerAlert[] }>("/api/alerts/list", { manageKey });
  return Array.isArray(json.alerts) ? json.alerts : [];
}

export async function deleteAlert(manageKey: string, alertId: string): Promise<void> {
  await post("/api/alerts/delete", { manageKey, alertId });
}

export async function stopAllAlerts(manageKey: string): Promise<void> {
  await post("/api/alerts/delete", { manageKey, all: true });
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  } catch {
    // Server sudah berhenti mengirim; langganan di browser boleh tersisa.
  }
}

export async function sendTestNotification(manageKey: string): Promise<void> {
  await post("/api/alerts/test", { manageKey });
}
