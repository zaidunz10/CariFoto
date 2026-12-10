import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import { getLocationList } from "@/lib/location-data";

export const metadata: Metadata = {
  title: "Lokasi Hunting Foto Motor",
  description:
    "Semua lokasi sesi foto motoran di CariFotoku: sunmori & satmori Ciwidey, Lembang, Cijapati, Ciater Subang, Kuningan, dan lainnya. Pilih lokasi untuk melihat semua sesi fotografer di sana.",
  alternates: { canonical: "/lokasi" },
};

async function LocationList() {
  const locations = await getLocationList();

  if (locations.length === 0) {
    return (
      <p className="mt-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8]">
        Belum ada lokasi.
      </p>
    );
  }

  return (
    <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {locations.map((l) => (
        <li key={l.slug}>
          <Link
            href={`/lokasi/${l.slug}`}
            prefetch={false}
            className="flex items-center gap-3 rounded-2xl border border-[#302A3A] bg-[#181520] p-4 transition hover:border-[#7B4FE0]"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-white">{l.name}</span>
              <span className="block truncate text-[11px] text-[#AAA1B8]">{l.sessionCount} sesi</span>
            </span>
            <span className="shrink-0 text-lg text-[#6F6680]">›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function LocationsPage() {
  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-5 pb-28 text-white sm:px-8 lg:px-12">
      <div className="mx-auto w-full max-w-5xl">
        <Link href="/" className="text-xs font-bold text-[#AAA1B8] transition hover:text-white">
          ← Cari foto
        </Link>
        <h1 className="mt-3 text-2xl font-black">Lokasi Hunting Foto Motor</h1>
        <p className="mt-1 text-xs text-[#AAA1B8] sm:text-sm">
          Pilih lokasi untuk melihat semua sesi foto sunmori & satmori di sana.
        </p>
        <Suspense
          fallback={
            <p className="mt-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8]">
              Memuat daftar lokasi...
            </p>
          }
        >
          <LocationList />
        </Suspense>
      </div>
      <BottomNav active="home" />
    </main>
  );
}
