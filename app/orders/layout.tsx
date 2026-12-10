import type { Metadata } from "next";

// Personal page: keep it out of search results.
export const metadata: Metadata = {
  title: "Pesanan Saya",
  robots: { index: false, follow: true },
};

export default function OrdersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
