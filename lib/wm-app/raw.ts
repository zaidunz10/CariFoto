// File RAW kamera (CR2, CR3, NEF, ARW, RAF, DNG, RW2, ORF, PEF, ...) diubah ke JPG memakai gambar
// JPEG yang sudah disimpan kamera di dalam file RAW (warnanya sama dengan JPG kamera), bukan dengan
// mengolah data sensor. Tidak memakai API browser, jadi bisa dites dengan node.
import { emptyExif, mergeExif, rawExifDate, readExif, readTiffExif, EXIF_READ_BYTES, type ExifData } from "./exif";

export interface EmbeddedJpeg {
  start: number;
  end: number;
  width: number;
  height: number;
}

/** Bagian awal RAW yang dibaca untuk tanggal & orientasi (tanpa membaca seluruh file). */
export const RAW_METADATA_BYTES = 2 * 1024 * 1024;

const MIN_SIDE = 16;
const MAX_SIDE = 20000;

function read16(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

/**
 * Semua JPEG lossy di dalam file, dari yang terbesar. Data sensor yang disimpan sebagai JPEG lossless
 * (CR2, DNG) dilewati karena browser tidak bisa membacanya.
 */
export function findEmbeddedJpegs(bytes: Uint8Array, maxCandidates = 48): EmbeddedJpeg[] {
  const found: EmbeddedJpeg[] = [];
  let i = 0;
  while (found.length < maxCandidates) {
    i = bytes.indexOf(0xd8, i + 1);
    if (i < 1 || i + 2 >= bytes.length) break;
    if (bytes[i - 1] !== 0xff || bytes[i + 1] !== 0xff) continue;
    const jpeg = parseJpegAt(bytes, i - 1);
    if (jpeg) {
      found.push(jpeg);
      i = jpeg.end - 1;
    }
  }
  return found.sort((a, b) => b.width * b.height - a.width * a.height);
}

function parseJpegAt(bytes: Uint8Array, start: number): EmbeddedJpeg | null {
  const len = bytes.length;
  let p = start + 2;
  let width = 0;
  let height = 0;
  let lossy = false;
  let hasTables = false;
  while (p + 4 <= len) {
    if (bytes[p] !== 0xff) return null;
    const marker = bytes[p + 1];
    if (marker === 0xff) {
      p += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9) return null;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      p += 2;
      continue;
    }
    const segLen = read16(bytes, p + 2);
    if (segLen < 2 || p + 2 + segLen > len) return null;
    if (marker === 0xdb || marker === 0xc4) hasTables = true;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (segLen < 8) return null;
      // Hanya baseline / extended / progressive (huffman) yang bisa dibaca browser.
      lossy = marker === 0xc0 || marker === 0xc1 || marker === 0xc2;
      height = read16(bytes, p + 5);
      width = read16(bytes, p + 7);
    }
    if (marker === 0xda) {
      if (!lossy || !hasTables || width < MIN_SIDE || height < MIN_SIDE || width > MAX_SIDE || height > MAX_SIDE) {
        return null;
      }
      const end = findEndOfImage(bytes, p + 2 + segLen);
      if (end === null) return null;
      // Data terlalu sedikit untuk ukuran gambarnya = bukan JPEG sungguhan (kebetulan byte mirip).
      if (end - start < (width * height) / 300) return null;
      return { start, end, width, height };
    }
    p += 2 + segLen;
  }
  return null;
}

function findEndOfImage(bytes: Uint8Array, from: number): number | null {
  const len = bytes.length;
  let q = from;
  while (q + 1 < len) {
    q = bytes.indexOf(0xff, q);
    if (q === -1 || q + 1 >= len) return null;
    const m = bytes[q + 1];
    if (m === 0xd9) return q + 2;
    if (m === 0x00 || (m >= 0xd0 && m <= 0xd7)) {
      q += 2;
    } else if (m === 0xff) {
      q += 1;
    } else if (m === 0xd8) {
      return null;
    } else {
      // Segmen di antara scan (JPEG progressive): DHT, SOS, DRI, ...
      if (q + 4 > len) return null;
      q += 2 + read16(bytes, q + 2);
    }
  }
  return null;
}

function indexOfAscii(bytes: Uint8Array, text: string, from: number, limit: number): number {
  const first = text.charCodeAt(0);
  const stop = Math.min(bytes.length - text.length, limit);
  for (let i = bytes.indexOf(first, from); i !== -1 && i <= stop; i = bytes.indexOf(first, i + 1)) {
    let match = true;
    for (let k = 1; k < text.length; k++) {
      if (bytes[i + k] !== text.charCodeAt(k)) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

function isCanonCr3(bytes: Uint8Array): boolean {
  return bytes.length > 12 && indexOfAscii(bytes, "ftyp", 4, 4) === 4 && indexOfAscii(bytes, "crx ", 8, 8) === 8;
}

/**
 * Tanggal & orientasi dari awal file RAW:
 * - TIFF di awal file (CR2, NEF, ARW, DNG, PEF, ORF, RW2);
 * - kotak CMT1/CMT2 (Canon CR3);
 * - cadangan: EXIF di JPEG bawaan (Fujifilm RAF).
 */
export function readRawMetadata(bytes: Uint8Array): ExifData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let result = emptyExif();
  if (bytes.length >= 8) result = readTiffExif(view, 0);

  if (isCanonCr3(bytes)) {
    for (const box of ["CMT1", "CMT2"]) {
      const at = indexOfAscii(bytes, box, 0, 1024 * 1024);
      if (at < 4) continue;
      const boxSize = view.getUint32(at - 4);
      result = mergeExif(result, readTiffExif(view, at + 4, at - 4 + boxSize));
    }
  }

  if (!rawExifDate(result) || !result.hasOrientationTag) {
    // JPEG bawaan yang membawa EXIF sendiri (misalnya RAF).
    for (let i = indexOfAscii(bytes, "Exif", 0, bytes.length); i !== -1; i = indexOfAscii(bytes, "Exif", i + 4, bytes.length)) {
      const soi = i - 6;
      if (soi >= 0 && bytes[soi] === 0xff && bytes[soi + 1] === 0xd8 && bytes[soi + 2] === 0xff && bytes[soi + 3] === 0xe1) {
        const slice = bytes.slice(soi, Math.min(bytes.length, soi + EXIF_READ_BYTES));
        result = mergeExif(result, readExif(slice.buffer));
        break;
      }
    }
  }
  return result;
}
