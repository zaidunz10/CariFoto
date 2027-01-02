import { NextRequest, NextResponse } from "next/server";
import { hashReporter } from "@/lib/admin-auth";
import { validateReportInput } from "@/lib/photo-reports";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { getServiceSupabaseClient } from "@/lib/supabase-server";

// Rider minta foto dihapus. Tanpa login; dibatasi per perangkat/IP supaya tidak dipakai iseng.
// Admin yang memutuskan di /admin/laporan.

const MAX_REPORTS_PER_DAY = 20;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  if (!takeRateLimit(`report:${ip}`, 5, 10 * 60_000)) {
    return reply(429, { error: "Terlalu banyak laporan dari perangkat ini. Coba lagi nanti." });
  }

  const parsed = validateReportInput(await request.json().catch(() => null));
  if (!parsed.ok) return reply(400, { error: parsed.error });
  const input = parsed.value;

  const client = getServiceSupabaseClient();
  if (!client) return reply(503, { error: "Fitur laporan belum disetel di server." });

  const reporterHash = hashReporter(ip);
  try {
    const { data: sessionRow, error: sessionError } = await client
      .from("sessions")
      .select("id,deleted_at")
      .eq("id", input.sessionId)
      .maybeSingle();
    if (sessionError) throw sessionError;
    if (!sessionRow || (sessionRow as { deleted_at?: string | null }).deleted_at) {
      return reply(404, { error: "Sesi foto tidak ditemukan." });
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recent, error: recentError } = await client
      .from("photo_reports")
      .select("drive_file_id,status")
      .eq("reporter_hash", reporterHash)
      .gte("created_at", since)
      .limit(MAX_REPORTS_PER_DAY + 1);
    if (recentError) throw recentError;
    const recentRows = (recent || []) as Array<{ drive_file_id: string; status: string }>;
    // Foto yang sama sudah dilaporkan perangkat ini dan masih menunggu: cukup satu laporan.
    if (recentRows.some((row) => row.drive_file_id === input.driveFileId && row.status === "pending")) {
      return reply(200, { ok: true, duplicate: true });
    }
    if (recentRows.length >= MAX_REPORTS_PER_DAY) {
      return reply(429, { error: "Batas laporan hari ini sudah tercapai. Coba lagi besok." });
    }

    const { error: insertError } = await client.from("photo_reports").insert({
      session_id: input.sessionId,
      drive_file_id: input.driveFileId,
      file_name: input.fileName,
      reason: input.reason,
      note: input.note,
      contact: input.contact,
      reporter_hash: reporterHash,
    });
    if (insertError) throw insertError;
  } catch (error) {
    console.error("photo-report gagal:", error);
    return reply(502, { error: "Laporan belum terkirim. Coba lagi sebentar." });
  }

  return reply(200, { ok: true });
}
