// Membaca satu foto sumber di browser: JPG/PNG/WEBP langsung, RAW lewat JPEG bawaan kamera.
import { EXIF_READ_BYTES, rawExifDate, readExif } from "./exif";
import { findEmbeddedJpegs, readRawMetadata, RAW_METADATA_BYTES } from "./raw";
import { createCanvas, type AnyCanvas } from "./render";
import { computeExportSize, isRawFileName } from "./rules";

export interface DecodedPhoto {
  canvas: AnyCanvas;
  /** Sisi terpanjang JPEG bawaan RAW, null kalau bukan RAW. */
  rawPreviewLongSide: number | null;
}

/** Gambar JPEG bawaan RAW di bawah ukuran ini dianggap "pratinjau kecil" (hasil lebih kecil dari RAW aslinya). */
export const SMALL_RAW_PREVIEW = 2000;

/** Tanggal mentah EXIF foto (RAW atau JPG), null kalau tidak ada. */
export async function readPhotoDate(file: File): Promise<string | null> {
  if (isRawFileName(file.name)) {
    const head = new Uint8Array(await file.slice(0, RAW_METADATA_BYTES).arrayBuffer());
    return rawExifDate(readRawMetadata(head));
  }
  return rawExifDate(readExif(await file.slice(0, EXIF_READ_BYTES).arrayBuffer()));
}

/**
 * Foto diputar sesuai EXIF lalu diperkecil ke ukuran ekspor aplikasi.
 * Melempar error kalau file tidak bisa dibaca (rusak / format tidak didukung).
 */
export async function decodePhoto(file: File, resizePercent: number): Promise<DecodedPhoto> {
  if (!isRawFileName(file.name)) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
      return { canvas: drawScaled(bitmap, 1, resizePercent), rawPreviewLongSide: null };
    } finally {
      bitmap.close();
    }
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const rawMeta = readRawMetadata(bytes.subarray(0, RAW_METADATA_BYTES));
  for (const jpeg of findEmbeddedJpegs(bytes)) {
    const jpegBytes = bytes.slice(jpeg.start, jpeg.end);
    // JPEG bawaan yang punya tag orientasi sendiri diputar browser; yang tidak punya, diputar
    // memakai orientasi dari metadata RAW.
    const ownExif = readExif(jpegBytes.slice(0, EXIF_READ_BYTES).buffer);
    const manualOrientation = ownExif.hasOrientationTag ? 1 : rawMeta.orientation;
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(new Blob([jpegBytes], { type: "image/jpeg" }), { imageOrientation: "from-image" });
    } catch {
      continue;
    }
    try {
      return {
        canvas: drawScaled(bitmap, manualOrientation, resizePercent),
        rawPreviewLongSide: Math.max(bitmap.width, bitmap.height),
      };
    } finally {
      bitmap.close();
    }
  }
  throw new Error("File RAW ini tidak menyimpan gambar JPEG yang bisa dibaca.");
}

/** Gambar bitmap ke kanvas ukuran ekspor, sekaligus memutar/membalik sesuai orientasi EXIF 1-8. */
function drawScaled(bitmap: ImageBitmap, orientation: number, resizePercent: number): AnyCanvas {
  const swap = orientation >= 5 && orientation <= 8;
  const orientedW = swap ? bitmap.height : bitmap.width;
  const orientedH = swap ? bitmap.width : bitmap.height;
  const size = computeExportSize(orientedW, orientedH, resizePercent);
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("Browser tidak bisa menggambar foto (canvas 2D tidak tersedia).");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Ukuran gambar sebelum diputar (lebar/tinggi tertukar untuk orientasi 5-8).
  const w = swap ? size.height : size.width;
  const h = swap ? size.width : size.height;
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, w, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, w, h);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, h);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, h, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, h, w);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, w);
      break;
    default:
      break;
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas;
}
