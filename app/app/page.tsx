import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import { connection } from "next/server";
import { Suspense } from "react";
import WmAppLoader, { WmAppLoading } from "@/components/wm-app/WmAppLoader";

// Roboto tebal = font teks watermark di aplikasi Android (Typeface.DEFAULT_BOLD), supaya nama file
// dan tanggal di foto hasil web sama dengan hasil HP. Hanya dipakai untuk menggambar di foto.
const watermarkFont = Roboto({
  subsets: ["latin"],
  weight: "700",
  display: "block",
  variable: "--font-wm-watermark",
});

export const metadata: Metadata = {
  title: "Watermark Pro di komputer",
  description:
    "Halaman kerja fotografer Watermark Pro: pasang watermark, unggah ke Google Drive, dan buat sesi CariFoto dari komputer.",
  // Halaman alat yang perlu login: tidak untuk hasil pencarian.
  robots: { index: false, follow: false, nocache: true },
};

/**
 * Client ID Google (nilai publik) dibaca dari environment server saat halaman dibuka, bukan ditanam
 * saat build: di Hostinger variabel yang ditambahkan belakangan tetap terbaca tanpa menunggu build ulang.
 */
async function WmAppWithConfig({ font }: { font: string }) {
  await connection();
  const googleClientId = readRuntimeEnv("NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID") || readRuntimeEnv("GOOGLE_WEB_CLIENT_ID");
  return <WmAppLoader watermarkFont={font} googleClientId={googleClientId} />;
}

/** Nama variabel lewat parameter: Next.js tidak bisa menanamnya saat build, jadi dibaca saat halaman dibuka. */
function readRuntimeEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

export default function WatermarkProWebPage() {
  return (
    <div className={watermarkFont.variable}>
      <Suspense fallback={<WmAppLoading />}>
        <WmAppWithConfig font={watermarkFont.style.fontFamily} />
      </Suspense>
    </div>
  );
}
