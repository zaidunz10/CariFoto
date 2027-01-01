// Pembaca EXIF kecil: hanya Orientation dan tanggal foto, yang dipakai aplikasi
// (DateTimeOriginal, lalu DateTimeDigitized, lalu DateTime). Tanpa pustaka tambahan.
// Bisa membaca JPEG (segmen APP1) dan struktur TIFF di dalam file RAW (lihat raw.ts).
// Tidak memakai API browser, jadi bisa dites dengan node.

export interface ExifData {
  orientation: number;
  /** Ada tag Orientation di file (bukan sekadar nilai bawaan 1). */
  hasOrientationTag: boolean;
  dateTimeOriginal: string | null;
  dateTimeDigitized: string | null;
  dateTime: string | null;
}

export function emptyExif(): ExifData {
  return { orientation: 1, hasOrientationTag: false, dateTimeOriginal: null, dateTimeDigitized: null, dateTime: null };
}

const TAG_ORIENTATION = 0x0112;
const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;

/** TIFF biasa = 42; Olympus ORF = "RO"/"RS"; Panasonic RW2 = 0x55. */
const TIFF_MAGICS = new Set([42, 0x4f52, 0x5352, 0x55]);

/** Cukup membaca bagian awal file: segmen EXIF (APP1) maksimal 64 KB dan letaknya di depan. */
export const EXIF_READ_BYTES = 256 * 1024;

/** Tanggal mentah foto, urutan sama dengan aplikasi: Original, Digitized, lalu DateTime. */
export function rawExifDate(data: ExifData): string | null {
  return data.dateTimeOriginal ?? data.dateTimeDigitized ?? data.dateTime;
}

/** Gabungkan: nilai yang sudah ada di `base` tidak ditimpa. */
export function mergeExif(base: ExifData, extra: ExifData): ExifData {
  return {
    orientation: base.hasOrientationTag ? base.orientation : extra.orientation,
    hasOrientationTag: base.hasOrientationTag || extra.hasOrientationTag,
    dateTimeOriginal: base.dateTimeOriginal ?? extra.dateTimeOriginal,
    dateTimeDigitized: base.dateTimeDigitized ?? extra.dateTimeDigitized,
    dateTime: base.dateTime ?? extra.dateTime,
  };
}

/** EXIF dari awal file JPEG. */
export function readExif(buffer: ArrayBuffer): ExifData {
  try {
    return parseJpeg(new DataView(buffer));
  } catch {
    return emptyExif();
  }
}

/** EXIF dari struktur TIFF yang mulai di `tiffStart` (dipakai untuk RAW). */
export function readTiffExif(view: DataView, tiffStart: number, end: number = view.byteLength): ExifData {
  try {
    return parseTiff(view, tiffStart, Math.min(end, view.byteLength));
  } catch {
    return emptyExif();
  }
}

function parseJpeg(view: DataView): ExifData {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return emptyExif();
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return emptyExif();
    const marker = view.getUint8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    // Start of scan / end of image: tidak ada EXIF setelah ini.
    if (marker === 0xda || marker === 0xd9) return emptyExif();
    const length = view.getUint16(offset + 2);
    if (length < 2) return emptyExif();
    const segmentStart = offset + 4;
    const segmentEnd = offset + 2 + length;
    if (marker === 0xe1 && segmentEnd <= view.byteLength && isExifHeader(view, segmentStart)) {
      return parseTiff(view, segmentStart + 6, segmentEnd);
    }
    offset = segmentEnd;
  }
  return emptyExif();
}

function isExifHeader(view: DataView, start: number): boolean {
  if (start + 6 > view.byteLength) return false;
  // "Exif\0\0"
  return (
    view.getUint8(start) === 0x45 &&
    view.getUint8(start + 1) === 0x78 &&
    view.getUint8(start + 2) === 0x69 &&
    view.getUint8(start + 3) === 0x66 &&
    view.getUint8(start + 4) === 0 &&
    view.getUint8(start + 5) === 0
  );
}

function parseTiff(view: DataView, tiffStart: number, end: number): ExifData {
  const result = emptyExif();
  if (tiffStart < 0 || tiffStart + 8 > end) return result;
  const order = view.getUint16(tiffStart);
  if (order !== 0x4949 && order !== 0x4d4d) return result;
  const little = order === 0x4949;
  if (!TIFF_MAGICS.has(view.getUint16(tiffStart + 2, little))) return result;

  const visited = new Set<number>();
  const pending = [view.getUint32(tiffStart + 4, little)];
  // Tag dicari di setiap IFD (RAW Canon CR3 menaruh tag Exif langsung di IFD pertama).
  while (pending.length > 0 && visited.size < 8) {
    const ifdOffset = pending.shift()!;
    if (visited.has(ifdOffset)) continue;
    visited.add(ifdOffset);
    readIfd(view, tiffStart, end, ifdOffset, little, (tag, type, count, valueOffset) => {
      if (tag === TAG_ORIENTATION && type === 3) {
        const value = view.getUint16(valueOffset, little);
        if (value >= 1 && value <= 8 && !result.hasOrientationTag) {
          result.orientation = value;
          result.hasOrientationTag = true;
        }
      } else if (tag === TAG_DATETIME) {
        result.dateTime ??= readAscii(view, tiffStart, end, type, count, valueOffset, little);
      } else if (tag === TAG_DATETIME_ORIGINAL) {
        result.dateTimeOriginal ??= readAscii(view, tiffStart, end, type, count, valueOffset, little);
      } else if (tag === TAG_DATETIME_DIGITIZED) {
        result.dateTimeDigitized ??= readAscii(view, tiffStart, end, type, count, valueOffset, little);
      } else if (tag === TAG_EXIF_IFD && (type === 4 || type === 13)) {
        pending.push(view.getUint32(valueOffset, little));
      }
    });
  }
  return result;
}

function readIfd(
  view: DataView,
  tiffStart: number,
  end: number,
  ifdOffset: number,
  little: boolean,
  onEntry: (tag: number, type: number, count: number, valueOffset: number) => void,
) {
  const start = tiffStart + ifdOffset;
  if (ifdOffset < 8 || start + 2 > end) return;
  const entries = view.getUint16(start, little);
  for (let i = 0; i < entries && i < 1000; i++) {
    const entry = start + 2 + i * 12;
    if (entry + 12 > end) return;
    onEntry(view.getUint16(entry, little), view.getUint16(entry + 2, little), view.getUint32(entry + 4, little), entry + 8);
  }
}

function readAscii(
  view: DataView,
  tiffStart: number,
  end: number,
  type: number,
  count: number,
  valueOffset: number,
  little: boolean,
): string | null {
  if (type !== 2 || count === 0 || count > 256) return null;
  const dataStart = count <= 4 ? valueOffset : tiffStart + view.getUint32(valueOffset, little);
  if (dataStart + count > end) return null;
  let text = "";
  for (let i = 0; i < count; i++) {
    const code = view.getUint8(dataStart + i);
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text.length > 0 ? text : null;
}
