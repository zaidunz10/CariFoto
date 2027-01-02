"use client";

import dynamic from "next/dynamic";

// Daftar Kabari saya dibaca dari penyimpanan browser: hanya dirender di browser.
const KabarManager = dynamic(() => import("./KabarManager"), {
  ssr: false,
  loading: () => (
    <main className="flex min-h-[50vh] items-center justify-center">
      <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
    </main>
  ),
});

export default function KabarLoader() {
  return <KabarManager />;
}
