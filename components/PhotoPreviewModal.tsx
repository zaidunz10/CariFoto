"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FlagIcon,
  TagFriendIcon,
} from "@/components/ui/Icons";

export interface PreviewAction {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

/**
 * Pratinjau satu foto di atas latar navy (beranda: hasil cari motor; halaman sesi: galeri).
 * Escape dan panah kiri/kanan ditangani oleh halaman pemanggil.
 */
export default function PhotoPreviewModal({
  src,
  fallbackSrc,
  alt,
  position,
  onPrev,
  onNext,
  onClose,
  title,
  subtitle,
  selection,
  details,
  badges,
  primaryAction,
  secondaryActions = [],
  footerLink,
  note,
  onShare,
  onReport,
}: {
  src: string;
  fallbackSrc: string;
  alt: string;
  position?: { index: number; total: number };
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  title: string;
  subtitle?: string;
  selection?: { selected: boolean; onToggle: () => void };
  details?: Array<{ label: string; value: string }>;
  badges?: string[];
  primaryAction?: PreviewAction;
  secondaryActions?: PreviewAction[];
  footerLink?: { href: string; label: string };
  note?: string;
  /** "Tandai teman": bagikan foto ini. */
  onShare?: () => void;
  /** "Laporkan foto ini": minta foto dihapus. */
  onReport?: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  // Kunci gulir halaman dan kembalikan fokus ke elemen sebelumnya saat ditutup.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  const hasPrev = Boolean(onPrev) && (position ? position.index > 0 : true);
  const hasNext =
    Boolean(onNext) && (position ? position.index < position.total - 1 : true);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pratinjau-judul"
      className="on-dark fixed inset-0 z-50 overflow-y-auto bg-ink text-white"
    >
      <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 pb-8 sm:px-6">
        <div className="sticky top-0 z-10 -mx-4 flex h-16 items-center gap-3 bg-ink px-4 sm:-mx-6 sm:px-6">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
          >
            <CloseIcon className="h-7 w-7" />
          </button>
          <h2 id="pratinjau-judul" className="flex-1 text-center text-lg font-bold">
            Pratinjau foto
          </h2>
          <span className="w-11 shrink-0 text-right text-sm font-semibold text-white/70">
            {position && position.total > 1 ? `${position.index + 1}/${position.total}` : ""}
          </span>
        </div>

        <div className="grid flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:pt-2">
          <div
            className="relative flex items-center justify-center overflow-hidden rounded-2xl bg-black/25"
            onTouchStart={(event) => {
              swipeStartXRef.current = event.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(event) => {
              const startX = swipeStartXRef.current;
              swipeStartXRef.current = null;
              if (startX === null) return;
              const endX = event.changedTouches[0]?.clientX;
              if (typeof endX !== "number") return;
              const diff = endX - startX;
              if (diff > 50 && hasPrev) onPrev?.();
              else if (diff < -50 && hasNext) onNext?.();
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={src}
              src={src}
              alt={alt}
              referrerPolicy="no-referrer"
              className="max-h-[52vh] w-full object-contain sm:max-h-[64vh] lg:max-h-[calc(100vh-7rem)]"
              onError={(e) => {
                if (e.currentTarget.dataset.fallbackApplied === "1") return;
                e.currentTarget.dataset.fallbackApplied = "1";
                e.currentTarget.src = fallbackSrc;
              }}
            />
            {hasPrev && (
              <button
                type="button"
                onClick={onPrev}
                aria-label="Foto sebelumnya"
                className="absolute left-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-ink/75 backdrop-blur-sm hover:bg-ink"
              >
                <ChevronLeftIcon className="h-6 w-6" />
              </button>
            )}
            {hasNext && (
              <button
                type="button"
                onClick={onNext}
                aria-label="Foto berikutnya"
                className="absolute right-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-ink/75 backdrop-blur-sm hover:bg-ink"
              >
                <ChevronRightIcon className="h-6 w-6" />
              </button>
            )}
          </div>

          <div className="space-y-5">
            <div>
              <p className="break-words text-[1.75rem] font-extrabold leading-tight tracking-tight">
                {title}
              </p>
              {subtitle && <p className="mt-1 text-base text-white/75">{subtitle}</p>}
              {badges && badges.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {badges.map((badge) => (
                    <span
                      key={badge}
                      className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white"
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {selection && (
              <button
                type="button"
                aria-pressed={selection.selected}
                onClick={selection.onToggle}
                className="flex min-h-12 items-center gap-3 rounded-xl pr-3 text-lg font-bold"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    selection.selected ? "bg-accent text-ink" : "border-2 border-white/80"
                  }`}
                >
                  {selection.selected && <CheckIcon className="h-5 w-5" />}
                </span>
                {selection.selected ? "Foto dipilih" : "Pilih foto ini"}
              </button>
            )}

            {details && details.length > 0 && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-white/15 py-4">
                {details.map((item) => (
                  <div key={item.label} className="min-w-0">
                    <dt className="text-sm text-white/65">{item.label}</dt>
                    <dd className="truncate text-base font-bold">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {note && <p className="text-sm text-white/70">{note}</p>}

            <div className="space-y-2.5">
              {primaryAction && (
                <button
                  type="button"
                  onClick={primaryAction.onClick}
                  disabled={primaryAction.disabled}
                  className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {primaryAction.icon}
                  {primaryAction.label}
                </button>
              )}
              {secondaryActions.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  {secondaryActions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      onClick={action.onClick}
                      disabled={action.disabled}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-white/45 px-3 text-base font-bold hover:border-white hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {action.icon}
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
              {onShare && (
                <button
                  type="button"
                  onClick={onShare}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-white/45 px-3 text-base font-bold hover:border-white hover:bg-white/5"
                >
                  <TagFriendIcon className="h-5 w-5" />
                  Tandai teman
                </button>
              )}
              {footerLink && (
                <Link
                  href={footerLink.href}
                  className="flex min-h-12 items-center justify-center rounded-[10px] text-base font-bold underline decoration-2 underline-offset-4 hover:text-accent"
                >
                  {footerLink.label}
                </Link>
              )}
              {onReport && (
                <button
                  type="button"
                  onClick={onReport}
                  className="mx-auto flex min-h-11 items-center justify-center gap-2 rounded-md px-3 text-[15px] font-semibold text-white/70 underline decoration-1 underline-offset-4 hover:text-white"
                >
                  <FlagIcon className="h-4 w-4" />
                  Laporkan foto ini
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
