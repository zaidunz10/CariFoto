import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import WmAppLoader from "@/components/wm-app/WmAppLoader";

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

export default function WatermarkProWebPage() {
  return (
    <div className={watermarkFont.variable}>
      <WmAppLoader watermarkFont={watermarkFont.style.fontFamily} />
    </div>
  );
}
