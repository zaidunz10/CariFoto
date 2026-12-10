import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import BottomNav from "@/components/BottomNav";
import { getLocation } from "@/lib/location-data";
import { locationSlug, MIN_SESSIONS_FOR_INDEX, type LocationDetail } from "@/lib/locations";
import { photographerPath } from "@/lib/photographers";
import { SITE_URL } from "@/lib/site";
import { formatSessionDayDate } from "@/lib/whatsapp";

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

function LocationContent({ location }: { location: LocationDetail }) {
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
          {latest ? `, terbaru ${latest}` : ""}. Buka sesi sesuai tanggal kamu riding, lalu cari fotomu lewat plat
          nomor, model motor, atau warna jaket dan unduh versi HD-nya.
        </p>

        <Link
          href="/"
          className="mt-4 inline-block rounded-xl bg-[#7B4FE0] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#683ec9] sm:text-sm"
        >
          Cari pakai plat nomor
        </Link>

        <h2 className="mt-8 text-base font-black sm:text-lg">Semua sesi di {location.name}</h2>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {location.sessions.map((s) => {
            const handle = (s.instagram_link ?? "").trim().replace(/^@+/, "");
            const studio = photographerPath(s.instagram_link);
            const date = formatSessionDayDate(s.session_date);
            return (
              <li
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#302A3A] bg-[#181520] p-4 transition hover:border-[#7B4FE0]"
              >
                <div className="min-w-0">
                  <Link
                    href={`/session/${s.id}`}
                    prefetch={false}
                    className="block truncate text-sm font-bold text-white hover:underline"
                  >
                    {date || `Sesi ${location.name}`}
                  </Link>
                  {handle &&
                    (studio ? (
                      <Link
                        href={studio}
                        prefetch={false}
                        className="mt-0.5 block truncate text-xs font-bold text-[#B79CFF] hover:underline"
                      >
                        @{handle}
                      </Link>
                    ) : (
                      <span className="mt-0.5 block truncate text-xs text-[#AAA1B8]">@{handle}</span>
                    ))}
                </div>
                <Link
                  href={`/session/${s.id}`}
                  prefetch={false}
                  aria-label={`Buka sesi ${location.name} ${date}`}
                  className="shrink-0 rounded-xl bg-[#7B4FE0]/25 px-4 py-2 text-xs font-bold text-white transition hover:bg-[#7B4FE0]"
                >
                  BUKA ›
                </Link>
              </li>
            );
          })}
        </ul>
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

  return <LocationContent location={location} />;
}

export default function LocationPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LocationLoadingFallback />}>
      <LocationLoader params={params} />
    </Suspense>
  );
}
