"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon, LinkIcon, ShareIcon, WhatsAppIcon } from "@/components/ui/Icons";
import { trackEvent } from "@/lib/analytics";
import { copyTextToClipboard } from "@/lib/client-download";
import { buildPhotoShareText, buildPhotoShareUrl } from "@/lib/photo-share";

/** "Tandai teman": kirim satu foto ke teman lewat WhatsApp, aplikasi lain, atau salin tautan. */
export default function SharePhotoDialog({
  sessionId,
  driveFileId,
  location,
  onClose,
}: {
  sessionId: number;
  driveFileId: string;
  location?: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [canNativeShare] = useState(() => typeof navigator !== "undefined" && typeof navigator.share === "function");
  const firstButtonRef = useRef<HTMLAnchorElement | null>(null);
  const url = typeof window !== "undefined" ? buildPhotoShareUrl(window.location.origin, sessionId, driveFileId) : "";
  const text = buildPhotoShareText(location, url);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Fokus ke pilihan pertama sekali saja; Escape menutup dialog ini (bukan pratinjau di belakangnya).
  useEffect(() => {
    firstButtonRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  async function copyLink() {
    if (await copyTextToClipboard(url)) {
      setCopied(true);
      trackEvent("tandai_teman", { cara: "salin" });
    }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: "Foto di CariFotoku", text: buildPhotoShareText(location, ""), url });
      trackEvent("tandai_teman", { cara: "bagikan" });
    } catch {
      // Dibatalkan pengguna: tidak apa-apa.
    }
  }

  const optionClass =
    "flex min-h-14 w-full items-center gap-3 rounded-[10px] border-[1.5px] border-ink bg-white px-4 text-left text-base font-bold text-ink transition-colors hover:bg-paper";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tandai-judul"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="ui-rise w-full max-w-sm rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_rgba(8,30,54,0.35)] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="tandai-judul" className="text-xl font-extrabold tracking-tight">
            Tandai teman
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-paper"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>
        <p className="mt-1 text-[15px] leading-relaxed text-muted">
          Kirim foto ini ke temanmu. Tautannya langsung membuka foto ini di CariFotoku.
        </p>

        <div className="mt-5 space-y-2.5">
          <a
            ref={firstButtonRef}
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackEvent("tandai_teman", { cara: "whatsapp" })}
            className={optionClass}
          >
            <WhatsAppIcon className="h-6 w-6 shrink-0" />
            Kirim lewat WhatsApp
          </a>
          {canNativeShare && (
            <button type="button" onClick={nativeShare} className={optionClass}>
              <ShareIcon className="h-6 w-6 shrink-0" />
              Bagikan ke aplikasi lain
            </button>
          )}
          <button type="button" onClick={copyLink} className={optionClass} aria-live="polite">
            {copied ? <CheckIcon className="h-6 w-6 shrink-0" /> : <LinkIcon className="h-6 w-6 shrink-0" />}
            {copied ? "Tautan disalin" : "Salin tautan"}
          </button>
        </div>
      </div>
    </div>
  );
}
