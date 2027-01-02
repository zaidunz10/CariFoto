import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import SessionDetailClient from "@/components/SessionDetailClient";
import SiteHeader from "@/components/SiteHeader";
import { ChevronLeftIcon } from "@/components/ui/Icons";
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
    <div className="min-h-screen bg-paper text-ink">
      <SiteHeader active="home" className="hidden md:block" />
      <div
        role="status"
        className="flex flex-col items-center gap-4 px-4 py-24 text-center"
      >
        <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
        <p className="text-base font-semibold text-muted">Memuat sesi…</p>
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
  const {
    session,
    notFound: isMissing,
    error,
  } = await fetchSessionByIdServer(numericId);

  if (isMissing) {
    notFound();
  }

  if (error || !session) {
    return (
      <main className="min-h-screen bg-paper text-ink">
        <SiteHeader active="home" />
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <h1 className="text-2xl font-extrabold tracking-tight">Sesi belum bisa dimuat.</h1>
          <p className="mt-2 text-[15px] text-muted">
            {error || "Terjadi kendala saat mengambil data sesi dari server."}
          </p>
          <Link
            href="/"
            prefetch={false}
            className="mt-6 inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-6 text-base font-bold text-ink hover:bg-accent-strong"
          >
            Kembali ke Cari foto
          </Link>
        </div>
      </main>
    );
  }

  // Server-rendered SEO content: a real heading, a unique paragraph, a cover image and
  // internal links, so each session page has substantial crawlable text instead of only
  // the client gallery's "Memuat..." placeholder. This is what makes Google treat the
  // pages as distinct and worth indexing (the duplicate / not-indexed report).
  // Photo count from the photos table (one cheap query), shown as a small badge. No cover
  // image here on purpose: the Drive photos are low-res watermarked previews, so one blown
  // up to a full-width cover looks bad. The heading, description and internal links are what
  // fix the thin/duplicate pages for SEO; a crisp cover would need the app to store one.
  let photoCount = 0;
  const stats = await fetchSessionPhotoStats([numericId]);
  if (stats[numericId]) {
    photoCount = stats[numericId].photoCount;
  }

  const dateLabel = formatSessionDayDate(session.session_date);
  const handle = session.instagram_link?.replace(/^@/, "").trim() || "";
  const locationHref = locationPath(session.location);
  const photographerHref = photographerPath(session.instagram_link);
  const heading = `Foto ${session.location}${dateLabel ? `, ${dateLabel}` : ""}${handle ? ` oleh @${handle}` : ""}`;
  const description = `Lihat ${photoCount > 0 ? `${photoCount} ` : ""}foto hasil sesi motoran ${session.location}${dateLabel ? `, ${dateLabel}` : ""}${handle ? ` oleh @${handle}` : ""}. Cari fotomu lewat plat nomor, model motor, atau warna jaket, lalu tebus versi Full HD tanpa watermark langsung ke fotografernya.`;

  const header = (
    <div>
      <Link
        href={locationHref || "/"}
        prefetch={false}
        className="hidden min-h-11 items-center gap-2 rounded-md text-[17px] font-semibold text-ink hover:underline hover:decoration-2 hover:underline-offset-4 md:inline-flex"
      >
        <ChevronLeftIcon className="h-6 w-6" />
        Semua sesi di {session.location}
      </Link>
      <h1 className="flex flex-wrap items-baseline gap-x-4 gap-y-1 md:mt-1">
        <span className="sr-only">Foto </span>
        <span className="text-[2.4rem] font-extrabold leading-none tracking-[-0.045em] text-ink sm:text-[3.4rem]">
          {session.location}
        </span>
        {dateLabel && (
          <span className="text-lg font-medium text-muted sm:text-2xl">
            <span className="sr-only">, </span>
            {dateLabel}
          </span>
        )}
        {handle && <span className="sr-only"> oleh @{handle}</span>}
      </h1>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted">
        {handle &&
          (photographerHref ? (
            <Link
              href={photographerHref}
              prefetch={false}
              className="text-lg font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
            >
              @{handle}
            </Link>
          ) : (
            <span className="text-lg font-bold text-ink">@{handle}</span>
          ))}
        {photoCount > 0 && <span>{photoCount} foto</span>}
      </p>
    </div>
  );

  return (
    <main className="w-full bg-paper text-ink">
      <SiteHeader active="home" className="hidden md:block" />
      <SessionDetailClient initialSession={session} header={header} />

      {/* Teks sesi yang bisa dirayapi mesin pencari: unik per sesi, dengan tautan internal. */}
      <section
        aria-labelledby="tentang-sesi"
        className="mx-auto w-full max-w-[1400px] border-t border-line px-4 pb-32 pt-8 sm:px-[5%] md:pb-16"
      >
        <h2 id="tentang-sesi" className="text-lg font-extrabold text-ink">
          {heading}
        </h2>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-muted">{description}</p>
        <nav aria-label="Tautan sesi" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[15px] font-bold">
          <Link href="/" prefetch={false} className="text-ink underline decoration-2 underline-offset-4">
            Cari foto lain
          </Link>
          {locationHref && (
            <Link href={locationHref} prefetch={false} className="text-ink underline decoration-2 underline-offset-4">
              Semua sesi di {session.location}
            </Link>
          )}
          {photographerHref && handle && (
            <Link href={photographerHref} prefetch={false} className="text-ink underline decoration-2 underline-offset-4">
              Profil @{handle}
            </Link>
          )}
        </nav>
      </section>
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
