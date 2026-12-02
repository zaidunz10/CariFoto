"use client";

import { useState } from "react";
import { useInAppBrowserInfo } from "@/components/InAppBrowserBanner";
import {
  buildAndroidChromeIntentUrl,
  copyTextToClipboard,
} from "@/lib/client-download";

export interface InAppFallbackPhoto {
  name: string;
  inlineUrl: string;
  downloadUrl: string;
}

interface InAppDownloadFallbackModalProps {
  fallback: InAppFallbackPhoto | null;
  onClose: () => void;
}

export default function InAppDownloadFallbackModal({
  fallback,
  onClose,
}: InAppDownloadFallbackModalProps) {
  const info = useInAppBrowserInfo();
  const [copied, setCopied] = useState(false);

  if (!fallback) return null;

  const chromeIntentUrl =
    info.isAndroid && typeof window !== "undefined"
      ? buildAndroidChromeIntentUrl(window.location.href)
      : null;

  async function handleCopyUrl() {
    if (typeof window === "undefined") return;
    const ok = await copyTextToClipboard(window.location.href);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-3 rounded-2xl border border-[#7B4FE0]/50 bg-[#181520] p-4 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              Simpan Foto di Browser {info.appName || "Instagram"}
            </h3>
            <p className="mt-0.5 text-[11px] text-[#AAA1B8]">
              {fallback.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan simpan foto"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#302A3A] bg-[#100E17] text-sm font-bold text-white hover:border-[#7B4FE0]"
          >
            ✕
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#302A3A] bg-[#0F172A]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={fallback.inlineUrl}
            alt={fallback.name}
            className="max-h-[48vh] w-full object-contain"
          />
        </div>

        <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-[11px] leading-relaxed text-amber-100">
          👆{" "}
          <strong>
            Tahan gambar di atas selama 1 detik → pilih &ldquo;Simpan Gambar /
            Download Image&rdquo;
          </strong>
          , atau buka halaman ini di {info.isAndroid ? "Chrome" : "Safari"} agar
          download otomatis lancar.
        </div>

        <div className="flex flex-wrap gap-2">
          {chromeIntentUrl && (
            <a
              href={chromeIntentUrl}
              className="flex-1 rounded-xl bg-[#7B4FE0] px-3 py-2.5 text-center text-xs font-bold text-white transition hover:bg-[#683ec9]"
            >
              Buka di Chrome ↗
            </a>
          )}
          <button
            type="button"
            onClick={handleCopyUrl}
            className="flex-1 rounded-xl border border-[#302A3A] bg-[#100E17] px-3 py-2.5 text-xs font-bold text-[#D9CBFF] transition hover:border-[#7B4FE0] hover:text-white"
          >
            {copied ? "Link Tersalin ✓" : "Salin Link Halaman"}
          </button>
        </div>
      </div>
    </div>
  );
}
