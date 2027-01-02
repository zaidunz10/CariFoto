import { NextRequest, NextResponse } from "next/server";
import { hashManageKey, isValidManageKey } from "@/lib/alerts-server";
import { getServiceSupabaseClient } from "@/lib/supabase-server";

// Hapus satu "Kabari saya", atau hentikan semuanya di perangkat ini (langganan ikut dihapus).

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { manageKey?: unknown; alertId?: unknown; all?: unknown } | null;
  if (!isValidManageKey(body?.manageKey)) return reply(400, { error: "Kunci perangkat tidak valid." });
  const client = getServiceSupabaseClient();
  if (!client) return reply(503, { error: "Kabari saya belum disetel di server." });
  try {
    const { data: subs, error: subError } = await client
      .from("push_subscriptions")
      .select("id")
      .eq("manage_key_hash", hashManageKey(body.manageKey));
    if (subError) throw subError;
    const ids = ((subs || []) as Array<{ id: string }>).map((s) => s.id);
    if (ids.length === 0) return reply(200, { ok: true });
    if (body.all === true) {
      // Langganan dihapus: pantauan dan catatan kirimnya ikut terhapus (cascade).
      const { error } = await client.from("push_subscriptions").delete().in("id", ids);
      if (error) throw error;
      return reply(200, { ok: true });
    }
    if (typeof body.alertId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.alertId)) {
      return reply(400, { error: "Kabari saya tidak valid." });
    }
    const { error } = await client.from("photo_alerts").delete().eq("id", body.alertId).in("subscription_id", ids);
    if (error) throw error;
    return reply(200, { ok: true });
  } catch (error) {
    console.error("alerts delete gagal:", error);
    return reply(502, { error: "Belum berhasil dihapus. Coba lagi sebentar." });
  }
}
