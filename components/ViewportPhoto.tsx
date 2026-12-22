"use client";

import { useEffect, useRef, useState } from "react";

interface ViewportPhotoProps {
  src: string;
  /** Tried once if `src` fails (e.g. the other Google image host). */
  fallbackSrc?: string;
  alt: string;
  className?: string;
  /** Ukuran asli gambar setelah termuat (dipakai galeri bila metadata Drive tidak tepat). */
  onDimensions?: (width: number, height: number) => void;
}

/**
 * A grid photo that only downloads while it is on screen.
 *
 * Plain `loading="lazy"` keeps every request it has started, so after a fast scroll to the bottom
 * the browser is still busy with the tiles the user flew past. Here a tile only gets its `src`
 * while it is in (or near) the viewport, and a tile that leaves before it finished loading drops
 * its `src`, which cancels the request. The tiles the user is looking at therefore load first.
 */
export default function ViewportPhoto({
  src,
  fallbackSrc,
  alt,
  className,
  onDimensions,
}: ViewportPhotoProps) {
  const holderRef = useRef<HTMLSpanElement | null>(null);
  const [inView, setInView] = useState(false);
  // Remember which URL finished or failed, so a new `src` starts fresh without an effect.
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      // Start a little before a tile scrolls in, so a slow scroll never shows empty tiles.
      { rootMargin: "300px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const useFallback = failedSrc === src && Boolean(fallbackSrc);
  const currentSrc = useFallback && fallbackSrc ? fallbackSrc : src;
  const loaded = loadedSrc === currentSrc;
  const shouldLoad = inView || loaded;

  return (
    <span ref={holderRef} className="block h-full w-full">
      {shouldLoad && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={currentSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          decoding="async"
          fetchPriority={inView ? "high" : "low"}
          className={`${className ?? ""} transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
          onLoad={(event) => {
            setLoadedSrc(currentSrc);
            const img = event.currentTarget;
            if (onDimensions && img.naturalWidth && img.naturalHeight) {
              onDimensions(img.naturalWidth, img.naturalHeight);
            }
          }}
          onError={() => {
            if (!useFallback) setFailedSrc(src);
          }}
        />
      )}
    </span>
  );
}
