import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import SiteHeader from "@/components/SiteHeader";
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
      <p className="mt-6 rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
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
            className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 transition hover:border-ink"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-ink">{l.name}</span>
              <span className="block truncate text-[11px] text-muted">{l.sessionCount} sesi</span>
            </span>
            <span className="shrink-0 text-lg text-muted">›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function LocationsPage() {
  return (
    <main className="min-h-screen w-full bg-paper pb-28 text-ink md:pb-12">
      <SiteHeader active="home" />
      <div className="px-4 py-6 sm:px-[5%] md:py-10">
      <div className="mx-auto w-full max-w-5xl">
        <Link href="/" className="text-xs font-bold text-muted transition hover:text-ink">
          ← Cari foto
        </Link>
        <h1 className="mt-3 text-2xl font-black">Lokasi Hunting Foto Motor</h1>
        <p className="mt-1 text-xs text-muted sm:text-sm">
          Pilih lokasi untuk melihat semua sesi foto sunmori & satmori di sana.
        </p>
        <Suspense
          fallback={
            <p className="mt-6 rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
              Memuat daftar lokasi...
            </p>
          }
        >
          <LocationList />
        </Suspense>
      </div>
      </div>
      <BottomNav active="home" />
    </main>
  );
}
