"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("Application error:", error);
  }, [error]);

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Terjadi kesalahan tak terduga saat memuat halaman.";

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 text-ink">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow-2xl">
        <span className="mb-3 block text-4xl">⚠️</span>
        <h1 className="text-lg font-bold text-ink">Terjadi Kesalahan</h1>
        <p className="mt-2 text-xs leading-relaxed text-muted sm:text-sm">
          {message}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-xl bg-accent px-4 py-2.5 text-xs font-bold text-ink transition hover:bg-accent-strong"
          >
            Coba Lagi
          </button>
          <Link
            href="/"
            className="rounded-xl border border-line bg-paper px-4 py-2.5 text-xs font-bold text-muted transition hover:border-ink hover:text-ink"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </main>
  );
}
