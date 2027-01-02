// "Kabari saya" di server: menyimpan langganan notifikasi browser, mencocokkan sesi & foto baru,
// dan mengirim notifikasi. Dijalankan dari /api/alerts/dispatch (dipanggil pg_cron tiap 10 menit).
import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDays,
  alertCoversSession,
  alertHasCriteria,
  buildAlertNotification,
  parseDbTime,
  planAlertNotifications,
  toDbWallClock,
  type AlertKind,
  type AlertRow,
  type AlertSession,
} from "./alerts";
import { SERVER_PHOTO_COLUMNS } from "./plate-privacy";
import type { PhotoMetadata } from "./types";
import { fromBase64Url, sendWebPush, type PushResult, type PushSubscriptionKeys, type VapidKeys } from "./web-push";

export const ALERT_COLUMNS =
  "id,subscription_id,location_slug,location_label,date_from,date_to,bike_model,bike_color,jacket_color,plate,created_at,expires_at";

/** Kunci kelola acak dari browser (disimpan di localStorage). Server hanya menyimpan sidiknya. */
export function isValidManageKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{32,100}$/.test(value);
}

export function hashManageKey(key: string): string {
  return createHash("sha256").update(`kabar|${key}`).digest("hex");
}

/** Panggilan pg_cron membawa header x-cron-secret yang sama dengan SERVER_SECRET. */
export function isCronSecretValid(header: string | null): boolean {
  const secret = process.env.SERVER_SECRET?.trim() || "";
  if (secret.length < 16 || !header) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(header.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

// Hanya layanan push resmi browser: server tidak boleh disuruh mengirim ke alamat lain.
function isPushServiceHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "fcm.googleapis.com" ||
    host === "android.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host === "web.push.apple.com" ||
    host.endsWith(".push.apple.com") ||
    host.endsWith(".notify.windows.com")
  );
}

export function validatePushSubscription(raw: unknown): PushSubscriptionKeys | null {
  const body = (raw && typeof raw === "object" ? raw : {}) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (typeof body.endpoint !== "string" || body.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(body.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !isPushServiceHost(url.hostname)) return null;
  const p256dh = body.keys?.p256dh;
  const auth = body.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]+={0,2}$/.test(auth)) return null;
  const key = fromBase64Url(p256dh);
  if (key.length !== 65 || key[0] !== 0x04 || fromBase64Url(auth).length !== 16) return null;
  return { endpoint: url.href, p256dh: p256dh.replace(/=+$/, ""), auth: auth.replace(/=+$/, "") };
}

type Db = SupabaseClient;

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  fail_count: number | null;
}

export interface DispatchStats {
  alerts: number;
  sessions: number;
  planned: number;
  sent: number;
  failed: number;
  removedSubscriptions: number;
}

async function pagedSelect<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  maxPages = 20,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * 1000;
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    const batch = (data || []) as T[];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  return rows;
}

/** Satu putaran pengiriman. Aman dijalankan berulang: notifikasi yang sama tidak terkirim dua kali. */
export async function runAlertDispatch(db: Db, vapid: VapidKeys, nowMs: number = Date.now()): Promise<DispatchStats> {
  const stats: DispatchStats = { alerts: 0, sessions: 0, planned: 0, sent: 0, failed: 0, removedSubscriptions: 0 };
  const nowIso = new Date(nowMs).toISOString();

  // Bersih-bersih: pantauan yang sudah lewat masa aktifnya, langganan yang terus gagal, dan
  // langganan yang sudah tidak punya pantauan (lebih dari sehari).
  await db.from("photo_alerts").delete().lt("expires_at", new Date(nowMs - 86_400_000).toISOString());
  await db.from("push_subscriptions").delete().gte("fail_count", 10);
  const staleSubs = await pagedSelect<{ id: string }>((from, to) =>
    db
      .from("push_subscriptions")
      .select("id")
      .lt("created_at", new Date(nowMs - 86_400_000).toISOString())
      .order("id")
      .range(from, to),
  5);
  if (staleSubs.length > 0) {
    const inUse = new Set(
      (
        await pagedSelect<{ subscription_id: string }>((from, to) =>
          db.from("photo_alerts").select("subscription_id").order("subscription_id").range(from, to),
        5)
      ).map((row) => row.subscription_id),
    );
    const orphans = staleSubs.map((row) => row.id).filter((id) => !inUse.has(id));
    for (let start = 0; start < orphans.length; start += 200) {
      await db.from("push_subscriptions").delete().in("id", orphans.slice(start, start + 200));
    }
  }

  const alerts = await pagedSelect<AlertRow>((from, to) =>
    db.from("photo_alerts").select(ALERT_COLUMNS).gt("expires_at", nowIso).order("created_at").range(from, to),
  5);
  stats.alerts = alerts.length;
  if (alerts.length === 0) return stats;

  const minFrom = alerts.reduce((min, a) => (a.date_from < min ? a.date_from : min), alerts[0].date_from);
  const maxTo = alerts.reduce((max, a) => (a.date_to > max ? a.date_to : max), alerts[0].date_to);
  const slugs = new Set(alerts.map((a) => a.location_slug));

  const allSessions = await pagedSelect<AlertSession>((from, to) =>
    db
      .from("sessions")
      .select("id,location,session_date,instagram_link,created_at,deleted_at")
      .is("deleted_at", null)
      .gte("session_date", minFrom)
      .lt("session_date", addDays(maxTo, 1))
      .order("id")
      .range(from, to),
  5);
  const sessions = allSessions.filter((session) => alerts.some((alert) => slugs.has(alert.location_slug) && alertCoversSession(alert, session)));
  stats.sessions = sessions.length;
  if (sessions.length === 0) return stats;

  // Foto bertanda AI hanya perlu untuk sesi yang dipantau dengan ciri motor.
  const photosBySession = new Map<number, PhotoMetadata[]>();
  const criteriaAlerts = alerts.filter(alertHasCriteria);
  const photoSessionIds = sessions
    .filter((session) => criteriaAlerts.some((alert) => alertCoversSession(alert, session)))
    .map((session) => session.id);
  if (photoSessionIds.length > 0) {
    // created_at foto tersimpan jam WIB tanpa zona: bandingkan dengan teks jam WIB juga.
    const sinceMs = Math.min(...criteriaAlerts.map((a) => parseDbTime(a.created_at)));
    const since = toDbWallClock(sinceMs);
    for (let start = 0; start < photoSessionIds.length; start += 50) {
      const chunk = photoSessionIds.slice(start, start + 50);
      const rows = await pagedSelect<PhotoMetadata>((from, to) =>
        db
          .from("photos")
          .select(`${SERVER_PHOTO_COLUMNS},created_at`)
          .in("session_id", chunk)
          .gt("created_at", since)
          .order("id")
          .range(from, to),
      );
      for (const row of rows) {
        const list = photosBySession.get(row.session_id) ?? [];
        list.push(row);
        photosBySession.set(row.session_id, list);
      }
    }
  }

  const delivered = new Map<string, Set<AlertKind>>();
  const alertIds = alerts.map((a) => a.id);
  const sessionIds = sessions.map((s) => s.id);
  for (let start = 0; start < alertIds.length; start += 200) {
    const rows = await pagedSelect<{ alert_id: string; session_id: number; kind: AlertKind }>((from, to) =>
      db
        .from("photo_alert_deliveries")
        .select("alert_id,session_id,kind")
        .in("alert_id", alertIds.slice(start, start + 200))
        .in("session_id", sessionIds.slice(0, 1000))
        .range(from, to),
    );
    for (const row of rows) {
      const key = `${row.alert_id}:${row.session_id}`;
      const set = delivered.get(key) ?? new Set<AlertKind>();
      set.add(row.kind);
      delivered.set(key, set);
    }
  }

  const planned = planAlertNotifications({ alerts, sessions, photosBySession, delivered, nowMs }).slice(0, 300);
  stats.planned = planned.length;
  if (planned.length === 0) return stats;

  const subscriptionIds = [...new Set(planned.map((p) => p.alert.subscription_id))];
  const subscriptions = new Map<string, SubscriptionRow>();
  for (let start = 0; start < subscriptionIds.length; start += 200) {
    const { data, error } = await db
      .from("push_subscriptions")
      .select("id,endpoint,p256dh,auth,fail_count")
      .in("id", subscriptionIds.slice(start, start + 200));
    if (error) throw error;
    for (const row of (data || []) as SubscriptionRow[]) subscriptions.set(row.id, row);
  }

  const gone = new Set<string>();
  for (const plan of planned) {
    const subscription = subscriptions.get(plan.alert.subscription_id);
    if (!subscription || gone.has(subscription.id)) continue;
    // Catat dulu (unik per pantauan + sesi + jenis), baru kirim: tidak ada kiriman ganda.
    const { data: claimed, error: claimError } = await db
      .from("photo_alert_deliveries")
      .upsert(
        { alert_id: plan.alert.id, session_id: plan.session.id, kind: plan.kind, match_count: plan.matchCount },
        { onConflict: "alert_id,session_id,kind", ignoreDuplicates: true },
      )
      .select("alert_id");
    if (claimError) throw claimError;
    if (!claimed || claimed.length === 0) continue;

    const result = await sendWebPush(subscription, buildAlertNotification(plan), vapid, {
      topic: `kabar-${plan.session.id}`,
    });
    if (result.ok) {
      stats.sent += 1;
      await db
        .from("push_subscriptions")
        .update({ last_sent_at: nowIso, fail_count: 0 })
        .eq("id", subscription.id);
      continue;
    }
    stats.failed += 1;
    const failure = result as Extract<PushResult, { ok: false }>;
    if (failure.gone) {
      gone.add(subscription.id);
      await db.from("push_subscriptions").delete().eq("id", subscription.id);
      stats.removedSubscriptions += 1;
      continue;
    }
    // Gagal sementara: hapus catatan supaya dicoba lagi di putaran berikutnya.
    await db
      .from("photo_alert_deliveries")
      .delete()
      .eq("alert_id", plan.alert.id)
      .eq("session_id", plan.session.id)
      .eq("kind", plan.kind);
    await db
      .from("push_subscriptions")
      .update({ fail_count: (subscription.fail_count ?? 0) + 1 })
      .eq("id", subscription.id);
    console.error("Kabari saya: kirim gagal", failure.status, failure.message);
  }
  return stats;
}
