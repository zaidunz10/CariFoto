"use client";

import dynamic from "next/dynamic";
import { BellIcon } from "@/components/ui/Icons";

// Daftar Kabari saya dibaca dari penyimpanan browser: hanya dirender di browser. Selama memuat,
// judul yang sama dengan KabarManager sudah tampil, jadi HTML pertama pun punya satu h1.
const KabarManager = dynamic(() => import("./KabarManager"), {
  ssr: false,
  loading: () => (
    <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-8 text-ink">
      <h1 className="flex items-center gap-2 text-3xl font-extrabold tracking-tight">
        <BellIcon className="h-8 w-8" />
        Kabari saya
      </h1>
      <div role="status" aria-label="Memuat daftar Kabari saya" className="flex min-h-[40vh] items-center justify-center">
        <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
      </div>
    </main>
  ),
});

export default function KabarLoader() {
  return <KabarManager />;
}
