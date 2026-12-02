"use client";

import { useState, useSyncExternalStore } from "react";
import {
  buildAndroidChromeIntentUrl,
  copyTextToClipboard,
  detectInAppBrowser,
  type InAppBrowserInfo,
} from "@/lib/client-download";

const SERVER_SNAPSHOT: InAppBrowserInfo = {
  isInApp: false,
  isInstagram: false,
  isIOS: false,
  isAndroid: false,
  appName: null,
};

let cachedClientUa = "";
let cachedClientSnapshot: InAppBrowserInfo = SERVER_SNAPSHOT;

function getClientSnapshot(): InAppBrowserInfo {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (ua !== cachedClientUa) {
    cachedClientUa = ua;
    cachedClientSnapshot = detectInAppBrowser(ua);
  }
  return cachedClientSnapshot;
}

function subscribeNoop() {
  return () => {};
}

export function useInAppBrowserInfo(): InAppBrowserInfo {
  return useSyncExternalStore(
    subscribeNoop,
    getClientSnapshot,
    () => SERVER_SNAPSHOT,
  );
}

interface InAppBrowserBannerProps {
  compact?: boolean;
}

export default function InAppBrowserBanner({
  compact = false,
}: InAppBrowserBannerProps) {
  const info = useInAppBrowserInfo();
  const [dismissed, setDismissed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!info.isInApp || dismissed) return null;

  const chromeIntentUrl =
    info.isAndroid && typeof window !== "undefined"
      ? buildAndroidChromeIntentUrl(window.location.href)
      : null;

  async function handleCopyCurrentUrl() {
    if (typeof window === "undefined") return;
    const ok = await copyTextToClipboard(window.location.href);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedLink(false);
    }
  }

  return (
    <div
      className={`rounded-xl border border-amber-500/45 bg-amber-950/50 px-3.5 py-2.5 text-xs shadow-md ${
        compact ? "mb-3" : "mb-4"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 text-amber-100">
          <p className="font-bold text-white">
            📱 Dibuka dari browser {info.appName || "aplikasi"}
          </p>
          <p className="text-[11px] leading-relaxed text-amber-100/90">
            {info.isAndroid
              ? "Browser Instagram sering memblokir unduhan file. Buka di Chrome agar foto langsung tersimpan ke Galeri."
              : "Browser Instagram iOS membatasi unduhan langsung. Ketuk ikon ⋯ di pojok kanan atas lalu pilih Buka di Browser (Safari), atau gunakan tombol Simpan/Share saat unduh."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup panduan browser"
          className="shrink-0 p-1 text-amber-200/80 hover:text-white"
        >
          ✕
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {chromeIntentUrl && (
          <a
            href={chromeIntentUrl}
            className="rounded-lg bg-[#7B4FE0] px-3 py-1.5 text-[11px] font-bold text-white shadow-md shadow-[#7B4FE0]/25 transition hover:bg-[#683ec9]"
          >
            Buka di Chrome ↗
          </a>
        )}
        <button
          type="button"
          onClick={handleCopyCurrentUrl}
          className="rounded-lg border border-amber-400/40 bg-[#181520] px-3 py-1.5 text-[11px] font-bold text-amber-100 transition hover:border-amber-300 hover:text-white"
        >
          {copiedLink ? "Link Tersalin ✓" : "Salin Link Halaman"}
        </button>
      </div>
    </div>
  );
}
