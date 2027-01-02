"use client";

import { useEffect, useRef, useState } from "react";
import type { SourcePhoto } from "@/lib/wm-app/local-folder";
import { isRawFileName } from "@/lib/wm-app/rules";
import { makeThumbnail, orientationTransform, type Thumbnail } from "@/lib/wm-app/thumbs";

const PAGE = 48;
const numberFormat = new Intl.NumberFormat("id-ID");

/** Isi folder yang akan diekspor, supaya jelas folder yang dipilih sudah benar. */
export default function PhotoGrid({ photos }: { photos: SourcePhoto[] }) {
  const [shown, setShown] = useState(PAGE);
  const visible = photos.slice(0, shown);
  const rest = photos.length - visible.length;

  return (
    <div className="mt-4">
      <p className="text-[14px] font-semibold text-ink">
        Foto yang akan diekspor ({numberFormat.format(photos.length)})
      </p>
      <ul className="mt-2 grid max-h-[420px] grid-cols-4 gap-2 overflow-y-auto rounded-xl bg-white p-2 ring-1 ring-line sm:grid-cols-6">
        {visible.map((photo) => (
          <PhotoTile key={photo.name} photo={photo} />
        ))}
      </ul>
      {rest > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE)}
            className="min-h-11 rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
          >
            Tampilkan {numberFormat.format(Math.min(PAGE, rest))} lagi
          </button>
          <button
            type="button"
            onClick={() => setShown(photos.length)}
            className="min-h-11 rounded-md px-1 text-[14px] font-bold text-ink underline decoration-2 underline-offset-4 hover:text-ink-3"
          >
            Tampilkan semua
          </button>
        </div>
      )}
    </div>
  );
}

function PhotoTile({ photo }: { photo: SourcePhoto }) {
  const ref = useRef<HTMLLIElement>(null);
  const [thumb, setThumb] = useState<Thumbnail | null | "loading">("loading");
  const raw = isRawFileName(photo.name);

  // Gambar kecil baru dibuat saat kotaknya terlihat.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let cancelled = false;
    let url: string | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        makeThumbnail(photo)
          .then((result) => {
            if (cancelled) {
              if (result) URL.revokeObjectURL(result.url);
              return;
            }
            url = result?.url ?? null;
            setThumb(result);
          })
          .catch(() => {
            if (!cancelled) setThumb(null);
          });
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo]);

  return (
    <li ref={ref} className="min-w-0">
      <div className="relative aspect-square overflow-hidden rounded-lg bg-ink/10">
        {thumb && thumb !== "loading" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumb.url}
            alt={photo.name}
            width={160}
            height={160}
            loading="lazy"
            className="h-full w-full object-cover"
            style={{ transform: orientationTransform(thumb.orientation) }}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center px-1 text-center text-[12px] text-muted">
            {thumb === "loading" ? "" : raw ? "RAW" : "Tidak bisa ditampilkan"}
          </span>
        )}
        {raw && (
          <span className="absolute left-1 top-1 rounded bg-ink px-1.5 py-0.5 text-[11px] font-bold text-white">RAW</span>
        )}
      </div>
      <p className="mt-1 truncate text-[12px] text-muted" title={photo.name}>
        {photo.name}
      </p>
    </li>
  );
}
