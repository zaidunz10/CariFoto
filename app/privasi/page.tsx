import Link from "next/link";
import type { Metadata } from "next";
import InfoPage from "@/components/InfoPage";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Data apa yang dipakai CariFotoku (akun Google, chat, Scan Motor AI, Kabari saya, laporan foto, statistik, cookie iklan), untuk apa, dan cara meminta data dihapus.",
  alternates: { canonical: "/privasi" },
};

export default function PrivacyPage() {
  return (
    <InfoPage title="Kebijakan Privasi" intro="Berlaku sejak 2 Januari 2027.">
      <p>
        Halaman ini menjelaskan data apa yang dipakai carifotoku.com
        (&ldquo;CariFotoku&rdquo;), untuk apa, siapa saja yang ikut
        memprosesnya, dan cara meminta data kamu dihapus.
      </p>

      <h2>1. Data yang kami kumpulkan</h2>
      <ul>
        <li>
          <strong>Akun Google (tidak wajib).</strong> Kalau kamu masuk dengan
          Google di halaman Profil atau Top up, kami menerima nama, alamat email,
          dan foto profil Google kamu. Mencari dan melihat foto tetap bisa tanpa
          masuk.
        </li>
        <li>
          <strong>Chat dengan fotografer.</strong> Saat memakai Live Chat,
          browser kamu menyimpan kode acak sebagai penanda (bukan nama atau nomor
          HP), ditambah nama yang kamu isi kalau ada. Isi pesan dan gambar yang
          kamu kirim disimpan di server kami supaya bisa dibaca fotografer yang
          kamu hubungi.
        </li>
        <li>
          <strong>Foto untuk Scan Motor AI.</strong> Foto motor yang kamu pilih
          dikirim ke Google Gemini untuk membaca plat nomor, model, dan warnanya.
          Kami tidak menyimpan foto itu. Hasil bacaannya hanya dipakai untuk
          mencari fotomu dan disimpan sementara di browser kamu.
        </li>
        <li>
          <strong>Plat nomor di foto fotografer.</strong> Saat fotografer
          mengunggah, AI membaca plat nomor, model, dan warna motor di fotonya.
          Server kami memakai teks plat untuk mencocokkan pencarianmu. Nomor plat
          hanya ditampilkan pada foto yang cocok dengan plat yang kamu ketik, dan
          tidak bisa dibaca langsung dari database kami.
        </li>
        <li>
          <strong>Kabari saya (tidak wajib, tanpa login).</strong> Kalau kamu
          mengaktifkannya, kami menyimpan spot, tanggal, dan ciri motor yang kamu
          isi, plat nomor kalau kamu isi dan setujui, alamat notifikasi browser
          kamu, serta persetujuan yang kamu centang beserta waktunya. Browser kamu
          menyimpan kode acak untuk melihat dan menghapus Kabari saya milikmu.
        </li>
        <li>
          <strong>Laporan foto.</strong> Saat kamu menekan &ldquo;Laporkan foto
          ini&rdquo;, kami menyimpan foto yang dilaporkan, alasan, keterangan, dan
          kontak kalau kamu isi, ditambah sidik acak dari alamat internet kamu
          (bukan alamatnya) untuk mencegah laporan iseng. Laporan hanya dilihat
          admin CariFotoku.
        </li>
        <li>
          <strong>Top up kredit (khusus fotografer).</strong> Kami mencatat email
          akun, paket, nominal, dan status pembayaran. Kami tidak menyimpan data
          kartu atau rekening bank kamu. Bukti bayar yang kamu kirim lewat
          WhatsApp hanya dipakai admin untuk mengecek pembayaran.
        </li>
        <li>
          <strong>Statistik kunjungan (Google Analytics).</strong> Halaman yang
          dibuka, asal kunjungan, jenis perangkat, dan fitur yang dipakai. Untuk
          pencarian, yang dicatat hanya jenis isian yang dipakai (misalnya
          &ldquo;pakai plat nomor: ya&rdquo;), bukan isinya. Plat nomor, nama,
          dan nomor telepon kamu tidak ikut dicatat.
        </li>
        <li>
          <strong>Data yang hanya ada di browser kamu.</strong> Daftar fotografer
          favorit, filter pencarian, dan salinan isian Kabari saya (untuk mengisi
          pencarian saat notifikasi diketuk) disimpan di browser kamu sendiri.
        </li>
      </ul>

      <h2>2. Untuk apa data dipakai</h2>
      <ul>
        <li>Menampilkan profil kamu dan memasukkan kredit ke akun yang benar.</li>
        <li>Mengantar pesan antara kamu dan fotografer.</li>
        <li>Membantu kamu menemukan fotomu.</li>
        <li>Mengirim notifikasi Kabari saya saat ada foto baru yang cocok.</li>
        <li>Memeriksa laporan foto dan menyembunyikan foto yang disetujui.</li>
        <li>Memperbaiki situs dan mengetahui fitur mana yang paling berguna.</li>
        <li>Menampilkan iklan untuk membiayai server (lihat bagian 4).</li>
      </ul>
      <p>Kami tidak menjual data pribadi kamu.</p>

      <h2>3. Siapa yang ikut memproses data</h2>
      <ul>
        <li>
          <strong>Fotografer</strong> yang kamu hubungi: isi chat dan gambar yang
          kamu kirim kepadanya.
        </li>
        <li>
          <strong>Supabase</strong>: penyedia database dan penyimpanan file kami.
        </li>
        <li>
          <strong>Google</strong>: login Google, Gemini (Scan Motor AI), Google
          Analytics, dan Google AdSense.
        </li>
        <li>
          <strong>Hostinger</strong>: tempat situs ini berjalan.
        </li>
        <li>
          <strong>Layanan notifikasi browser</strong> (Google untuk Chrome dan
          Android, Apple untuk Safari, Mozilla untuk Firefox, Microsoft untuk
          Edge): mengantar notifikasi Kabari saya. Isi notifikasi dikirim
          terenkripsi.
        </li>
        <li>
          <strong>Penyedia pembayaran</strong>: saat fotografer membayar top up.
        </li>
      </ul>

      <h2>4. Cookie dan iklan</h2>
      <p>
        Google Analytics dan Google AdSense memakai cookie. Untuk membiayai
        server, CariFotoku dapat menampilkan iklan dari Google AdSense. Google
        dan mitranya memakai cookie untuk menampilkan iklan berdasarkan kunjungan
        kamu ke situs ini dan situs lain. Kamu bisa mematikan iklan yang
        dipersonalisasi di{" "}
        <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">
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
        . Kamu juga bisa menghapus atau memblokir cookie lewat pengaturan browser.
      </p>

      <h2>5. Foto di CariFotoku</h2>
      <p>
        Foto di CariFotoku diambil fotografer di jalan umum. Kalau ada foto kamu
        yang tidak ingin ditampilkan, buka fotonya lalu tekan &ldquo;Laporkan foto
        ini&rdquo;. Admin akan memeriksa dan, kalau disetujui, foto itu tidak
        tampil lagi di CariFotoku; fotografer diminta menghapusnya dari Google
        Drive miliknya. Kamu juga bisa mengirim email ke{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> dengan link sesi
        dan nama file fotonya.
      </p>

      <h2>6. Berapa lama data disimpan</h2>
      <p>
        Data disimpan selama masih dibutuhkan untuk keperluan di bagian 2.
        Catatan top up disimpan sebagai catatan transaksi. Data Kabari saya
        terhapus otomatis paling lambat sehari setelah masa aktifnya habis (7
        sampai 90 hari, kamu yang memilih). Laporan foto disimpan sebagai catatan
        penanganan. Kamu bisa meminta data kamu dihapus kapan saja (lihat bagian
        7).
      </p>

      <h2>7. Meminta data dihapus</h2>
      <p>
        Kirim email ke <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{" "}
        dan jelaskan data mana yang ingin dilihat, diperbaiki, atau dihapus.
        Untuk akun Google, kirim dari alamat email akun tersebut. Untuk chat,
        sertakan link sesi dan nama yang kamu pakai di chat. Kabari saya bisa kamu
        hapus sendiri kapan saja di halaman <Link href="/kabar">Kabari saya</Link>.
      </p>

      <h2>8. Perubahan kebijakan</h2>
      <p>
        Kalau kebijakan ini berubah, tanggal di bagian atas halaman ikut
        diperbarui. Pertanyaan lain bisa disampaikan lewat halaman{" "}
        <Link href="/kontak">Kontak</Link>.
      </p>
    </InfoPage>
  );
}
