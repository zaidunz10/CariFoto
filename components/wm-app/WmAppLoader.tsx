"use client";

import dynamic from "next/dynamic";

// Halaman fotografer membaca login & pengaturan dari penyimpanan browser, jadi hanya dirender di browser.
const WmApp = dynamic(() => import("./WmApp"), {
  ssr: false,
  loading: () => <WmAppLoading />,
});

export function WmAppLoading() {
  return (
    <div className="min-h-screen bg-paper">
      <div className="h-16 bg-ink" />
      <p className="py-24 text-center text-[16px] text-muted">Memuat Watermark Pro...</p>
    </div>
  );
}

export default function WmAppLoader({ watermarkFont, googleClientId }: { watermarkFont: string; googleClientId: string }) {
  return <WmApp watermarkFont={watermarkFont} googleClientId={googleClientId} />;
}
