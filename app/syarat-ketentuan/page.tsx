import Link from "next/link";
import type { Metadata } from "next";
import InfoPage from "@/components/InfoPage";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Syarat & Ketentuan",
  description:
    "Syarat dan ketentuan penggunaan CariFotoku: hak cipta foto, transaksi dengan fotografer, Scan Motor AI, dan permintaan hapus foto.",
  alternates: { canonical: "/syarat-ketentuan" },
};

export default function TermsPage() {
  return (
    <InfoPage
      title="Syarat & Ketentuan"
      intro="Terakhir diperbarui 10 Desember 2026."
    >
      <p>
        Dengan memakai carifotoku.com (&ldquo;CariFotoku&rdquo;), kamu setuju
        dengan ketentuan di bawah ini. Kalau tidak setuju, mohon tidak memakai
        situs ini.
      </p>

      <h2>1. Layanan CariFotoku</h2>
      <p>
        CariFotoku adalah tempat fotografer menampilkan sesi foto dan tempat
        rider mencari fotonya. CariFotoku bukan pihak yang memotret dan bukan
        penjual foto.
      </p>

      <h2>2. Hak cipta foto</h2>
      <ul>
        <li>Hak cipta setiap foto tetap milik fotografer yang memotretnya.</li>
        <li>
          Foto boleh disimpan dan dibagikan untuk keperluan pribadi, misalnya
          diunggah ke media sosial kamu, sebaiknya dengan menandai fotografernya.
        </li>
        <li>
          Foto tidak boleh dijual ulang, dipakai untuk iklan atau kepentingan
          komersial, atau dipakai untuk melatih model AI tanpa izin
          fotografernya.
        </li>
      </ul>

      <h2>3. Harga dan transaksi</h2>
      <p>
        Harga, cara pembayaran, dan pengiriman foto HD ditentukan oleh
        masing-masing fotografer. Transaksi terjadi langsung antara rider dan
        fotografer, sehingga pertanyaan atau kendala soal pembayaran diselesaikan
        dengan fotografer yang bersangkutan.
      </p>

      <h2>4. Scan Motor AI</h2>
      <ul>
        <li>
          Foto yang kamu unggah untuk Scan Motor AI dikirim ke layanan AI Google
          untuk dibaca plat nomor, model, dan warnanya, lalu dipakai untuk
          mencocokkan foto di sesi.
        </li>
        <li>
          Hasil AI bisa keliru. Kamu bisa mengubah hasilnya sendiri sebelum
          mencari.
        </li>
        <li>Unggah hanya foto motor kamu sendiri.</li>
      </ul>

      <h2>5. Foto dan privasi</h2>
      <p>
        Foto di CariFotoku diambil di jalan umum. Kalau ada foto kamu atau plat
        nomor kamu yang tidak ingin ditampilkan, kirim email ke{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> dengan link sesi
        dan nama file fotonya. Kami akan meneruskannya ke fotografer atau
        menyembunyikan foto tersebut.
      </p>
      <p>
        Untuk mengetahui berapa banyak pengunjung dan fitur apa yang paling
        sering dipakai, CariFotoku memakai Google Analytics. Yang dicatat hanya
        statistik umum seperti halaman yang dibuka, asal kunjungan, dan
        pemakaian fitur (misalnya scan atau unduh foto), tanpa nama, nomor
        telepon, atau plat nomor kamu.
      </p>
      <p>
        Untuk membiayai server, CariFotoku dapat menampilkan iklan dari Google
        AdSense. Google dan mitranya memakai cookie untuk menampilkan iklan
        berdasarkan kunjungan kamu ke situs ini dan situs lain. Kamu bisa
        mematikan iklan yang dipersonalisasi di{" "}
        <a
          href="https://adssettings.google.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          Setelan Iklan Google
        </a>
        . Cara Google memakai data ini dijelaskan di{" "}
        <a
          href="https://policies.google.com/technologies/partner-sites"
          target="_blank"
          rel="noopener noreferrer"
        >
          halaman kebijakan Google
        </a>
        .
      </p>
      <p>
        Penjelasan lengkap tentang data yang kami pakai ada di{" "}
        <Link href="/privasi">Kebijakan Privasi</Link>.
      </p>

      <h2>6. Untuk fotografer</h2>
      <p>
        Fotografer hanya boleh mengunggah foto hasil jepretannya sendiri dan
        bertanggung jawab atas isi, harga, dan layanan yang ditawarkannya.
        CariFotoku dapat menyembunyikan sesi atau foto yang melanggar ketentuan
        ini atau dilaporkan bermasalah.
      </p>

      <h2>7. Batas tanggung jawab</h2>
      <p>
        CariFotoku disediakan apa adanya. Kami berusaha menjaga situs tetap
        berjalan dan hasil pencarian tetap akurat, tetapi tidak menjamin setiap
        foto rider pasti ditemukan.
      </p>

      <h2>8. Perubahan</h2>
      <p>
        Ketentuan ini bisa diperbarui sewaktu-waktu. Tanggal pembaruan terakhir
        ada di bagian atas halaman ini. Pertanyaan? Lihat halaman{" "}
        <Link href="/kontak">Kontak</Link>.
      </p>
    </InfoPage>
  );
}
