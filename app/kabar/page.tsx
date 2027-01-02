import type { Metadata } from "next";
import KabarLoader from "@/components/KabarLoader";
import SiteHeader from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Kabari saya",
  description: "Atur notifikasi foto baru yang cocok dengan motormu di CariFotoku.",
  robots: { index: false, follow: true },
};

export default function KabarPage() {
  return (
    <div className="min-h-screen w-full bg-paper">
      <SiteHeader active="home" />
      <KabarLoader />
    </div>
  );
}
