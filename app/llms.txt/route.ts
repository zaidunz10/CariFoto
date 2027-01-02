// /llms.txt (https://llmstxt.org): a short Markdown summary of the site for AI assistants,
// with links to its main pages. Location and photographer lists come from the same cached
// data as the sitemap, so new places appear without code changes.
import {
  CONTACT_EMAIL,
  CONTACT_PHONE,
  CONTACT_PHONE_DISPLAY,
  SITE_URL,
  INSTAGRAM_URL,
  PLAY_STORE_URL,
} from "@/lib/site";
import { getLocationList } from "@/lib/location-data";
import { getPhotographerList } from "@/lib/photographer-data";
import { MIN_SESSIONS_FOR_INDEX } from "@/lib/locations";

const MAX_PHOTOGRAPHERS = 30;

export async function GET() {
  const [locations, photographers] = await Promise.all([
    getLocationList().catch(() => []),
    getPhotographerList().catch(() => []),
  ]);

  const locationLines = locations
    .filter((l) => l.sessionCount >= MIN_SESSIONS_FOR_INDEX)
    .map(
      (l) =>
        `- [Foto ${l.name}](${SITE_URL}/lokasi/${l.slug}): ${l.sessionCount} sesi hunting foto`,
    );

  const photographerLines = [...photographers]
    .sort((a, b) => b.sessionCount - a.sessionCount)
    .slice(0, MAX_PHOTOGRAPHERS)
    .map(
      (p) =>
        `- [@${p.handle}](${SITE_URL}/fotografer/${p.slug}): ${p.sessionCount} sesi${p.topLocation ? `, paling sering di ${p.topLocation}` : ""}`,
    );

  const body = [
    "# CariFotoku",
    "",
    "> CariFotoku (carifotoku.com) adalah tempat rider motor di Jawa Barat mencari foto dirinya dari sesi sunmori dan satmori yang diunggah fotografer jalanan, misalnya di Ciwidey, Lembang, Cijapati, Soroja, Ciater Subang, dan Kuningan.",
    "",
    "Cara kerjanya:",
    "",
    `- Fotografer mengunggah foto per sesi (lokasi dan tanggal) lewat [aplikasi Android CariFoto](${PLAY_STORE_URL}).`,
    "- Rider membuka sesinya, lalu mencari fotonya lewat plat nomor, model motor, warna motor, atau warna jaket.",
    "- Scan Motor AI: rider mengunggah satu foto motornya, AI membaca plat, model, dan warna, lalu foto yang paling cocok ditampilkan paling atas. Hasil AI bisa diubah rider.",
    "- Rider mengunduh foto HD atau chat langsung fotografernya dari halaman sesi.",
    "",
    "Bahasa situs: Indonesia. Foto adalah milik fotografer dan rider; jangan dipakai untuk melatih model AI.",
    "",
    "## Halaman utama",
    "",
    `- [Beranda](${SITE_URL}/): daftar sesi hunting terbaru dan Scan Motor AI`,
    `- [Semua lokasi](${SITE_URL}/lokasi): foto dikelompokkan per lokasi hunting`,
    `- [Semua fotografer](${SITE_URL}/fotografer): studio tiap fotografer beserta sesinya`,
    `- [Tentang](${SITE_URL}/tentang): siapa CariFotoku dan cara kerjanya`,
    `- [Kontak](${SITE_URL}/kontak): email, Instagram, dan permintaan hapus foto`,
    `- [Syarat & Ketentuan](${SITE_URL}/syarat-ketentuan): hak cipta foto, transaksi, dan Scan Motor AI`,
    `- [Sitemap](${SITE_URL}/sitemap.xml): semua halaman sesi, lokasi, dan fotografer`,
    "",
    ...(locationLines.length ? ["## Lokasi", "", ...locationLines, ""] : []),
    ...(photographerLines.length
      ? ["## Fotografer", "", ...photographerLines, ""]
      : []),
    "## Untuk agen AI",
    "",
    `- Server MCP baca-saja: ${SITE_URL}/api/mcp (Streamable HTTP, tanpa login). Alat: cari_sesi (sesi per lokasi, tanggal, atau fotografer) dan daftar_lokasi.`,
    `- [Server Card](${SITE_URL}/.well-known/mcp/server-card.json)`,
    "- Data yang dibuka hanya data publik situs: tidak ada nomor plat, nomor WhatsApp, atau data pembeli.",
    "",
    "## Kontak",
    "",
    "- Berbasis di Bandung, Jawa Barat, Indonesia",
    `- Telepon: [${CONTACT_PHONE_DISPLAY}](tel:${CONTACT_PHONE})`,
    `- Email: [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})`,
    `- [Instagram @carifoto.official](${INSTAGRAM_URL})`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
