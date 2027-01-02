"use client";

import dynamic from "next/dynamic";

// Halaman fotografer membaca login & pengaturan dari penyimpanan browser, jadi hanya dirender di browser.
const WmApp = dynamic(() => import("./WmApp"), {
  ssr: false,
  loading: () => <WmAppLoading withHeading />,
});

/**
 * Tampilan memuat. withHeading hanya untuk yang tampil sampai WmApp siap; cadangan Suspense di
 * app/app/page.tsx ikut terkirim di HTML yang sama, jadi tanpa judul supaya halaman tetap satu h1.
 */
export function WmAppLoading({ withHeading = false }: { withHeading?: boolean }) {
  return (
    <div className="min-h-screen bg-paper">
      {withHeading ? <h1 className="sr-only">Watermark Pro di komputer</h1> : null}
      <div className="h-16 bg-ink" />
      <p className="py-24 text-center text-[16px] text-muted">Memuat Watermark Pro...</p>
    </div>
  );
}

export default function WmAppLoader({ watermarkFont, googleClientId }: { watermarkFont: string; googleClientId: string }) {
  return <WmApp watermarkFont={watermarkFont} googleClientId={googleClientId} />;
}
