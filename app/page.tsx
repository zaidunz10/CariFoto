import { Suspense } from "react";
import BottomNav from "@/components/BottomNav";
import SiteHeader from "@/components/SiteHeader";
import HomeClientPacked from "@/components/HomeClientPacked";
import { packSessions } from "@/lib/session-pack";
import { fetchSessionsServer } from "@/lib/supabase-server";
import { getAvatarsByHandle } from "@/lib/photographer-data";
import type { Metadata } from "next";

// Canonical only for the home page; set in the root layout it made every
// session page claim to be a copy of the home page.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

async function HomeSessionsLoader() {
  const [{ sessions, error }, avatarsByHandle] = await Promise.all([
    fetchSessionsServer(),
    getAvatarsByHandle(),
  ]);
  return (
    <HomeClientPacked
      packedSessions={packSessions(sessions)}
      initialError={error}
      avatarsByHandle={avatarsByHandle}
    />
  );
}

function HomeLoadingFallback() {
  return (
    <main className="min-h-screen w-full bg-paper pb-28 text-ink">
      <section className="bg-ink text-white">
        <SiteHeader variant="overlay" active="home" />
        <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-8 sm:px-[5%] sm:pt-12 md:pb-32 md:pt-16">
          {/* Bukan h1: tampilan sementara ini ikut terkirim di HTML bersama judul asli (h1 di HomeClient). */}
          <p className="max-w-[12ch] text-[3.1rem] font-extrabold leading-[0.95] tracking-[-0.045em] sm:text-[4.5rem] lg:text-[5.75rem]">
            Tadi <em className="font-serif font-semibold tracking-[-0.02em]">riding</em>
            <br />
            di mana?
          </p>
          <p className="mt-4 max-w-md text-base font-medium text-white/90 sm:text-lg">
            Pilih lokasi dan tanggal untuk menemukan fotomu.
          </p>
        </div>
      </section>
      <div
        role="status"
        className="mx-auto -mt-14 max-w-[1400px] px-4 sm:px-[5%] md:-mt-16"
      >
        <div className="rounded-2xl border border-line bg-white px-6 py-7 text-center text-base font-semibold text-muted shadow-[0_18px_44px_rgba(8,30,54,0.16)]">
          Memuat daftar sesi…
        </div>
      </div>
      <BottomNav active="home" />
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<HomeLoadingFallback />}>
      <HomeSessionsLoader />
    </Suspense>
  );
}
