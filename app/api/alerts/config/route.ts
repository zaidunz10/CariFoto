import { connection, NextResponse } from "next/server";
import { getServiceSupabaseClient } from "@/lib/supabase-server";
import { vapidFromEnv } from "@/lib/web-push";

// Kunci publik notifikasi (VAPID) untuk browser. Dibaca saat diminta, bukan saat build.
export async function GET() {
  await connection();
  const vapid = vapidFromEnv();
  const enabled = Boolean(vapid && getServiceSupabaseClient());
  return NextResponse.json(
    { enabled, publicKey: enabled ? vapid!.publicKey : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
