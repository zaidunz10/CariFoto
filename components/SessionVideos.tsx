"use client";

import { useEffect, useRef } from "react";
import ViewportPhoto from "@/components/ViewportPhoto";
import { formatVideoDuration, getPhotoImageUrl, getVideoAspectRatio } from "@/lib/drive";
import type { DriveItem } from "@/lib/types";
import {
  CheckIcon,
  ClockIcon,
  CloseIcon,
  PlayIcon,
  WhatsAppIcon,
} from "@/components/ui/Icons";

/** Nama tampilan pendek ("Video 01"); nama berkas asli tetap dipakai di rincian & pesanan. */
export function videoDisplayName(index: number): string {
  return `Video ${String(index + 1).padStart(2, "0")}`;
}

interface SessionVideoGridProps {
  videos: DriveItem[];
  selectedIds: string[];
  multiSelectMode: boolean;
  onToggleSelect: (video: DriveItem) => void;
  onOpen: (video: DriveItem) => void;
}

/**
 * Video hasil aplikasi (720p + watermark) di folder "Video/<jam>". Hanya ditonton & dipesan lewat WA:
 * sengaja tidak ada tombol unduh. Klik sampul membuka pemutar; "Pilih video" hanya mengubah centang.
 * Di mode Pilih banyak, ketuk sampul mengubah centang dan tombol putar tetap membuka pemutar.
 */
export function SessionVideoGrid({
  videos,
  selectedIds,
  multiSelectMode,
  onToggleSelect,
  onOpen,
}: SessionVideoGridProps) {
  if (videos.length === 0) return null;
  // Kartu mengikuti bentuk asli video: potret (9:16) jadi kartu tinggi, lanskap tetap lebar.
  const allPortrait = videos.every((video) => getVideoAspectRatio(video) < 1);

  return (
    <ul
      className={`grid gap-4 sm:gap-6 ${
        allPortrait
          ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
          : "grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3"
      } ${videos.length === 1 ? (allPortrait ? "max-w-[22rem]" : "max-w-3xl") : ""}`}
    >
      {videos.map((video, index) => {
        const isSelected = selectedIds.includes(video.id);
        const ratio = getVideoAspectRatio(video);
        const duration = formatVideoDuration(video.videoMediaMetadata?.durationMillis);
        const label = videoDisplayName(index);
        return (
          <li key={video.id} className="min-w-0">
            <div
              className={`group relative overflow-hidden rounded-2xl bg-ink transition-shadow ${
                isSelected
                  ? "shadow-[0_0_0_3px_var(--color-accent),0_0_0_5px_var(--color-ink)]"
                  : "hover:shadow-[0_0_0_3px_var(--color-accent)]"
              }`}
            >
              <button
                type="button"
                onClick={() => (multiSelectMode ? onToggleSelect(video) : onOpen(video))}
                aria-label={
                  multiSelectMode
                    ? `${isSelected ? "Batal pilih" : "Pilih"} ${label}`
                    : `Putar ${label}`
                }
                className="relative block w-full"
                style={{ aspectRatio: ratio }}
              >
                <ViewportPhoto
                  src={getPhotoImageUrl(video, ratio < 1 ? 720 : 960)}
                  fallbackSrc={`https://drive.google.com/thumbnail?id=${video.id}&sz=w${ratio < 1 ? 720 : 960}`}
                  alt=""
                  className="h-full w-full object-cover"
                />
              </button>
              <button
                type="button"
                onClick={() => onOpen(video)}
                aria-label={`Putar ${label}`}
                className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-ink/70 text-white backdrop-blur-sm transition-colors group-hover:bg-accent group-hover:text-ink sm:h-20 sm:w-20"
              >
                <PlayIcon className="ml-1 h-8 w-8 sm:h-9 sm:w-9" />
              </button>
              {duration && (
                <span className="pointer-events-none absolute bottom-3 right-3 rounded-md bg-ink/85 px-2 py-0.5 text-base font-bold text-white">
                  {duration}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 max-w-full">
                <span className="block text-xl font-extrabold tracking-tight text-ink">{label}</span>
                <span className="block truncate text-sm text-muted" title={video.name}>
                  {video.name}
                </span>
              </p>
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggleSelect(video)}
                className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-full pl-1 pr-2 text-base font-semibold text-ink"
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full ${
                    isSelected ? "bg-accent text-ink ring-2 ring-ink" : "border-2 border-ink"
                  }`}
                >
                  {isSelected && <CheckIcon className="h-5 w-5" />}
                </span>
                {isSelected ? "Dipilih" : "Pilih video"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

interface VideoPlayerModalProps {
  video: DriveItem;
  label: string;
  title: string;
  subtitle?: string;
  hour?: string;
  canOrder: boolean;
  onClose: () => void;
  onOrder: (video: DriveItem) => void;
}

/** Pemutar video dari Google Drive (Drive yang menanggung streaming). Tanpa tombol unduh. */
export function VideoPlayerModal({
  video,
  label,
  title,
  subtitle,
  hour,
  canOrder,
  onClose,
  onOrder,
}: VideoPlayerModalProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const playerRatio = getVideoAspectRatio(video);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pratinjau-video-judul"
      className="on-dark fixed inset-0 z-50 overflow-y-auto bg-ink text-white"
    >
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 pb-8 sm:px-6">
        <div className="flex h-16 items-center gap-3">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau video"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
          >
            <CloseIcon className="h-7 w-7" />
          </button>
          <h2 id="pratinjau-video-judul" className="flex-1 text-center text-lg font-bold">
            Pratinjau video
          </h2>
          <span className="w-11 shrink-0" />
        </div>

        {/* Video potret: rincian di samping pemutar pada layar lebar, di bawahnya pada HP. */}
        <div
          className={`flex flex-1 flex-col justify-center gap-6 ${
            playerRatio < 1 ? "md:flex-row md:items-center md:gap-10" : ""
          }`}
        >
          <div
            className={`relative shrink-0 overflow-hidden rounded-2xl bg-black ${
              playerRatio < 1 ? "mx-auto h-[min(72vh,760px)] max-w-full md:mx-0" : "w-full"
            }`}
            style={{ aspectRatio: playerRatio }}
          >
            <iframe
              src={`https://drive.google.com/file/d/${encodeURIComponent(video.id)}/preview`}
              title={`${label} – ${video.name}`}
              allow="autoplay; fullscreen"
              allowFullScreen
              className="absolute inset-0 h-full w-full"
            />
          </div>
          <div className={`space-y-6 ${playerRatio < 1 ? "md:max-w-sm md:flex-1" : ""}`}>
            <div>
              <p className="text-[2rem] font-extrabold leading-tight tracking-tight">{label}</p>
              <p className="mt-1 text-lg font-bold">{title}</p>
              {subtitle && <p className="text-base text-white/75">{subtitle}</p>}
              {hour && (
                <p className="mt-2 flex items-center gap-2 text-base text-white/75">
                  <ClockIcon className="h-5 w-5" /> {hour}
                </p>
              )}
              <p className="mt-2 break-all text-sm text-white/60">Berkas: {video.name}</p>
              <p className="mt-3 text-sm text-white/70">
                Video belum bisa diputar? Video sedang disiapkan. Coba lagi sebentar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOrder(video)}
              disabled={!canOrder}
              className="flex min-h-14 w-full items-center justify-center gap-3 rounded-[10px] bg-accent px-5 text-lg font-bold text-ink transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
            >
              <WhatsAppIcon className="h-7 w-7" />
              {canOrder ? "Pesan video via WhatsApp" : "Nomor WhatsApp fotografer belum tersedia"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
