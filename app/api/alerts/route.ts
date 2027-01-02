import { NextRequest, NextResponse } from "next/server";
import {
  alertConsentText,
  MAX_ALERTS_PER_DEVICE,
  PLATE_CONSENT_TEXT,
  todayWib,
  validateAlertInput,
} from "@/lib/alerts";
import { ALERT_COLUMNS, hashManageKey, isValidManageKey, validatePushSubscription } from "@/lib/alerts-server";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { getServiceSupabaseClient } from "@/lib/supabase-server";
import { vapidFromEnv } from "@/lib/web-push";

// Daftar "Kabari saya" baru untuk perangkat ini. Tanpa login: perangkat dikenali dari
// langganan notifikasi browser + kunci kelola acak yang disimpan di browser.

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!takeRateLimit(`alert:${clientIp(request.headers)}`, 10, 10 * 60_000)) {
    return reply(429, { error: "Terlalu banyak permintaan. Coba lagi beberapa menit lagi." });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return reply(400, { error: "Permintaan tidak valid." });

  const client = getServiceSupabaseClient();
  if (!client || !vapidFromEnv()) return reply(503, { error: "Kabari saya belum disetel di server." });

  const subscription = validatePushSubscription(body.subscription);
  if (!subscription) return reply(400, { error: "Browser ini belum bisa menerima notifikasi. Pakai Chrome terbaru." });
  if (!isValidManageKey(body.manageKey)) return reply(400, { error: "Kunci perangkat tidak valid. Muat ulang halaman." });

  const parsed = validateAlertInput({ ...(body.alert as object), consent: body.consent, plateConsent: body.plateConsent }, todayWib());
  if (!parsed.ok) return reply(400, { error: parsed.error });
  const input = parsed.value;

  try {
    const { data: subRows, error: subError } = await client
      .from("push_subscriptions")
      .upsert(
        {
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
          manage_key_hash: hashManageKey(body.manageKey),
          user_agent: (request.headers.get("user-agent") || "").slice(0, 300),
          fail_count: 0,
        },
        { onConflict: "endpoint" },
      )
      .select("id");
    if (subError) throw subError;
    const subscriptionId = (subRows as Array<{ id: string }> | null)?.[0]?.id;
    if (!subscriptionId) throw new Error("Langganan tidak tersimpan");

    const nowIso = new Date().toISOString();
    const { count, error: countError } = await client
      .from("photo_alerts")
      .select("id", { count: "exact", head: true })
      .eq("subscription_id", subscriptionId)
      .gt("expires_at", nowIso);
    if (countError) throw countError;
    if ((count ?? 0) >= MAX_ALERTS_PER_DEVICE) {
      return reply(400, { error: `Paling banyak ${MAX_ALERTS_PER_DEVICE} Kabari saya aktif per perangkat. Hapus yang lama dulu.` });
    }

    const expiresAt = new Date(Date.now() + input.days * 86_400_000);
    const untilLabel = expiresAt.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
    const consentText = [alertConsentText(untilLabel), input.plate ? PLATE_CONSENT_TEXT : ""].filter(Boolean).join(" ");
    const { data: alertRows, error: alertError } = await client
      .from("photo_alerts")
      .insert({
        subscription_id: subscriptionId,
        location_slug: input.locationSlug,
        location_label: input.locationLabel,
        date_from: input.dateFrom,
        date_to: input.dateTo,
        bike_model: input.bikeModel,
        bike_color: input.bikeColor,
        jacket_color: input.jacketColor,
        plate: input.plate,
        consent_text: consentText,
        expires_at: expiresAt.toISOString(),
      })
      .select(ALERT_COLUMNS);
    if (alertError) throw alertError;
    return reply(200, { alert: (alertRows as unknown[] | null)?.[0] ?? null });
  } catch (error) {
    console.error("alerts create gagal:", error);
    return reply(502, { error: "Kabari saya belum tersimpan. Coba lagi sebentar." });
  }
}
