import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import SessionDetailClient from "@/components/SessionDetailClient";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import {
  fetchSessionByIdServer,
  fetchSessionPhotoStats,
} from "@/lib/supabase-server";
import { photographerPath } from "@/lib/photographers";
import { locationPath } from "@/lib/locations";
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
    <div className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8] shadow-2xl sm:text-sm">
        Memuat detail sesi...
      </div>
    </div>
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

  // Server-rendered SEO content: a real heading, a unique paragraph, a cover image and
  // internal links, so each session page has substantial crawlable text instead of only
  // the client gallery's "Memuat..." placeholder. This is what makes Google treat the
  // pages as distinct and worth indexing (the duplicate / not-indexed report).
  // Cover + count come from the photos table only (one cheap query). Sessions whose photos
  // live only in Drive are left without a cover here on purpose: counting them would fire up
  // to dozens of Drive API calls per page across hundreds of crawled sessions. The unique
  // heading, description and internal links below are what fix the thin/duplicate pages.
  let coverFileId: string | null = null;
  let photoCount = 0;
  const stats = await fetchSessionPhotoStats([numericId]);
  if (stats[numericId]) {
    coverFileId = stats[numericId].coverFileId;
    photoCount = stats[numericId].photoCount;
  }

  const dateLabel = formatSessionDayDate(session.session_date);
  const handle = session.instagram_link?.replace(/^@/, "").trim() || "";
  const locationHref = locationPath(session.location);
  const photographerHref = photographerPath(session.instagram_link);
  const heading = `Foto ${session.location}${dateLabel ? `, ${dateLabel}` : ""}${handle ? ` oleh @${handle}` : ""}`;
  const description = `Lihat ${photoCount > 0 ? `${photoCount} ` : ""}foto hasil sesi motoran ${session.location}${dateLabel ? `, ${dateLabel}` : ""}${handle ? ` oleh @${handle}` : ""}. Cari fotomu lewat plat nomor, model motor, atau warna jaket, lalu tebus versi Full HD tanpa watermark langsung ke fotografernya.`;

  return (
    <main className="w-full bg-[#100E17] text-white">
      <section className="mx-auto max-w-[1800px] px-3 pt-5 sm:px-6 lg:px-8">
        <nav
          aria-label="Breadcrumb"
          className="mb-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-[#AAA1B8] sm:text-xs"
        >
          <Link href="/" className="hover:text-white">
            Beranda
          </Link>
          <span aria-hidden="true">/</span>
          {locationHref ? (
            <Link href={locationHref} className="hover:text-white">
              {session.location}
            </Link>
          ) : (
            <span>{session.location}</span>
          )}
        </nav>

        <h1 className="text-lg font-extrabold leading-tight sm:text-2xl">
          {heading}
        </h1>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[#AAA1B8] sm:text-sm">
          {description}
        </p>

        <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold sm:text-xs">
          {photoCount > 0 && (
            <span className="rounded-full border border-[#302A3A] bg-[#181520] px-3 py-1 text-[#D9CBFF]">
              📸 {photoCount} foto
            </span>
          )}
          {locationHref && (
            <Link
              href={locationHref}
              className="rounded-full border border-[#7B4FE0]/40 bg-[#181520] px-3 py-1 text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white"
            >
              Semua sesi di {session.location}
            </Link>
          )}
          {photographerHref && handle && (
            <Link
              href={photographerHref}
              className="rounded-full border border-[#7B4FE0]/40 bg-[#181520] px-3 py-1 text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white"
            >
              Profil @{handle}
            </Link>
          )}
        </div>

        {coverFileId && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`https://drive.google.com/thumbnail?id=${coverFileId}&sz=w1200`}
              alt={`Foto motoran ${session.location}${dateLabel ? ` ${dateLabel}` : ""}${handle ? ` oleh @${handle}` : ""}`}
              width={1200}
              height={675}
              loading="eager"
              className="mt-4 max-h-72 w-full rounded-2xl border border-[#302A3A] object-cover"
            />
          </>
        )}
      </section>

      <SessionDetailClient initialSession={session} />
    </main>
  );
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
