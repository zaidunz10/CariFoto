import PhotographerAppCta from "@/components/PhotographerAppCta";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import SiteHeader from "@/components/SiteHeader";
import PhotographerDirectory from "@/components/PhotographerDirectory";
import { getPhotographerList } from "@/lib/photographer-data";
import { getLocationList } from "@/lib/location-data";

export const metadata: Metadata = {
  title: "Daftar Fotografer Motor",
  description:
    "Semua fotografer hunting motor di CariFotoku. Buka studio fotografer favoritmu untuk melihat semua sesi sunmori, satmori, dan foto motoran di Ciwidey, Lembang, Cijapati, dan lainnya.",
  alternates: { canonical: "/fotografer" },
};

async function PhotographerList() {
  const [photographers, locations] = await Promise.all([getPhotographerList(), getLocationList()]);

  if (photographers.length === 0) {
    return (
      <p className="mt-6 rounded-2xl border border-line bg-white p-6 text-center text-[15px] text-muted">
        Belum ada fotografer.
      </p>
    );
  }

  return <PhotographerDirectory photographers={photographers} locations={locations} />;
}

export default function PhotographersPage() {
  return (
    <main className="min-h-screen w-full bg-paper pb-28 text-ink md:pb-12">
      <SiteHeader active="photographers" />
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-[5%] md:py-10">
        <h1 className="text-[2.2rem] font-extrabold leading-tight tracking-[-0.035em] sm:text-[2.8rem]">
          Fotografer
        </h1>
        <p className="mt-1 text-base text-muted sm:text-lg">
          Temukan fotografer dan lihat hasil hunting mereka.
        </p>
        <div className="mt-6">
          <Suspense
            fallback={
              <p role="status" className="rounded-2xl border border-line bg-white p-6 text-center text-[15px] text-muted">
                Memuat daftar fotografer…
              </p>
            }
          >
            <PhotographerList />
          </Suspense>
        </div>
        <PhotographerAppCta className="mt-10" />
      </div>
      <BottomNav active="home" />
    </main>
  );
}
