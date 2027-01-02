import { NextRequest, NextResponse } from "next/server";
import { isAdminEmail, verifyAppToken } from "@/lib/admin-auth";
import { invalidateHiddenPhotoCache } from "@/lib/hidden-photos";
import { isDriveFileId } from "@/lib/photo-reports";
import { getServiceSupabaseClient } from "@/lib/supabase-server";

// Halaman admin "Laporan foto". Semua aksi lewat POST dengan token aplikasi di body
// (bukan di alamat), dan email pemilik token harus email admin.

type Client = NonNullable<ReturnType<typeof getServiceSupabaseClient>>;

interface ReportRow {
  id: number;
  session_id: number;
  drive_file_id: string;
  file_name: string | null;
  reason: string;
  note: string | null;
  contact: string | null;
  status: string;
  created_at: string;
  handled_at: string | null;
}

interface HiddenRow {
  drive_file_id: string;
  session_id: number | null;
  file_name: string | null;
  hidden_at: string;
}

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function sessionInfo(client: Client, ids: number[]) {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (unique.length === 0) return {};
  const { data } = await client
    .from("sessions")
    .select("id,location,session_date,instagram_link,whatsapp_number")
    .in("id", unique);
  type Info = {
    location: string | null;
    session_date: string | null;
    instagram_link: string | null;
    whatsapp_number: string | null;
  };
  const map: Record<number, Info> = {};
  for (const row of (data || []) as Array<Info & { id: number }>) {
    map[row.id] = {
      location: row.location,
      session_date: row.session_date,
      instagram_link: row.instagram_link,
      whatsapp_number: row.whatsapp_number,
    };
  }
  return map;
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return reply(400, { error: "Permintaan tidak valid." });

  const email = await verifyAppToken(body.appToken);
  if (!email) return reply(401, { error: "Login kedaluwarsa. Login lagi dengan Google.", code: "APP_TOKEN_INVALID" });
  if (!isAdminEmail(email)) return reply(403, { error: "Halaman ini khusus admin." });

  const client = getServiceSupabaseClient();
  if (!client) return reply(503, { error: "Server belum disetel (kunci service role kosong)." });

  try {
    switch (String(body.action ?? "")) {
      case "list": {
        const handled = body.status === "handled";
        let query = client
          .from("photo_reports")
          .select("id,session_id,drive_file_id,file_name,reason,note,contact,status,created_at,handled_at")
          .order(handled ? "handled_at" : "created_at", { ascending: false })
          .limit(200);
        query = handled ? query.in("status", ["hidden", "rejected"]) : query.eq("status", "pending");
        const { data, error } = await query;
        if (error) throw error;
        const reports = (data || []) as ReportRow[];
        return reply(200, { reports, sessions: await sessionInfo(client, reports.map((r) => r.session_id)) });
      }
      case "hidden-list": {
        const { data, error } = await client
          .from("hidden_photos")
          .select("drive_file_id,session_id,file_name,hidden_at")
          .order("hidden_at", { ascending: false })
          .limit(200);
        if (error) throw error;
        const hidden = (data || []) as HiddenRow[];
        return reply(200, {
          hidden,
          sessions: await sessionInfo(client, hidden.map((h) => Number(h.session_id))),
        });
      }
      case "hide": {
        const reportId = Number(body.reportId);
        if (!Number.isInteger(reportId) || reportId <= 0) return reply(400, { error: "Laporan tidak valid." });
        const { data: report, error: readError } = await client
          .from("photo_reports")
          .select("id,session_id,drive_file_id,file_name")
          .eq("id", reportId)
          .maybeSingle();
        if (readError) throw readError;
        if (!report) return reply(404, { error: "Laporan tidak ditemukan." });
        const row = report as { id: number; session_id: number; drive_file_id: string; file_name: string | null };

        const { error: hideError } = await client.from("hidden_photos").upsert(
          {
            drive_file_id: row.drive_file_id,
            session_id: row.session_id,
            file_name: row.file_name,
            report_id: row.id,
            hidden_by: email,
          },
          { onConflict: "drive_file_id", ignoreDuplicates: true },
        );
        if (hideError) throw hideError;
        // Tanda AI (plat, motor, warna) ikut dihapus, jadi foto tidak muncul di pencarian motor.
        const { error: deleteError } = await client.from("photos").delete().eq("drive_file_id", row.drive_file_id);
        if (deleteError) throw deleteError;
        const { error: updateError } = await client
          .from("photo_reports")
          .update({ status: "hidden", handled_at: new Date().toISOString(), handled_by: email })
          .eq("drive_file_id", row.drive_file_id)
          .eq("status", "pending");
        if (updateError) throw updateError;
        invalidateHiddenPhotoCache();
        return reply(200, { ok: true });
      }
      case "reject": {
        const reportId = Number(body.reportId);
        if (!Number.isInteger(reportId) || reportId <= 0) return reply(400, { error: "Laporan tidak valid." });
        const { error } = await client
          .from("photo_reports")
          .update({ status: "rejected", handled_at: new Date().toISOString(), handled_by: email })
          .eq("id", reportId)
          .eq("status", "pending");
        if (error) throw error;
        return reply(200, { ok: true });
      }
      case "restore": {
        if (!isDriveFileId(body.driveFileId)) return reply(400, { error: "Foto tidak valid." });
        const { error } = await client.from("hidden_photos").delete().eq("drive_file_id", body.driveFileId);
        if (error) throw error;
        invalidateHiddenPhotoCache();
        return reply(200, { ok: true });
      }
      default:
        return reply(400, { error: "Aksi tidak dikenal." });
    }
  } catch (error) {
    console.error("admin/reports gagal:", error);
    return reply(502, { error: "Server sedang bermasalah. Coba lagi sebentar." });
  }
}
