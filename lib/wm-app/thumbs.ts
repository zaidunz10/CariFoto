// Gambar kecil untuk pratinjau isi folder. Cepat karena memakai thumbnail bawaan kamera yang ada
// di awal file (JPG: di EXIF; RAW: JPEG kecil di dalam file RAW). Cadangan untuk JPG/PNG/WEBP:
// foto diperkecil oleh browser.
import { EXIF_READ_BYTES, readExif } from "./exif";
import { findEmbeddedJpegs, readRawMetadata, RAW_METADATA_BYTES } from "./raw";
import { isRawFileName } from "./rules";
import type { SourcePhoto } from "./local-folder";

export interface Thumbnail {
  url: string;
  /** Orientasi EXIF yang masih harus diterapkan saat ditampilkan (1 = sudah tegak). */
  orientation: number;
}

const MAX_PARALLEL = 4;
const THUMB_WIDTH = 320;
let running = 0;
const queue: Array<() => void> = [];

async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
  running++;
  try {
    return await run();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** Thumbnail bawaan: JPEG terkecil yang masih cukup besar untuk kotak pratinjau. */
function pickEmbedded(bytes: Uint8Array): { start: number; end: number } | null {
  const candidates = findEmbeddedJpegs(bytes).filter((j) => Math.min(j.width, j.height) >= 90);
  if (candidates.length === 0) return null;
  const bigEnough = candidates.filter((j) => j.width >= 150).sort((a, b) => a.width * a.height - b.width * b.height);
  return bigEnough[0] ?? candidates[0];
}

export function makeThumbnail(photo: SourcePhoto): Promise<Thumbnail | null> {
  return withSlot(async () => {
    const file = await photo.getFile();
    const raw = isRawFileName(photo.name);
    const head = new Uint8Array(await file.slice(0, raw ? RAW_METADATA_BYTES : EXIF_READ_BYTES).arrayBuffer());
    const orientation = raw ? readRawMetadata(head).orientation : readExif(head.buffer).orientation;
    const embedded = pickEmbedded(head);
    if (embedded) {
      const blob = new Blob([head.slice(embedded.start, embedded.end)], { type: "image/jpeg" });
      return { url: URL.createObjectURL(blob), orientation };
    }
    if (raw) return null;
    try {
      // Browser memutar sesuai EXIF sendiri di sini, jadi orientasinya sudah tegak.
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
        resizeWidth: THUMB_WIDTH,
        resizeQuality: "low",
      });
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
      return blob ? { url: URL.createObjectURL(blob), orientation: 1 } : null;
    } catch {
      return null;
    }
  });
}

/** Putaran CSS untuk orientasi EXIF yang umum (kamera tegak / terbalik). */
export function orientationTransform(orientation: number): string | undefined {
  if (orientation === 3) return "rotate(180deg)";
  if (orientation === 6) return "rotate(90deg)";
  if (orientation === 8) return "rotate(-90deg)";
  return undefined;
}
