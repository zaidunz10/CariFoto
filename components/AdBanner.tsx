"use client";

import Script from "next/script";
import { useEffect, useRef } from "react";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

interface AdBannerProps {
  client: string | null;
  slot: string | null;
  className?: string;
}

/**
 * One responsive AdSense display banner. Renders nothing until the client id and the
 * ad unit (slot) are configured, so the site looks the same before AdSense approves it.
 */
export default function AdBanner({ client, slot, className = "" }: AdBannerProps) {
  const insRef = useRef<HTMLModElement>(null);

  useEffect(() => {
    const ins = insRef.current;
    // An <ins> may only be filled once. The effect can run twice on the same element
    // (StrictMode) before the AdSense script has loaded, so mark it when queued.
    if (!client || !slot || !ins || ins.dataset.adQueued || ins.dataset.adsbygoogleStatus) {
      return;
    }
    ins.dataset.adQueued = "1";
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // Blocked by an ad blocker or already filled: the slot simply stays empty.
    }
  }, [client, slot]);

  if (!client || !slot) return null;

  return (
    <aside aria-label="Iklan" className={`ad-banner w-full ${className}`}>
      <Script
        id="adsbygoogle-js"
        src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`}
        strategy="lazyOnload"
        crossOrigin="anonymous"
      />
      <p className="mb-1 text-center text-[10px] uppercase tracking-wider text-white/30">
        Iklan
      </p>
      <div className="mx-auto min-h-[100px] max-w-3xl overflow-hidden">
        <ins
          ref={insRef}
          className="adsbygoogle"
          style={{ display: "block" }}
          data-ad-client={client}
          data-ad-slot={slot}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
}
