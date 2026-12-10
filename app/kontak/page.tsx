import Link from "next/link";
import type { Metadata } from "next";
import InfoPage from "@/components/InfoPage";
import {
  CONTACT_EMAIL,
  CONTACT_PHONE,
  CONTACT_PHONE_DISPLAY,
  INSTAGRAM_URL,
  SITE_URL,
} from "@/lib/site";

export const metadata: Metadata = {
  title: "Kontak",
  description:
    "Hubungi CariFotoku lewat email atau Instagram @carifoto.official untuk pertanyaan, kendala, kerja sama fotografer, atau permintaan hapus foto.",
  alternates: { canonical: "/kontak" },
};

const CONTACT_STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "ContactPage",
  name: "Kontak CariFotoku",
  about: { "@id": `${SITE_URL}/#organization` },
};

export default function ContactPage() {
  return (
    <InfoPage
      title="Kontak"
      intro="Ada pertanyaan, kendala, atau ingin bergabung sebagai fotografer? Hubungi kami."
    >
      <ul>
        <li>
          Email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </li>
        <li>
          Telepon: <a href={`tel:${CONTACT_PHONE}`}>{CONTACT_PHONE_DISPLAY}</a>
        </li>
        <li>
          Instagram:{" "}
          <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer me">
            @carifoto.official
          </a>
        </li>
        <li>Lokasi: Bandung, Jawa Barat, Indonesia</li>
      </ul>

      <h2>Pertanyaan soal foto dan harga</h2>
      <p>
        Harga dan pengiriman foto HD diatur oleh masing-masing fotografer. Cara
        tercepat: buka halaman sesi tempat kamu difoto, lalu chat fotografernya
        langsung dari sana.
      </p>

      <h2>Minta foto dihapus</h2>
      <p>
        Kalau ada foto kamu yang tidak ingin ditampilkan, kirim email ke{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> dengan link sesi
        dan nama file fotonya. Lihat juga{" "}
        <Link href="/syarat-ketentuan">Syarat &amp; Ketentuan</Link>.
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(CONTACT_STRUCTURED_DATA).replace(/</g, "\\u003c"),
        }}
      />
    </InfoPage>
  );
}
