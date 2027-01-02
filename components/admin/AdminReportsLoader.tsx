"use client";

import dynamic from "next/dynamic";

// Login & daftar laporan memakai localStorage: hanya dirender di browser.
const AdminReports = dynamic(() => import("./AdminReports"), {
  ssr: false,
  loading: () => (
    <main className="flex min-h-[60vh] items-center justify-center">
      <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink border-t-transparent" />
    </main>
  ),
});

export default function AdminReportsLoader({ googleClientId }: { googleClientId: string }) {
  return <AdminReports googleClientId={googleClientId} />;
}
