import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import StudioClient from "@/components/StudioClient";
import { getPhotographerStudio } from "@/lib/photographer-data";
import { photographerSlug } from "@/lib/photographers";
import { SITE_URL } from "@/lib/site";

type Params = Promise<{ slug: string }>;

function decodeSlug(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const slug = photographerSlug(decodeSlug((await params).slug));
  const studio = slug ? await getPhotographerStudio(slug) : null;
  if (!studio) {
    return { title: "Fotografer tidak ditemukan", robots: { index: false } };
  }

  const title = `Foto @${studio.handle}: ${studio.sessionCount} sesi hunting motor`;
  const description = `Semua sesi foto dari fotografer @${studio.handle}${
    studio.topLocation ? `, sering di ${studio.topLocation}` : ""
  }. Cari foto motoran, sunmori & satmori kamu lewat plat nomor, lalu unduh foto HD di CariFotoku.`;
  const path = `/fotografer/${studio.slug}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, type: "profile", images: ["/opengraph-image.jpg"] },
  };
}

function StudioLoadingFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8] sm:text-sm">
        Memuat studio fotografer...
      </div>
    </main>
  );
}

async function StudioLoader({ params }: { params: Params }) {
  const raw = decodeSlug((await params).slug);
  const slug = photographerSlug(raw);
  if (!slug) notFound();
  // "/fotografer/@JaguarShoot" -> "/fotografer/jaguarshoot", one address per photographer.
  if (raw !== slug) permanentRedirect(`/fotografer/${slug}`);

  const studio = await getPhotographerStudio(slug);
  if (!studio) notFound();

  return <StudioClient studio={studio} studioUrl={`${SITE_URL}/fotografer/${studio.slug}`} />;
}

export default function StudioPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<StudioLoadingFallback />}>
      <StudioLoader params={params} />
    </Suspense>
  );
}
