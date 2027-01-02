import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cacheLife } from "next/cache";
import SharedPhotoRedirect from "@/components/SharedPhotoRedirect";
import { getHiddenPhotoIds } from "@/lib/hidden-photos";
import { isDriveFileId } from "@/lib/photo-reports";
import { sessionPhotoPath } from "@/lib/photo-share";
import { fetchSessionByIdServer } from "@/lib/supabase-server";
import { formatSessionDayDate } from "@/lib/whatsapp";

// Tautan "Tandai teman". WhatsApp membaca pratinjau foto dari halaman ini, lalu pengunjung
// diteruskan ke halaman sesi dengan foto itu langsung terbuka.

interface SharedPhoto {
  sessionId: number;
  fileId: string;
  location: string;
  dateLabel: string;
  hidden: boolean;
}

async function getSharedPhoto(sessionIdRaw: string, fileIdRaw: string): Promise<SharedPhoto | null> {
  "use cache";
  cacheLife("minutes");
  const sessionId = Number(sessionIdRaw);
  let fileId = "";
  try {
    fileId = decodeURIComponent(fileIdRaw);
  } catch {
    return null;
  }
  if (!Number.isInteger(sessionId) || sessionId <= 0 || !isDriveFileId(fileId)) return null;
  const { session } = await fetchSessionByIdServer(sessionId);
  if (!session || session.deleted_at) return null;
  const hidden = (await getHiddenPhotoIds()).has(fileId);
  return {
    sessionId,
    fileId,
    location: session.location || "CariFotoku",
    dateLabel: formatSessionDayDate(session.session_date ?? null),
    hidden,
  };
}

function imageUrl(fileId: string, width: number) {
  return `https://lh3.googleusercontent.com/d/${fileId}=w${width}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ sessionId: string; fileId: string }>;
}): Promise<Metadata> {
  const { sessionId, fileId } = await params;
  const photo = await getSharedPhoto(sessionId, fileId);
  if (!photo) return { title: "Foto tidak ditemukan", robots: { index: false } };
  const title = `Foto di ${photo.location}${photo.dateLabel ? `, ${photo.dateLabel}` : ""}`;
  const description = "Temanmu menandaimu di foto ini. Buka untuk melihat dan mengunduh fotonya di CariFotoku.";
  const images = photo.hidden ? ["/opengraph-image.jpg"] : [{ url: imageUrl(photo.fileId, 1200), width: 1200 }];
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical: `/session/${photo.sessionId}` },
    openGraph: { title, description, type: "website", url: `/f/${photo.sessionId}/${photo.fileId}`, images },
    twitter: { card: "summary_large_image", title, description, images: images.map((i) => (typeof i === "string" ? i : i.url)) },
  };
}

async function SharedPhotoContent({ params }: { params: Promise<{ sessionId: string; fileId: string }> }) {
  const { sessionId, fileId } = await params;
  const photo = await getSharedPhoto(sessionId, fileId);
  if (!photo) notFound();
  const target = photo.hidden ? `/session/${photo.sessionId}` : sessionPhotoPath(photo.sessionId, photo.fileId);

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col items-center px-4 py-10 text-center text-ink">
      <SharedPhotoRedirect href={target} />
      {!photo.hidden && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl(photo.fileId, 800)}
          alt={`Foto di ${photo.location}`}
          width={800}
          height={600}
          referrerPolicy="no-referrer"
          className="h-auto max-h-[50vh] w-full rounded-2xl bg-ink/10 object-contain"
        />
      )}
      <h1 className="mt-6 text-2xl font-extrabold tracking-tight">
        {photo.hidden ? "Foto ini sudah tidak ditampilkan" : `Foto di ${photo.location}`}
      </h1>
      {photo.dateLabel && <p className="mt-1 text-base text-muted">{photo.dateLabel}</p>}
      <Link
        href={target}
        className="mt-6 inline-flex min-h-14 items-center justify-center rounded-[10px] bg-accent px-6 text-lg font-bold text-ink hover:bg-accent-strong"
      >
        {photo.hidden ? "Lihat sesi ini" : "Buka foto di CariFotoku"}
      </Link>
    </main>
  );
}

export default function SharedPhotoPage({
  params,
}: {
  params: Promise<{ sessionId: string; fileId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-[70vh] items-center justify-center">
          <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
        </main>
      }
    >
      <SharedPhotoContent params={params} />
    </Suspense>
  );
}
