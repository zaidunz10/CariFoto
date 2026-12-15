import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Top Up Kredit Foto AI (Fotografer)",
  description:
    "Isi kredit foto AI untuk aplikasi Watermark Pro. Bayar pakai QRIS, kredit masuk otomatis ke akun Gmail fotografer.",
  alternates: { canonical: "/topup" },
};

export default function TopUpLayout({ children }: { children: React.ReactNode }) {
  return children;
}
