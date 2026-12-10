import Link from "next/link";
import PhotographerAppCta from "@/components/PhotographerAppCta";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import PhotographerAvatar from "@/components/PhotographerAvatar";
import { getPhotographerList } from "@/lib/photographer-data";

export const metadata: Metadata = {
  title: "Daftar Fotografer Motor",
  description:
    "Semua fotografer hunting motor di CariFotoku. Buka studio fotografer favoritmu untuk melihat semua sesi sunmori, satmori, dan foto motoran di Ciwidey, Lembang, Cijapati, dan lainnya.",
  alternates: { canonical: "/fotografer" },
};

const numberFormat = new Intl.NumberFormat("id-ID");

async function PhotographerList() {
  const photographers = await getPhotographerList();

  if (photographers.length === 0) {
    return (
      <p className="mt-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8]">
        Belum ada fotografer.
      </p>
    );
  }

  return (
    <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {photographers.map((p) => (
        <li key={p.slug}>
          <Link
            href={`/fotografer/${p.slug}`}
            prefetch={false}
            className="flex items-center gap-3 rounded-2xl border border-[#302A3A] bg-[#181520] p-3 transition hover:border-[#7B4FE0]"
          >
            <PhotographerAvatar handle={p.handle} avatarUrl={p.avatarUrl} className="h-12 w-12 text-sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-white">@{p.handle}</span>
              <span className="block truncate text-[11px] text-[#AAA1B8]">
                {p.sessionCount} sesi
                {p.photoCount > 0 ? ` · ${numberFormat.format(p.photoCount)} foto` : ""}
                {p.topLocation ? ` · ${p.topLocation}` : ""}
              </span>
            </span>
            <span className="shrink-0 text-lg text-[#6F6680]">›</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function PhotographersPage() {
  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-5 pb-28 text-white sm:px-8 lg:px-12">
      <div className="mx-auto w-full max-w-5xl">
        <Link href="/" className="text-xs font-bold text-[#AAA1B8] transition hover:text-white">
          ← Cari foto
        </Link>
        <h1 className="mt-3 text-2xl font-black">Fotografer</h1>
        <p className="mt-1 text-xs text-[#AAA1B8] sm:text-sm">
          Buka studio fotografer untuk melihat semua sesinya.
        </p>
        <PhotographerAppCta className="mt-4" />
        <Suspense
          fallback={
            <p className="mt-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8]">
              Memuat daftar fotografer...
            </p>
          }
        >
          <PhotographerList />
        </Suspense>
      </div>
      <BottomNav active="home" />
    </main>
  );
}
