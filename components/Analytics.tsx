"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";
import { GA_MEASUREMENT_ID, trackEvent } from "@/lib/analytics";

/** Halaman fotografer /app menyimpan token login di browser: tanpa skrip pihak ketiga. */
function isPhotographerApp(pathname: string | null): boolean {
  return pathname === "/app" || Boolean(pathname?.startsWith("/app/"));
}

// The path is only known at request time, so the tag is decided inside <Suspense>; static pages
// still prerender (the Google tag loads after the page is interactive either way).
export default function Analytics() {
  return (
    <Suspense fallback={null}>
      <GoogleTag />
    </Suspense>
  );
}

// Loads the Google tag after the page is interactive. Page views, including moves between
// pages inside the app, are counted by GA4's enhanced measurement (browser history events).
// WhatsApp buttons are spread over many components, so their clicks are caught here once.
function GoogleTag() {
  const skip = isPhotographerApp(usePathname());

  useEffect(() => {
    if (!GA_MEASUREMENT_ID || skip) return;

    function handleClick(event: MouseEvent) {
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.href;
      if (href.startsWith("https://wa.me/") || href.startsWith("https://api.whatsapp.com/")) {
        trackEvent("chat_whatsapp", { halaman: window.location.pathname });
      } else if (href.startsWith("https://play.google.com/")) {
        trackEvent("unduh_app_fotografer", { halaman: window.location.pathname });
      }
    }

    document.addEventListener("click", handleClick, { capture: true });
    return () => document.removeEventListener("click", handleClick, { capture: true });
  }, [skip]);

  if (!GA_MEASUREMENT_ID || skip) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${GA_MEASUREMENT_ID}');`}
      </Script>
    </>
  );
}
