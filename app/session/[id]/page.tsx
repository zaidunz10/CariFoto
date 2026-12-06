import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import SessionDetailClient from "@/components/SessionDetailClient";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { fetchSessionByIdServer } from "@/lib/supabase-server";
import { formatSessionDayDate } from "@/lib/whatsapp";

async function getSessionForMetadata(id: number) {
  "use cache";
  cacheLife("hours");
  const { session } = await fetchSessionByIdServer(id);
  if (!session) return null;
  return {
    location: session.location,
    sessionDate: session.session_date ?? null,
    instagram: session.instagram_link?.replace(/^@/, "").trim() || null,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const session = await getSessionForMetadata(Number(id));
  if (!session) {
    return { title: "Sesi tidak ditemukan", robots: { index: false } };
  }

  const date = formatSessionDayDate(session.sessionDate);
  const by = session.instagram ? ` oleh @${session.instagram}` : "";
  const title = `Foto ${session.location}${date ? `, ${date}` : ""}${by}`;
  const description = `Cari dan unduh foto motor kamu dari sesi ${session.location}${date ? ` (${date})` : ""}${by} di CariFotoku. Cari lewat plat nomor, model motor, atau warna jaket.`;
  const path = `/session/${id}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    // Setting openGraph here replaces the parent's, so repeat the share image.
    openGraph: {
      title,
      description,
      url: path,
      type: "website",
      images: ["/opengraph-image.jpg"],
    },
  };
}

function SessionLoadingFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8] shadow-2xl sm:text-sm">
        Memuat detail sesi...
      </div>
    </main>
  );
}

async function SessionDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const numericId = Number(id);
  const { session, notFound: isMissing, error } =
    await fetchSessionByIdServer(numericId);

  if (isMissing) {
    notFound();
  }

  if (error || !session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
        <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#181520] p-6 text-center shadow-2xl">
          <span className="mb-3 block text-4xl">⚠️</span>
          <h1 className="text-base font-bold text-rose-200 sm:text-lg">
            Gagal Memuat Detail Sesi
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#AAA1B8] sm:text-sm">
            {error || "Terjadi kendala saat mengambil data sesi dari server."}
          </p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-xl bg-[#7B4FE0] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#683ec9]"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
    );
  }

  return <SessionDetailClient initialSession={session} />;
}

export default function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<SessionLoadingFallback />}>
      <SessionDetailLoader params={params} />
    </Suspense>
  );
}
