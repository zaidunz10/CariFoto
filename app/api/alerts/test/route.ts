import { NextRequest, NextResponse } from "next/server";
import { hashManageKey, isValidManageKey } from "@/lib/alerts-server";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { getServiceSupabaseClient } from "@/lib/supabase-server";
import { sendWebPush, vapidFromEnv } from "@/lib/web-push";

// Tombol "Kirim notifikasi uji" di /kabar: memastikan notifikasi benar-benar sampai ke perangkat ini.

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!takeRateLimit(`alert-test:${clientIp(request.headers)}`, 3, 10 * 60_000)) {
    return reply(429, { error: "Notifikasi uji sudah dikirim beberapa kali. Coba lagi 10 menit lagi." });
  }
  const body = (await request.json().catch(() => null)) as { manageKey?: unknown } | null;
  if (!isValidManageKey(body?.manageKey)) return reply(400, { error: "Belum ada Kabari saya di perangkat ini." });
  const client = getServiceSupabaseClient();
  const vapid = vapidFromEnv();
  if (!client || !vapid) return reply(503, { error: "Kabari saya belum disetel di server." });

  const { data, error } = await client
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("manage_key_hash", hashManageKey(body.manageKey))
    .limit(5);
  if (error) return reply(502, { error: "Server sedang bermasalah. Coba lagi sebentar." });
  const subs = (data || []) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;
  if (subs.length === 0) return reply(404, { error: "Belum ada Kabari saya di perangkat ini." });

  let sent = 0;
  let lastError = "";
  for (const sub of subs) {
    const result = await sendWebPush(
      sub,
      { title: "Notifikasi uji berhasil", body: "Kabari saya di perangkat ini sudah siap.", url: "/kabar", tag: "kabar-uji" },
      vapid,
      { urgency: "high", ttlSeconds: 600 },
    );
    if (result.ok) sent += 1;
    else {
      lastError = `kode ${result.status}`;
      if (result.gone) await client.from("push_subscriptions").delete().eq("id", sub.id);
    }
  }
  if (sent === 0) return reply(502, { error: `Notifikasi uji belum terkirim (${lastError}). Coba daftar ulang Kabari saya.` });
  return reply(200, { ok: true, sent });
}
