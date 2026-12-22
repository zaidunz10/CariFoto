"use client";

import Link from "next/link";
import BottomNav from "@/components/BottomNav";
import SiteHeader from "@/components/SiteHeader";
import { BagIcon, SearchIcon } from "@/components/ui/Icons";

export default function Orders() {
  return (
    <main className="min-h-screen w-full bg-paper pb-28 text-ink md:pb-12">
      <SiteHeader active="orders" />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-[5%] md:py-12">
      <header className="mb-6 border-b border-line pb-4">
        <h1 className="text-[2rem] font-extrabold tracking-[-0.03em] text-ink sm:text-[2.6rem]">Pesanan saya</h1>
        <p className="mt-1 text-base text-muted">Foto yang sudah kamu beli</p>
      </header>

      {/* Empty State Pesanan */}
      <div className="rounded-2xl border border-line bg-white px-6 py-14 text-center">
        <BagIcon className="mx-auto mb-4 h-12 w-12 text-ink" />
        <p className="mb-1 text-xl font-extrabold text-ink">Belum ada pesanan</p>
        <p className="mx-auto mb-6 max-w-xs text-[15px] text-muted">
          Foto yang kamu unduh atau beli akan tersimpan di sini.
        </p>

        <Link
          href="/"
          className="inline-flex min-h-12 items-center gap-2 rounded-[10px] bg-accent px-6 text-base font-bold text-ink transition-colors hover:bg-accent-strong"
        >
          <SearchIcon className="h-5 w-5" />
          Cari foto sekarang
        </Link>
      </div>
      </div>

      <BottomNav active="orders" />
    </main>
  );
}
