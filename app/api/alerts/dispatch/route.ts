import { NextRequest, NextResponse } from "next/server";
import { isCronSecretValid, runAlertDispatch } from "@/lib/alerts-server";
import { getServiceSupabaseClient } from "@/lib/supabase-server";
import { vapidFromEnv } from "@/lib/web-push";

// Dipanggil pg_cron (Supabase) tiap 10 menit dengan header x-cron-secret = SERVER_SECRET.
export async function POST(request: NextRequest) {
  if (!isCronSecretValid(request.headers.get("x-cron-secret"))) {
    return NextResponse.json({ error: "Tidak diizinkan." }, { status: 401 });
  }
  const client = getServiceSupabaseClient();
  const vapid = vapidFromEnv();
  if (!client || !vapid) {
    return NextResponse.json({ error: "Kabari saya belum disetel (kunci VAPID / service role kosong)." }, { status: 503 });
  }
  try {
    const stats = await runAlertDispatch(client, vapid);
    return NextResponse.json({ ok: true, ...stats }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("alerts dispatch gagal:", error);
    return NextResponse.json({ error: "Pengiriman gagal, dicoba lagi di putaran berikutnya." }, { status: 500 });
  }
}
