import type { Metadata } from "next";

// Personal page: keep it out of search results (it used to show up with the home title).
export const metadata: Metadata = {
  title: "Profil",
  robots: { index: false, follow: true },
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
