import { NextRequest, NextResponse } from "next/server";
import { ALERT_COLUMNS, hashManageKey, isValidManageKey } from "@/lib/alerts-server";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { getServiceSupabaseClient } from "@/lib/supabase-server";

// Daftar "Kabari saya" milik perangkat ini (dikenali dari kunci kelola di browser).

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!takeRateLimit(`alert-list:${clientIp(request.headers)}`, 60, 10 * 60_000)) {
    return reply(429, { error: "Terlalu banyak permintaan. Coba lagi sebentar." });
  }
  const body = (await request.json().catch(() => null)) as { manageKey?: unknown } | null;
  if (!isValidManageKey(body?.manageKey)) return reply(200, { alerts: [] });
  const client = getServiceSupabaseClient();
  if (!client) return reply(503, { error: "Kabari saya belum disetel di server." });
  try {
    const { data: subs, error: subError } = await client
      .from("push_subscriptions")
      .select("id")
      .eq("manage_key_hash", hashManageKey(body.manageKey));
    if (subError) throw subError;
    const ids = ((subs || []) as Array<{ id: string }>).map((s) => s.id);
    if (ids.length === 0) return reply(200, { alerts: [] });
    const { data, error } = await client
      .from("photo_alerts")
      .select(ALERT_COLUMNS)
      .in("subscription_id", ids)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    if (error) throw error;
    return reply(200, { alerts: data || [] });
  } catch (error) {
    console.error("alerts list gagal:", error);
    return reply(502, { error: "Daftar Kabari saya belum bisa dimuat." });
  }
}
