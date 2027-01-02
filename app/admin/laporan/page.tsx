import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import AdminReportsLoader from "@/components/admin/AdminReportsLoader";

export const metadata: Metadata = {
  title: "Laporan foto",
  robots: { index: false, follow: false, nocache: true },
};

async function AdminReportsWithConfig() {
  await connection();
  const googleClientId = readRuntimeEnv("NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID") || readRuntimeEnv("GOOGLE_WEB_CLIENT_ID");
  return <AdminReportsLoader googleClientId={googleClientId} />;
}

/** Dibaca saat halaman dibuka (bukan saat build), sama dengan /app. */
function readRuntimeEnv(name: string): string {
  return (process.env[name] ?? "").trim();
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-[60vh] items-center justify-center">
          <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
        </main>
      }
    >
      <AdminReportsWithConfig />
    </Suspense>
  );
}
