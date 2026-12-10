import Link from "next/link";
import type { LocationSummary } from "@/lib/locations";

// Short visible text for search engines and new visitors. Google ranks on what is
// on the page, not on the meta keywords tag, so the main search terms live here.
// Location links lead to /lokasi/... pages, which list every session of that place.
const FALLBACK_LOCATIONS = [
  "Ciwidey",
  "Lembang",
  "Cijapati",
  "Soroja",
  "Ciater Subang",
  "Kuningan",
];

export default function HomeSeoText({
  locations = [],
}: {
  locations?: LocationSummary[];
}) {
  return (
    <section
      aria-labelledby="tentang-carifotoku"
      className="mt-10 border-t border-[#302A3A] pt-6 text-xs leading-relaxed text-[#8E85A0] sm:text-sm"
    >
      {locations.length > 0 && (
        <nav aria-labelledby="cari-per-lokasi" className="mb-6">
          <div className="flex items-baseline justify-between gap-2">
            <h2
              id="cari-per-lokasi"
              className="text-sm font-bold text-[#D9CBFF] sm:text-base"
            >
              Cari foto per lokasi
            </h2>
            <Link
              href="/lokasi"
              prefetch={false}
              className="shrink-0 text-xs font-bold text-[#B79CFF] hover:text-white"
            >
              Semua lokasi ›
            </Link>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {locations.map((l) => (
              <li key={l.slug}>
                <Link
                  href={`/lokasi/${l.slug}`}
                  prefetch={false}
                  className="inline-block rounded-full border border-[#302A3A] bg-[#181520] px-3 py-1.5 text-xs font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white"
                >
                  Foto {l.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <h2
        id="tentang-carifotoku"
        className="text-sm font-bold text-[#D9CBFF] sm:text-base"
      >
        CariFotoku: cari foto motoran, sunmori &amp; satmori
      </h2>
      <p className="mt-2">
        Habis sunmori atau satmori dan kepotret fotografer di jalan? Di
        CariFotoku kamu bisa cari foto motoran kamu dari sesi hunting foto di{" "}
        {FALLBACK_LOCATIONS.join(", ")}, dan lokasi lainnya. Cari lewat plat
        nomor, model motor, atau warna jaket, lalu unduh foto HD atau chat
        langsung fotografernya.
      </p>
      <p className="mt-2">
        Cari foto Ciwidey, foto sunmori Lembang, foto satmori Cijapati, dan foto
        hunting motor lainnya, semuanya di satu tempat: carifotoku.com.
      </p>
    </section>
  );
}
