import Link from "next/link";

export default function SessionNotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 text-ink">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow-2xl">
        <span className="mb-3 block text-4xl">📁</span>
        <h1 className="text-lg font-bold text-ink">
          Sesi Foto Tidak Ditemukan
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-muted sm:text-sm">
          Folder sesi hunting yang kamu buka tidak ditemukan atau sudah dihapus.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-xl bg-accent px-5 py-2.5 text-xs font-bold text-ink transition hover:bg-accent-strong"
        >
          🔍 Cari Sesi Lainnya
        </Link>
      </div>
    </main>
  );
}
