import { NextRequest, NextResponse } from "next/server";
import { cleanPlateQuery, matchPlateRows, SERVER_PHOTO_COLUMNS } from "@/lib/plate-privacy";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { getServerSupabaseClient } from "@/lib/supabase-server";
import type { PhotoMetadata } from "@/lib/types";
import { buildPlateOnlyOrFilter } from "@/lib/vehicle-scan";

// Pencarian plat nomor. Kolom plat hanya dibaca di sini (kunci service role); browser menerima
// foto yang cocok dengan plat yang diketik, beserta nomor platnya kalau pencariannya cukup
// spesifik (PLATE_TEXT_LIMIT di lib/plate-privacy.ts).

const PAGE_SIZE = 1000;
const MAX_GLOBAL_PAGES = 25;
const MAX_SESSION_IDS = 500;
const ID_CHUNK = 100;

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!takeRateLimit(`plate:${clientIp(request.headers)}`, 40, 5 * 60_000)) {
    return fail(429, "Terlalu banyak pencarian plat. Tunggu beberapa menit lalu coba lagi.");
  }

  const body = (await request.json().catch(() => null)) as {
    plate?: unknown;
    sessionIds?: unknown;
    scope?: unknown;
  } | null;
  const plate = cleanPlateQuery(body?.plate);
  if (!plate) return fail(400, "Plat nomor kosong.");

  const sessionIds = Array.isArray(body?.sessionIds)
    ? [...new Set(body.sessionIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(
        0,
        MAX_SESSION_IDS,
      )
    : [];
  const isGlobal = body?.scope === "global";
  if (sessionIds.length === 0 && !isGlobal) return fail(400, "Sesi belum dipilih.");

  const client = getServerSupabaseClient();
  if (!client) return fail(503, "Pencarian plat belum disetel di server.");

  const rows: PhotoMetadata[] = [];
  try {
    if (sessionIds.length > 0) {
      for (let start = 0; start < sessionIds.length; start += ID_CHUNK) {
        const chunk = sessionIds.slice(start, start + ID_CHUNK);
        for (let page = 0; ; page += 1) {
          const from = page * PAGE_SIZE;
          const { data, error } = await client
            .from("photos")
            .select(SERVER_PHOTO_COLUMNS)
            .in("session_id", chunk)
            .not("plate_number", "is", null)
            .order("id", { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
          if (error) throw error;
          const batch = (data || []) as PhotoMetadata[];
          rows.push(...batch);
          if (batch.length < PAGE_SIZE) break;
        }
      }
    } else {
      const orFilter = buildPlateOnlyOrFilter(plate);
      if (orFilter) {
        for (let page = 0; page < MAX_GLOBAL_PAGES; page += 1) {
          const from = page * PAGE_SIZE;
          const { data, error } = await client
            .from("photos")
            .select(SERVER_PHOTO_COLUMNS)
            .or(orFilter)
            .order("id", { ascending: false })
            .range(from, from + PAGE_SIZE - 1);
          if (error) throw error;
          const batch = (data || []) as PhotoMetadata[];
          rows.push(...batch);
          if (batch.length < PAGE_SIZE) break;
        }
      }
    }
  } catch (error) {
    console.error("plate-match gagal:", error);
    return fail(502, "Pencarian plat sedang bermasalah. Coba lagi sebentar.");
  }

  return NextResponse.json(
    { matches: matchPlateRows(rows, plate) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
