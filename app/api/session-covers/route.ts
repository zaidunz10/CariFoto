import { NextRequest, NextResponse } from "next/server";
import { getHiddenPhotoIds } from "@/lib/hidden-photos";
import { getSessionCover } from "@/lib/photographer-data";

// Sampul kecil untuk baris daftar sesi & kartu fotografer: foto pertama bertag AI, atau
// foto pertama di folder Drive sesi itu.
// Browser hanya meminta sesi yang sedang tampil (paling banyak MAX_IDS), dan tiap sesi
// di-cache sehari di server, jadi Supabase jarang ditanya ulang.
const MAX_IDS = 48;

export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("ids") || "")
    .split(",")
    .map((value) => Number(value))
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .slice(0, MAX_IDS);

  if (ids.length === 0) {
    return NextResponse.json({ covers: {} }, { status: 400 });
  }

  // Sesi tanpa foto bertag AI mengambil sampul dari Drive: batasi beberapa sekaligus.
  const covers: Record<number, { coverFileId: string | null; photoCount: number }> = {};
  let index = 0;
  const hiddenIds = await getHiddenPhotoIds();
  async function worker() {
    while (index < ids.length) {
      const id = ids[index++];
      const cover = await getSessionCover(id);
      // Sampul yang disembunyikan admin tidak dipakai.
      covers[id] =
        cover.coverFileId && hiddenIds.has(cover.coverFileId) ? { ...cover, coverFileId: null } : cover;
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));

  return NextResponse.json(
    { covers },
    { headers: { "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" } },
  );
}
