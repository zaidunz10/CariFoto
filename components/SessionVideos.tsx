"use client";

import ViewportPhoto from "@/components/ViewportPhoto";
import { formatVideoDuration, getPhotoImageUrl } from "@/lib/drive";
import type { DriveItem } from "@/lib/types";

interface SessionVideoGridProps {
  videos: DriveItem[];
  selectedIds: string[];
  multiSelectMode: boolean;
  onToggleSelect: (video: DriveItem) => void;
  onOpen: (video: DriveItem) => void;
}

/**
 * Video hasil aplikasi (720p + watermark) di folder "Video/<jam>". Hanya ditonton & dipesan lewat WA:
 * sengaja tidak ada tombol unduh.
 */
export function SessionVideoGrid({
  videos,
  selectedIds,
  multiSelectMode,
  onToggleSelect,
  onOpen,
}: SessionVideoGridProps) {
  if (videos.length === 0) return null;

  return (
    <section className="mb-6 space-y-2">
      <h2 className="text-xs font-bold text-[#AAA1B8] sm:text-sm">
        🎬 VIDEO ({videos.length})
      </h2>
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {videos.map((video) => {
          const isSelected = selectedIds.includes(video.id);
          const duration = formatVideoDuration(video.videoMediaMetadata?.durationMillis);
          return (
            <div
              key={video.id}
              onClick={() => (multiSelectMode ? onToggleSelect(video) : onOpen(video))}
              className={`group relative cursor-pointer overflow-hidden rounded-xl border bg-[#181520] shadow-md transition-all ${
                isSelected
                  ? "border-[#7B4FE0] ring-2 ring-[#7B4FE0]/40"
                  : "border-[#302A3A] hover:border-[#7B4FE0]"
              }`}
            >
              <div className="relative aspect-video w-full bg-[#0F172A]">
                <ViewportPhoto
                  src={getPhotoImageUrl(video, 480)}
                  fallbackSrc={`https://drive.google.com/thumbnail?id=${video.id}&sz=w480`}
                  alt={video.name || "Video"}
                  className="h-full w-full object-cover"
                />
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-lg text-white shadow-lg backdrop-blur-sm transition group-hover:scale-110">
                    ▶
                  </span>
                </span>
                {duration && (
                  <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {duration}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                <span className="truncate text-[10px] font-bold text-[#D9CBFF] sm:text-xs">
                  {video.name}
                </span>
                <button
                  type="button"
                  aria-label={isSelected ? "Batal pilih video" : "Pilih video"}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleSelect(video);
                  }}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                    isSelected
                      ? "border-[#7B4FE0] bg-[#7B4FE0] text-white"
                      : "border-[#302A3A] text-transparent hover:border-[#7B4FE0]"
                  }`}
                >
                  ✓
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

interface VideoPlayerModalProps {
  video: DriveItem;
  canOrder: boolean;
  onClose: () => void;
  onOrder: (video: DriveItem) => void;
}

/** Pemutar video dari Google Drive (Drive yang menanggung streaming). Tanpa tombol unduh. */
export function VideoPlayerModal({ video, canOrder, onClose, onOrder }: VideoPlayerModalProps) {
  return (
    <div onClick={onClose} className="fixed inset-0 z-50 overflow-y-auto bg-black/95 p-4 backdrop-blur-sm">
      <div
        onClick={(event) => event.stopPropagation()}
        className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-3 py-2"
      >
        <div className="flex w-full items-center justify-between gap-3 text-white">
          <span className="truncate text-xs font-bold sm:text-sm">🎬 {video.name}</span>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-[#302A3A] bg-[#181520] px-3 py-1.5 text-xs font-bold text-[#AAA1B8] transition hover:border-[#7B4FE0] hover:text-white"
          >
            Tutup ✕
          </button>
        </div>
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#302A3A] bg-black">
          <iframe
            src={`https://drive.google.com/file/d/${encodeURIComponent(video.id)}/preview`}
            title={video.name || "Video"}
            allow="autoplay; fullscreen"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        </div>
        <p className="text-center text-[10px] text-[#AAA1B8] sm:text-xs">
          Kalau video belum bisa diputar, Google Drive masih memprosesnya. Coba lagi beberapa menit lagi.
        </p>
        <button
          type="button"
          onClick={() => onOrder(video)}
          disabled={!canOrder}
          className="w-full rounded-xl bg-[#25D366] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-[#25D366]/30 transition hover:bg-[#1ebc5c] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {canOrder ? "Pesan video ini via WhatsApp" : "Nomor WhatsApp fotografer belum tersedia"}
        </button>
      </div>
    </div>
  );
}
