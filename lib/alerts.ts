// "Kabari saya": rider mendaftarkan spot, tanggal, dan ciri motor; server mengirim notifikasi
// browser saat ada sesi atau foto yang cocok. Fungsi murni (validasi, pencocokan, teks
// notifikasi): dipakai route /api/alerts* dan tes.
import { locationSlug } from "./locations";
import { cleanPlateQuery } from "./plate-privacy";
import type { PhotoMetadata } from "./types";
import { ALLOWED_VEHICLE_COLORS, scorePhotoAgainstScan } from "./vehicle-scan";
import { formatSessionShortDate } from "./whatsapp";

export const ALERT_DURATIONS = [7, 30, 60, 90] as const;
export type AlertDuration = (typeof ALERT_DURATIONS)[number];
export const MAX_ALERTS_PER_DEVICE = 20;
/** Rentang tanggal foto paling panjang dalam satu pantauan. */
export const MAX_ALERT_RANGE_DAYS = 31;
/** Sesi baru dikabarkan setelah umurnya segini, supaya foto dan tanda AI sempat masuk. */
export const SESSION_SETTLE_MS = 20 * 60 * 1000;
/** Foto dihitung cocok kalau nilai kemiripannya minimal segini (skala 0-100). */
export const ALERT_MATCH_THRESHOLD = 60;
/** Notifikasi paling banyak per perangkat dalam satu putaran pengiriman. */
export const MAX_NOTIFICATIONS_PER_DEVICE_PER_RUN = 5;

/**
 * Kolom waktu tabel sessions & photos bertipe "timestamp tanpa zona" dan isinya jam WIB
 * (contoh "2027-01-02T17:15:42.399762"). Waktu seperti itu dibaca sebagai WIB.
 */
const DB_WALL_CLOCK_OFFSET = "+07:00";

/** Waktu dari database (WIB tanpa zona, atau lengkap dengan zona) dalam milidetik UTC. */
export function parseDbTime(value: string | null | undefined): number {
  if (!value) return NaN;
  const hasZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(value.trim());
  return Date.parse(hasZone ? value : `${value.trim().replace(" ", "T")}${DB_WALL_CLOCK_OFFSET}`);
}

/** Waktu UTC -> teks jam WIB tanpa zona, untuk menyaring kolom sessions/photos di database. */
export function toDbWallClock(ms: number): string {
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 23);
}

export function alertConsentText(untilLabel: string): string {
  return `Saya setuju CariFotoku menyimpan isian ini dan mengirim notifikasi ke perangkat ini saat ada foto yang cocok, sampai ${untilLabel}. Bisa dihentikan kapan saja.`;
}

export const PLATE_CONSENT_TEXT = "Saya setuju plat nomor saya dipakai untuk mencocokkan foto.";

export interface AlertInput {
  locationSlug: string;
  locationLabel: string;
  dateFrom: string;
  dateTo: string;
  bikeModel: string | null;
  bikeColor: string | null;
  jacketColor: string | null;
  plate: string | null;
  days: AlertDuration;
}

export interface AlertRow {
  id: string;
  subscription_id: string;
  location_slug: string;
  location_label: string;
  date_from: string;
  date_to: string;
  bike_model: string | null;
  bike_color: string | null;
  jacket_color: string | null;
  plate: string | null;
  created_at: string;
  expires_at: string;
}

export interface AlertSession {
  id: number;
  location: string | null;
  session_date: string | null;
  instagram_link: string | null;
  created_at: string | null;
  deleted_at?: string | null;
}

export type AlertKind = "session" | "match";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

function cleanColor(value: unknown): string | null {
  return typeof value === "string" && (ALLOWED_VEHICLE_COLORS as readonly string[]).includes(value) ? value : null;
}

/** Validasi isian "Kabari saya". `today` = tanggal hari ini (YYYY-MM-DD, WIB). */
export function validateAlertInput(
  raw: unknown,
  today: string,
): { ok: true; value: AlertInput } | { ok: false; error: string } {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const slug = locationSlug(typeof body.locationSlug === "string" ? body.locationSlug : "").slice(0, 80);
  if (!slug) return { ok: false, error: "Spot foto belum dipilih." };
  const label = cleanText(body.locationLabel, 80) || slug;
  if (!isValidDate(body.dateFrom) || !isValidDate(body.dateTo)) return { ok: false, error: "Tanggal foto belum diisi." };
  const dateFrom = body.dateFrom;
  const dateTo = body.dateTo;
  if (dayDiff(dateFrom, dateTo) < 0) return { ok: false, error: "Tanggal akhir tidak boleh sebelum tanggal awal." };
  if (dayDiff(dateFrom, dateTo) > MAX_ALERT_RANGE_DAYS - 1) {
    return { ok: false, error: `Rentang tanggal paling panjang ${MAX_ALERT_RANGE_DAYS} hari.` };
  }
  if (dayDiff(dateTo, today) > 30) return { ok: false, error: "Tanggal foto paling lama 30 hari yang lalu." };
  if (dayDiff(today, dateFrom) > 60) return { ok: false, error: "Tanggal foto paling jauh 60 hari ke depan." };
  const days = ALERT_DURATIONS.find((value) => value === Number(body.days));
  if (!days) return { ok: false, error: "Pilih berapa lama Kabari saya aktif." };
  const plate = cleanPlateQuery(body.plate) || null;
  if (plate && body.plateConsent !== true) return { ok: false, error: "Centang persetujuan plat nomor, atau kosongkan platnya." };
  if (body.consent !== true) return { ok: false, error: "Centang persetujuan dulu." };
  return {
    ok: true,
    value: {
      locationSlug: slug,
      locationLabel: label,
      dateFrom,
      dateTo,
      bikeModel: cleanText(body.bikeModel, 40),
      bikeColor: cleanColor(body.bikeColor),
      jacketColor: cleanColor(body.jacketColor),
      plate,
      days,
    },
  };
}

export function alertHasCriteria(alert: Pick<AlertRow, "bike_model" | "bike_color" | "jacket_color" | "plate">): boolean {
  return Boolean(alert.bike_model || alert.bike_color || alert.jacket_color || alert.plate);
}

export function alertCoversSession(
  alert: Pick<AlertRow, "location_slug" | "date_from" | "date_to">,
  session: AlertSession,
): boolean {
  if (session.deleted_at) return false;
  const date = (session.session_date || "").slice(0, 10);
  if (!date) return false;
  return locationSlug(session.location) === alert.location_slug && date >= alert.date_from && date <= alert.date_to;
}

/** Jumlah foto (yang masuk setelah `sinceIso`) yang cocok dengan ciri motor pantauan. */
export function countAlertMatches(
  alert: Pick<AlertRow, "bike_model" | "bike_color" | "jacket_color" | "plate">,
  photos: PhotoMetadata[],
  sinceIso: string,
): number {
  if (!alertHasCriteria(alert)) return 0;
  const scan = {
    plate_number: alert.plate,
    bike_model: alert.bike_model,
    bike_color: alert.bike_color,
    jacket_color: alert.jacket_color,
  };
  const sinceMs = parseDbTime(sinceIso);
  let count = 0;
  for (const photo of photos) {
    const createdMs = parseDbTime(photo.created_at);
    if (Number.isFinite(createdMs) && createdMs <= sinceMs) continue;
    if (scorePhotoAgainstScan(photo, scan) >= ALERT_MATCH_THRESHOLD) count += 1;
  }
  return count;
}

export interface PlannedNotification {
  alert: AlertRow;
  session: AlertSession;
  kind: AlertKind;
  matchCount: number;
}

/**
 * Notifikasi yang perlu dikirim sekarang. Per pantauan dan sesi paling banyak dua kali:
 * "sesi baru" (atau langsung "foto cocok" kalau sudah ada yang cocok), lalu satu kali
 * "foto cocok" kalau foto yang cocok baru masuk belakangan.
 */
export function planAlertNotifications(input: {
  alerts: AlertRow[];
  sessions: AlertSession[];
  photosBySession: Map<number, PhotoMetadata[]>;
  delivered: Map<string, Set<AlertKind>>;
  nowMs: number;
}): PlannedNotification[] {
  const planned: PlannedNotification[] = [];
  const perDevice = new Map<string, number>();
  for (const alert of input.alerts) {
    if (!(parseDbTime(alert.expires_at) > input.nowMs)) continue;
    for (const session of input.sessions) {
      if (!alertCoversSession(alert, session)) continue;
      if ((perDevice.get(alert.subscription_id) ?? 0) >= MAX_NOTIFICATIONS_PER_DEVICE_PER_RUN) break;
      const sent = input.delivered.get(`${alert.id}:${session.id}`) ?? new Set<AlertKind>();
      if (sent.has("match")) continue;
      const createdMs = parseDbTime(session.created_at);
      const sessionIsNew = Number.isFinite(createdMs) && createdMs > parseDbTime(alert.created_at);
      const matches = countAlertMatches(alert, input.photosBySession.get(session.id) ?? [], alert.created_at);

      let kind: AlertKind | null = null;
      if (sessionIsNew && !sent.has("session")) {
        if (input.nowMs - createdMs < SESSION_SETTLE_MS) continue;
        kind = alertHasCriteria(alert) && matches > 0 ? "match" : "session";
      } else if (alertHasCriteria(alert) && matches > 0) {
        kind = "match";
      }
      if (!kind) continue;
      planned.push({ alert, session, kind, matchCount: matches });
      perDevice.set(alert.subscription_id, (perDevice.get(alert.subscription_id) ?? 0) + 1);
    }
  }
  return planned;
}

/** Ciri motor untuk layar kunci HP. Plat tidak pernah ditulis di notifikasi. */
export function describeAlertLook(alert: Pick<AlertRow, "bike_model" | "bike_color" | "jacket_color" | "plate">): string {
  const parts = [alert.bike_model, alert.bike_color?.toLowerCase()].filter(Boolean);
  if (alert.jacket_color) parts.push(`jaket ${alert.jacket_color.toLowerCase()}`);
  if (parts.length > 0) return `Mirip ${parts.join(" ")}`;
  return alert.plate ? "Cocok dengan plat yang kamu daftarkan" : "";
}

export function buildAlertNotification(plan: Pick<PlannedNotification, "alert" | "session" | "kind" | "matchCount">): {
  title: string;
  body: string;
  url: string;
  tag: string;
} {
  const { alert, session, kind, matchCount } = plan;
  const place = session.location?.trim() || alert.location_label;
  const date = formatSessionShortDate(session.session_date);
  const handle = session.instagram_link?.replace(/^@+/, "").trim();
  const url = `/session/${session.id}?kabar=${encodeURIComponent(alert.id)}`;
  const tag = `kabar-${session.id}-${alert.id.slice(0, 8)}`;
  if (kind === "match") {
    const look = describeAlertLook(alert);
    return {
      title: `Ada ${matchCount} foto yang mungkin kamu`,
      body: [look, `${place}${date ? `, ${date}` : ""}. Ketuk untuk melihat.`].filter(Boolean).join(" · "),
      url,
      tag,
    };
  }
  return {
    title: `Ada foto baru di ${place}`,
    body: `${date || "Sesi baru"}${handle ? ` dari @${handle}` : ""}. Ketuk untuk cari fotomu.`,
    url,
    tag,
  };
}

/** Tanggal hari ini di WIB (UTC+7), YYYY-MM-DD. */
export function todayWib(nowMs: number = Date.now()): string {
  return new Date(nowMs + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
