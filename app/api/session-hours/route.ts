import { NextRequest, NextResponse } from "next/server";
import { getSessionHours } from "@/lib/photographer-data";

// Jam motret beberapa sesi sekaligus, untuk filter & kartu di halaman Fotografer.
// Tiap sesi di-cache sehari di server; panggilan Drive dibatasi beberapa sekaligus.
const MAX_IDS = 48;
const CONCURRENCY = 6;

export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("ids") || "")
    .split(",")
    .map((value) => Number(value))
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .slice(0, MAX_IDS);

  if (ids.length === 0) {
    return NextResponse.json({ hours: {} }, { status: 400 });
  }

  const hours: Record<number, { start: number; end: number } | null> = {};
  let index = 0;
  async function worker() {
    while (index < ids.length) {
      const id = ids[index++];
      hours[id] = await getSessionHours(id);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));

  return NextResponse.json(
    { hours },
    { headers: { "Cache-Control": "public, max-age=1800, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
