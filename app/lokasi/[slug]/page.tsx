import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import HomeClient from "@/components/HomeClient";
import { getLocation, getLocationSessions } from "@/lib/location-data";
import type { Session } from "@/lib/types";
import { locationSlug, MIN_SESSIONS_FOR_INDEX, type LocationDetail } from "@/lib/locations";
import { SITE_URL } from "@/lib/site";

type Params = Promise<{ slug: string }>;

function decodeSlug(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** "Ciwidey" -> "Sunmori & Satmori Ciwidey"; names that already say the event are kept. */
function eventName(name: string): string {
  return /sunmori|satmori|ride|touring|jjb|jb\b/i.test(name) ? name : `Sunmori & Satmori ${name}`;
}

function formatShortDate(day: string | null): string {
  if (!day) return "";
  const parsed = new Date(`${day}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return day;
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(parsed);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const slug = locationSlug(decodeSlug((await params).slug));
  const location = slug ? await getLocation(slug) : null;
  if (!location) {
    return { title: "Lokasi tidak ditemukan", robots: { index: false } };
  }

  const title = `Foto ${eventName(location.name)} Terbaru`;
  const latest = formatShortDate(location.latestDate);
  const description = `${location.sessionCount} sesi foto motoran di ${location.name} dari ${location.photographerCount} fotografer${
    latest ? `, terbaru ${latest}` : ""
  }. Cari foto kamu lewat plat nomor, model motor, atau warna jaket, lalu unduh foto HD di CariFotoku.`;
  const path = `/lokasi/${location.slug}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, type: "website", images: ["/opengraph-image.jpg"] },
    // A single session is a thin page; its session page is already in search.
    ...(location.sessionCount < MIN_SESSIONS_FOR_INDEX ? { robots: { index: false, follow: true } } : {}),
  };
}

function LocationLoadingFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#100E17] px-4 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-[#302A3A] bg-[#181520] p-6 text-center text-xs text-[#AAA1B8] sm:text-sm">
        Memuat sesi lokasi...
      </div>
    </main>
  );
}

function LocationContent({
  location,
  sessions,
}: {
  location: LocationDetail;
  sessions: Session[];
}) {
  const latest = formatShortDate(location.latestDate);
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "CariFotoku", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Lokasi", item: `${SITE_URL}/lokasi` },
      { "@type": "ListItem", position: 3, name: location.name, item: `${SITE_URL}/lokasi/${location.slug}` },
    ],
  };

  return (
    <main className="min-h-screen w-full bg-[#100E17] px-4 py-5 pb-28 text-white sm:px-8 lg:px-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb).replace(/</g, "\\u003c") }}
      />
      <div className="mx-auto w-full max-w-5xl">
        <nav className="flex items-center gap-1.5 text-xs font-bold text-[#AAA1B8]">
          <Link href="/" className="transition hover:text-white">
            Cari foto
          </Link>
          <span>›</span>
          <Link href="/lokasi" className="transition hover:text-white">
            Lokasi
          </Link>
        </nav>

        <h1 className="mt-3 text-2xl font-black sm:text-3xl">Foto {eventName(location.name)}</h1>
        <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#AAA1B8] sm:text-sm">
          {location.sessionCount} sesi foto motoran di {location.name} dari {location.photographerCount} fotografer
          {latest ? `, terbaru ${latest}` : ""}. Pilih tanggal kamu riding, atau langsung Scan Motor AI untuk
          mencari fotomu di semua sesi {location.name}, lalu unduh versi HD-nya.
        </p>

        <div className="mt-6">
          <HomeClient initialSessions={sessions} lockedLocation={location.name} />
        </div>
      </div>
      <BottomNav active="home" />
    </main>
  );
}

async function LocationLoader({ params }: { params: Params }) {
  const raw = decodeSlug((await params).slug);
  const slug = locationSlug(raw);
  if (!slug) notFound();
  // "/lokasi/Ciwidey" -> "/lokasi/ciwidey", one address per location.
  if (raw !== slug) permanentRedirect(`/lokasi/${slug}`);

  const location = await getLocation(slug);
  if (!location) notFound();
  const sessions = await getLocationSessions(slug, location.name);

  return <LocationContent location={location} sessions={sessions} />;
}

export default function LocationPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LocationLoadingFallback />}>
      <LocationLoader params={params} />
    </Suspense>
  );
}
