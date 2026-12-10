import { Suspense } from "react";
import BottomNav from "@/components/BottomNav";
import HomeClient from "@/components/HomeClient";
import { fetchSessionsServer } from "@/lib/supabase-server";
import type { Metadata } from "next";

// Canonical only for the home page; set in the root layout it made every
// session page claim to be a copy of the home page.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

async function HomeSessionsLoader() {
  const { sessions, error } = await fetchSessionsServer();
  return <HomeClient initialSessions={sessions} initialError={error} />;
}

function HomeLoadingFallback() {
  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-6 pb-28 text-white sm:px-8 lg:px-12">
      <div className="flex min-h-screen w-full flex-col">
        <header className="flex items-center justify-between border-b border-[#302A3A] pb-4">
          <div>
            <p className="text-2xl font-bold text-[#7B4FE0] sm:text-3xl">
              CariFoto
            </p>
            <h1 className="text-xs font-normal text-[#AAA1B8] sm:text-sm">
              Cari foto motoran sunmori &amp; satmori kamu
            </h1>
          </div>
        </header>

        <div className="my-6 rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8]">
          Memuat daftar sesi hunting...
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
