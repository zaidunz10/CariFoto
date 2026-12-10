import Link from "next/link";
import type { LocationSummary } from "@/lib/locations";
import {
  CONTACT_EMAIL,
  CONTACT_PHONE,
  CONTACT_PHONE_DISPLAY,
  INSTAGRAM_URL,
} from "@/lib/site";
import { InfoLinks } from "@/components/InfoPage";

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

// Shown on the page and repeated as FAQPage structured data, so search engines and
// AI assistants can quote the answers. Keep both in step by editing only this list.
const FAQ = [
  {
    q: "Bagaimana cara mencari foto motor saya?",
    a: "Pilih lokasi atau sesi hunting tempat kamu difoto, lalu cari lewat plat nomor, model motor, warna motor, atau warna jaket. Foto yang cocok langsung ditampilkan.",
  },
  {
    q: "Apa itu Scan Motor AI?",
    a: "Unggah satu foto motor kamu, lalu AI membaca plat nomor, model motor, warna motor, dan warna jaket. Foto yang paling cocok diurutkan paling atas. Kalau hasil AI kurang tepat, kolomnya bisa kamu ubah sendiri.",
  },
  {
    q: "Foto dari lokasi mana saja yang ada di CariFotoku?",
    a: `Foto sunmori dan satmori dari ${FALLBACK_LOCATIONS.join(", ")}, dan lokasi lain yang diunggah fotografer. Daftar lengkapnya ada di halaman Lokasi.`,
  },
  {
    q: "Saya fotografer, bagaimana cara upload foto ke CariFotoku?",
    a: "Download aplikasi CariFoto di Google Play Store, buat sesi sesuai lokasi dan tanggal hunting, lalu upload fotonya. Rider bisa langsung mencari dan menghubungi kamu dari halaman sesi.",
  },
  {
    q: "Bagaimana cara mendapatkan foto HD?",
    a: "Buka sesi tempat kamu difoto, pilih fotonya, lalu unduh versi HD atau chat langsung fotografernya dari halaman sesi.",
  },
];

const FAQ_STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: { "@type": "Answer", text: a },
  })),
};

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

      <h2
        id="pertanyaan-umum"
        className="mt-6 text-sm font-bold text-[#D9CBFF] sm:text-base"
      >
        Pertanyaan umum
      </h2>
      <div className="mt-2 space-y-2">
        {FAQ.map(({ q, a }) => (
          <details
            key={q}
            className="rounded-xl border border-[#302A3A] bg-[#181520] px-4 py-3"
          >
            <summary className="cursor-pointer font-bold text-[#D9CBFF]">
              {q}
            </summary>
            <p className="mt-2">{a}</p>
          </details>
        ))}
      </div>

      <p className="mt-6">
        Info sesi terbaru dan foto pilihan ada di Instagram{" "}
        <a
          href={INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer me"
          className="font-bold text-[#B79CFF] hover:text-white"
        >
          @carifoto.official
        </a>
        . Ada pertanyaan atau kendala? Email kami di{" "}
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="font-bold text-[#B79CFF] hover:text-white"
        >
          {CONTACT_EMAIL}
        </a>{" "}
        atau telepon{" "}
        <a
          href={`tel:${CONTACT_PHONE}`}
          className="font-bold text-[#B79CFF] hover:text-white"
        >
          {CONTACT_PHONE_DISPLAY}
        </a>
        .
      </p>

      <InfoLinks className="mt-4 text-xs" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(FAQ_STRUCTURED_DATA).replace(/</g, "\\u003c"),
        }}
      />
    </section>
  );
}
