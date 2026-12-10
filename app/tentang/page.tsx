import Link from "next/link";
import type { Metadata } from "next";
import InfoPage from "@/components/InfoPage";
import { CONTACT_EMAIL, INSTAGRAM_URL, PLAY_STORE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Tentang CariFotoku",
  description:
    "CariFotoku adalah tempat rider mencari foto motoran dari sesi sunmori dan satmori yang diunggah fotografer jalanan di Bandung dan Jawa Barat.",
  alternates: { canonical: "/tentang" },
};

export default function AboutPage() {
  return (
    <InfoPage
      title="Tentang CariFotoku"
      intro="Tempat rider menemukan foto motorannya, tanpa harus scroll ribuan foto."
    >
      <p>
        Setiap akhir pekan, fotografer jalanan memotret ribuan rider yang lewat
        di jalur sunmori dan satmori seperti Ciwidey, Lembang, Cijapati,
        Soroja, Ciater Subang, dan Kuningan. Masalahnya, rider sering tidak tahu
        siapa yang memotretnya, dan mencari satu foto di antara ribuan foto
        makan waktu lama.
      </p>
      <p>
        CariFotoku (carifotoku.com) mengumpulkan sesi foto dari para fotografer
        di satu tempat. Rider cukup membuka sesi sesuai lokasi dan tanggal, lalu
        mencari fotonya lewat plat nomor, model motor, warna motor, atau warna
        jaket. Dengan <strong>Scan Motor AI</strong>, rider cukup mengunggah satu
        foto motornya dan foto yang paling cocok langsung muncul paling atas.
      </p>

      <h2>Untuk rider</h2>
      <ul>
        <li>Cari foto per lokasi di halaman <Link href="/lokasi">Lokasi</Link>.</li>
        <li>Lihat sesi tiap fotografer di halaman <Link href="/fotografer">Fotografer</Link>.</li>
        <li>Unduh foto atau hubungi fotografernya langsung dari halaman sesi.</li>
      </ul>

      <h2>Untuk fotografer</h2>
      <p>
        Fotografer mengunggah foto per sesi lewat aplikasi CariFoto, dan setiap
        fotografer punya halaman studio sendiri. Foto tetap milik fotografernya.
        Ingin bergabung?{" "}
        <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
          Download aplikasinya di Play Store
        </a>
        , atau hubungi kami lewat halaman <Link href="/kontak">Kontak</Link>.
      </p>

      <h2>Siapa kami</h2>
      <p>
        CariFotoku dikelola dari Bandung, Jawa Barat. Kabar sesi terbaru ada di
        Instagram{" "}
        <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer me">
          @carifoto.official
        </a>{" "}
        dan pertanyaan bisa dikirim ke{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </InfoPage>
  );
}
