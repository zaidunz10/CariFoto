import { NextRequest, NextResponse } from "next/server";
import { ownedSessionIds } from "@/lib/admin-auth";
import { getServiceSupabaseClient } from "@/lib/supabase-server";

// Dashboard fotografer (/app): foto di sesinya yang disembunyikan admin karena permintaan
// rider, supaya fotografer ikut menghapusnya dari Google Drive.

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { appToken?: unknown } | null;
  const ids = await ownedSessionIds(body?.appToken);
  if (!ids) return reply(401, { error: "Login kedaluwarsa.", code: "APP_TOKEN_INVALID" });
  if (ids.length === 0) return reply(200, { hidden: [] });

  const client = getServiceSupabaseClient();
  if (!client) return reply(200, { hidden: [] });

  const { data, error } = await client
    .from("hidden_photos")
    .select("drive_file_id,session_id,file_name,hidden_at")
    .in("session_id", ids.slice(0, 1000))
    .order("hidden_at", { ascending: false })
    .limit(200);
  // Tabel belum dibuat: anggap belum ada foto yang disembunyikan.
  if (error) return reply(200, { hidden: [] });
  return reply(200, { hidden: data || [] });
}
