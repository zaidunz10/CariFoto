// Aturan ekspor Watermark Pro versi web. Disalin dari aplikasi Android (BatchExecutionHelper,
// SessionFolderNaming, BitmapProcessor, AiGatewayHelper) supaya hasil dari komputer sama persis
// dengan hasil dari HP: nama file, folder jam, folder part, ukuran foto, dan teks tanggal.
// Tidak boleh memakai API browser di file ini: dites langsung dengan node (tests/helpers.test.ts).

export interface ParsedExifTime {
  /** "08.00 - 09.00" */
  hourFolder: string;
  /** "08:48:49" */
  exifTime: string;
}

export interface BatchPlan<T> {
  batchNumber: number;
  totalBatches: number;
  hourFolder: string;
  /** "part 1", atau null kalau Part dimatikan. */
  partFolderName: string | null;
  /** Teks part di watermark: "08.00 - 09.00 / part 1". */
  watermarkPartName: string;
  items: T[];
}

export interface AiTags {
  bikeModel: string | null;
  plateNumber: string | null;
  bikeColor: string | null;
  jacketColor: string | null;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function localTimeParts(ms: number): { hour: number; text: string } {
  const d = new Date(ms);
  return {
    hour: d.getHours(),
    text: `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`,
  };
}

/** Sama dengan BatchExecutionHelper.parseExifHourAndTime. */
export function parseExifHourAndTime(
  rawDate: string | null | undefined,
  lastModified: number,
  nowMs: number = Date.now(),
): ParsedExifTime {
  let hour: number | null = null;
  let extractedTime: string | null = null;

  if (rawDate && rawDate.trim()) {
    const timePart = (
      rawDate.includes(" ")
        ? rawDate.slice(rawDate.indexOf(" ") + 1)
        : rawDate.includes("T")
          ? rawDate.slice(rawDate.indexOf("T") + 1)
          : rawDate
    ).trim();
    if (timePart.includes(":")) {
      extractedTime = timePart;
      const hourText = timePart.slice(0, timePart.indexOf(":")).trim();
      hour = /^[+-]?\d+$/.test(hourText) ? Number(hourText) : null;
    }
  }

  const fallbackMs = lastModified > 0 ? lastModified : nowMs;
  if (hour === null || hour < 0 || hour > 23) hour = localTimeParts(fallbackMs).hour;
  const finalTime = extractedTime ?? localTimeParts(fallbackMs).text;

  return {
    hourFolder: `${pad2(hour)}.00 - ${pad2((hour + 1) % 24)}.00`,
    exifTime: finalTime,
  };
}

/** Sama dengan BatchExecutionHelper.buildBatchPlans: per jam, dipecah per "maks foto per part". */
export function buildBatchPlans<T>(
  groupedByHour: Map<string, T[]>,
  maxPhotosPerBatch: number,
  showPart: boolean,
  startFromPart: number,
): BatchPlan<T>[] {
  const chunkSize = Math.max(1, Math.floor(maxPhotosPerBatch));
  const startPart = Math.max(1, Math.floor(startFromPart));
  const plans: BatchPlan<T>[] = [];
  const hours = [...groupedByHour.keys()].sort(compareText);
  for (const hourFolder of hours) {
    const items = groupedByHour.get(hourFolder) ?? [];
    for (let idx = 0; idx * chunkSize < items.length; idx++) {
      const partFolderName = showPart ? `part ${startPart + idx}` : null;
      plans.push({
        batchNumber: plans.length + 1,
        totalBatches: 0,
        hourFolder,
        partFolderName,
        watermarkPartName: partFolderName ? `${hourFolder} / ${partFolderName}` : hourFolder,
        items: items.slice(idx * chunkSize, (idx + 1) * chunkSize),
      });
    }
  }
  return plans.map((plan) => ({ ...plan, totalBatches: plans.length }));
}

/** Urutan teks seperti String.compareTo di Kotlin (per kode karakter). */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Urutan foto di folder: nama huruf kecil, sama dengan sortedBy { it.name.lowercase() }. */
export function sortByFileName<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => compareText(a.name.toLowerCase(), b.name.toLowerCase()));
}

/** Foto biasa yang dibaca langsung oleh browser (sama dengan aplikasi). */
export const IMAGE_FILE_REGEX = /\.(jpg|jpeg|png|webp)$/i;

/** File RAW kamera yang diubah ke JPG (memakai JPEG bawaan di dalam file RAW). */
export const RAW_FILE_REGEX = /\.(cr2|cr3|nef|nrw|arw|srf|sr2|raf|dng|orf|rw2|pef|srw|3fr|iiq|erf)$/i;

export function isRawFileName(name: string): boolean {
  return RAW_FILE_REGEX.test(name);
}

export function isSupportedPhotoName(name: string): boolean {
  return IMAGE_FILE_REGEX.test(name) || RAW_FILE_REGEX.test(name);
}

/**
 * Foto yang diekspor dari satu folder. Kamera yang memotret RAW+JPG menyimpan dua file per jepretan
 * (IMG_0001.CR2 dan IMG_0001.JPG): RAW-nya dilewati supaya fotonya tidak dobel.
 */
export function selectSourcePhotos<T extends { name: string }>(files: T[]): { photos: T[]; rawTwinsSkipped: number } {
  const jpegBases = new Set(
    files.filter((f) => IMAGE_FILE_REGEX.test(f.name)).map((f) => fileBaseName(f.name).toLowerCase()),
  );
  const photos = files.filter(
    (f) => IMAGE_FILE_REGEX.test(f.name) || (RAW_FILE_REGEX.test(f.name) && !jpegBases.has(fileBaseName(f.name).toLowerCase())),
  );
  const rawTwinsSkipped = files.filter((f) => RAW_FILE_REGEX.test(f.name)).length - photos.filter((f) => RAW_FILE_REGEX.test(f.name)).length;
  return { photos: sortByFileName(photos), rawTwinsSkipped };
}

/** "IMG_0001.jpg" + "ZLF" -> "IMG_0001_ZLF.jpg". File RAW selalu menjadi .jpg. */
export function generateOutputFileName(originalName: string | null | undefined, suffix: string): string {
  const name = originalName && originalName.trim() ? originalName : "image.jpg";
  const dot = name.lastIndexOf(".");
  if (dot !== -1) {
    const base = name.slice(0, dot);
    const ext = RAW_FILE_REGEX.test(name) ? ".jpg" : name.slice(dot);
    return suffix.trim() ? `${base}_${suffix}${ext}` : base + ext;
  }
  return suffix.trim() ? `${name}_${suffix}` : name;
}

/** "IMG_0001.jpg" + 2 -> "IMG_0001_2.jpg". */
export function numberedName(base: string, n: number): string {
  const dot = base.lastIndexOf(".");
  return dot > 0 ? `${base.slice(0, dot)}_${n}${base.slice(dot)}` : `${base}_${n}`;
}

/** Sidik foto sumber: ukuran file + waktu EXIF (tetap sama walau foto disalin ulang dari kartu). */
export function buildAiSourceKey(fileSize: number, exifTime: string | null | undefined): string {
  return `${fileSize}|${(exifTime ?? "").trim()}`;
}

/**
 * Sama dengan BatchExecutionHelper.resolveOutputNames. Kamera mengulang nama (IMG_0001 dst.),
 * jadi nama yang sudah ada belum tentu foto yang sama:
 * - nama belum dipakai: dipakai;
 * - nama sudah ada dan sidiknya sama, atau sudah ada tanpa catatan sidik: foto yang sama (dilewati);
 * - nama sudah ada dengan sidik lain: foto lain, diberi nama "IMG_0001_2.jpg", "_3", dst.
 */
export function resolveOutputNames(
  baseNames: string[],
  sourceKeys: string[],
  existingNames: Set<string>,
  index: Map<string, string>,
): string[] {
  const taken = new Map<string, string>();
  return baseNames.map((base, i) => {
    const key = sourceKeys[i];
    let n = 1;
    let candidate = base;
    for (;;) {
      const usedInBatch = taken.get(candidate);
      const recorded = index.get(candidate);
      const free = usedInBatch === undefined && !existingNames.has(candidate) && recorded === undefined;
      const samePhoto =
        usedInBatch === undefined &&
        (recorded === key || (recorded === undefined && existingNames.has(candidate)));
      if (free || samePhoto) break;
      n++;
      candidate = numberedName(base, n);
    }
    taken.set(candidate, key);
    return candidate;
  });
}

/** Tanggal hari ini di zona waktu komputer, "2026-12-30". */
export function localDateString(ms: number = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "2026-12-07" -> tanggal valid, selain itu null (termasuk tanggal di masa depan). */
export function parseHuntingDate(raw: string | null | undefined, today: string = localDateString()): string | null {
  const value = (raw ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return value > today ? null : value;
}

const INVALID_FOLDER_CHARS = /[\\/:*?"<>|\p{Cc}]/gu;

/** "2026-12-07" + " Ciwidey / Lembang " -> "2026-12-07 Ciwidey Lembang" (maks 80 karakter). */
export function sessionFolderName(date: string, location: string): string {
  const clean = location
    .replace(INVALID_FOLDER_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .trim();
  const name = clean ? `${date} ${clean}` : date;
  return name.slice(0, 80).trimEnd();
}

/**
 * Foto yang diproses bersamaan saat ekspor: sebanyak inti prosesor, 12 sampai 20. Foto 24 MP butuh
 * ±200 MB memori selama diproses, jadi kalau browser melaporkan RAM di bawah 8 GB (Chrome/Edge,
 * angkanya maksimal 8) jumlahnya diturunkan supaya tab tidak kehabisan memori.
 */
export function cpuSlots(cores: number, deviceMemoryGb?: number): number {
  const byCores = Math.min(20, Math.max(12, cores || 12));
  if (deviceMemoryGb && deviceMemoryGb < 8) return Math.min(byCores, Math.max(2, Math.floor(deviceMemoryGb * 1.5)));
  return byCores;
}

export interface ExportSize {
  width: number;
  height: number;
}

/**
 * Ukuran hasil ekspor, sama dengan BitmapProcessor: foto dibaca dengan inSampleSize (kelipatan 2,
 * tidak lebih kecil dari max(sisi terpanjang x persen, 1600)), lalu hasil bacaan itu diperkecil lagi
 * sebesar persen. Contoh 6000x4000 dengan 30% -> dibaca 3000x2000 -> hasil 900x600.
 * Angka float dihitung seperti Float di Kotlin (Math.fround).
 */
export function computeExportSize(width: number, height: number, resizePercent: number): ExportSize {
  if (width <= 0 || height <= 0) return { width: Math.max(1, width), height: Math.max(1, height) };
  const factor = Math.fround(resizePercent / 100);
  const sampleFactor = Math.min(1, Math.max(Math.fround(0.1), factor));
  const maxDim = Math.max(width, height);
  const targetMax = Math.max(1600, Math.floor(Math.fround(maxDim * sampleFactor)));
  let sample = 1;
  while (
    (Math.floor(width / (sample * 2)) >= targetMax || Math.floor(height / (sample * 2)) >= targetMax) &&
    sample < 16
  ) {
    sample *= 2;
  }
  const sampledW = Math.ceil(width / sample);
  const sampledH = Math.ceil(height / sample);
  if (factor >= 1) return { width: sampledW, height: sampledH };
  return {
    width: Math.max(1, Math.floor(Math.fround(sampledW * factor))),
    height: Math.max(1, Math.floor(Math.fround(sampledH * factor))),
  };
}

/** Ukuran foto yang dikirim ke scan AI: sisi terpanjang maks 1024 px. */
export function computeScaledDimensions(width: number, height: number, maxDimensionPx = 1024): ExportSize {
  if (width <= 0 || height <= 0 || maxDimensionPx <= 0) {
    return { width: Math.max(1, width), height: Math.max(1, height) };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimensionPx) return { width, height };
  const scale = Math.fround(maxDimensionPx / longest);
  return {
    width: Math.max(1, Math.floor(Math.fround(width * scale))),
    height: Math.max(1, Math.floor(Math.fround(height * scale))),
  };
}

const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/** "2026:12:30 08:48:49" -> "Rabu, 30 Desember 2026  08:48" (dua spasi, sama dengan aplikasi). */
export function formatExifDisplayDate(rawExifDate: string | null | undefined): string {
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec((rawExifDate ?? "").trim());
  if (!match) return "";
  const [y, mo, d, h, mi, s] = match.slice(1).map(Number);
  if (h > 23 || mi > 59 || s > 59) return "";
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return "";
  return `${DAY_NAMES[date.getUTCDay()]}, ${d} ${MONTH_NAMES[mo - 1]} ${y}  ${pad2(h)}:${pad2(mi)}`;
}

/** Nama file tanpa ekstensi, seperti substringBeforeLast('.'). */
export function fileBaseName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? fileName : fileName.slice(0, dot);
}

export function hasAnyAiTag(tags: AiTags | null | undefined): boolean {
  if (!tags) return false;
  return Boolean(tags.bikeModel || tags.plateNumber || tags.bikeColor || tags.jacketColor);
}

/** Isi jawaban AI dari respons OpenRouter (choices[0].message.content). */
export function extractOpenRouterContent(responseBody: string): string | null {
  if (!responseBody.trim()) return null;
  try {
    const content = JSON.parse(responseBody)?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content : null;
  } catch {
    return null;
  }
}

function extractJsonSlice(rawText: string): string | null {
  let clean = rawText.trim();
  const fence = /^```(?:json)?/i.exec(clean);
  if (fence) {
    const newline = clean.indexOf("\n");
    clean = (newline === -1 ? clean.slice(fence[0].length) : clean.slice(newline + 1)).trim();
    const closing = clean.lastIndexOf("```");
    if (closing !== -1) clean = clean.slice(0, closing).trim();
  }
  if (clean.startsWith("{") || clean.startsWith("[")) return clean;
  const starts = [clean.indexOf("{"), clean.indexOf("[")].filter((i) => i >= 0);
  if (starts.length === 0) return null;
  const start = Math.min(...starts);
  const end = clean.lastIndexOf(clean[start] === "[" ? "]" : "}");
  return end > start ? clean.slice(start, end + 1).trim() : null;
}

function cleanTag(value: unknown): string | null {
  if (value === null || value === undefined || typeof value === "object") return null;
  const text = String(value).trim();
  return !text || text.toLowerCase() === "null" ? null : text;
}

/** Sama dengan AiGatewayHelper.parseAiMetadataJson: objek {} atau array [{}]. */
export function parseAiTags(rawText: string): AiTags | null {
  if (!rawText.trim()) return null;
  const slice = extractJsonSlice(rawText);
  if (!slice) return null;
  try {
    const parsed = JSON.parse(slice);
    const obj = Array.isArray(parsed)
      ? parsed.find((item) => item && typeof item === "object" && !Array.isArray(item))
      : parsed && typeof parsed === "object"
        ? parsed
        : null;
    if (!obj) return null;
    const tags: AiTags = {
      plateNumber: cleanTag(obj.plate_number),
      bikeModel: cleanTag(obj.bike_model),
      bikeColor: cleanTag(obj.bike_color),
      jacketColor: cleanTag(obj.jacket_color),
    };
    return hasAnyAiTag(tags) ? tags : null;
  } catch {
    return null;
  }
}

/** Instruksi scan yang sama dengan aplikasi (GeminiPhotoAnalyzer.buildVehicleAnalysisPrompt). */
function vehicleScanPrompt(header: string): string {
  return [
    "You are an expert AI vehicle and license plate analyst for Indonesian automotive events.",
    "Analyze this single photo of a vehicle/motorcycle.",
    "Achieve maximum precision (>90% accuracy) by examining body shape, headlamps, badges, and text carefully.",
    "",
    header,
    "1. plate_number: Read Indonesian vehicle license plate characters with high precision. Format strictly as [Region Code][Space][Numbers][Space][Series Letters] (e.g. 'D 6420 ZDO', 'B 1234 XYZ'). If digits or letters are blurry or unreadable, return null. Do NOT guess.",
    "2. bike_model: Identify the correct vehicle model name as a simple, general parent name (e.g. 'Beat', 'Vario', 'Scoopy', 'PCX', 'ADV', 'Nmax', 'Aerox', 'Xmax', 'Mio', 'Vespa', 'Ninja', 'CBR', 'R15', 'Satria', 'Xenia', 'Avanza', 'Harley-Davidson'). Do NOT include sub-trims (e.g. no 'Beat Street' -> use 'Beat').",
    "3. bike_color: Dominant vehicle body color chosen strictly from: [Hitam, Putih, Abu-abu, Merah, Biru, Hijau, Kuning, Oranye, Ungu, Pink].",
    "4. jacket_color: Dominant color of the rider's jacket chosen strictly from: [Hitam, Putih, Abu-abu, Merah, Biru, Hijau, Kuning, Oranye, Ungu, Pink] or null if rider is absent.",
  ].join("\n");
}

/** Mode berbayar (kredit, lewat server openrouter-scan). */
export const VEHICLE_SCAN_PROMPT = vehicleScanPrompt("Extract JSON object with properties:");

/** Mode gratis (API key Gemini milik fotografer). */
export const VEHICLE_SCAN_PROMPT_GEMINI = vehicleScanPrompt("Extract:");

/** Folder Drive "https://drive.google.com/drive/folders/<id>" -> id. */
export function driveFolderIdFromLink(link: string | null | undefined): string | null {
  const match = /folders\/([a-zA-Z0-9_-]+)/.exec(link ?? "");
  return match ? match[1] : null;
}

/** Teks kueri Drive: escape \ dan ' (sama dengan DriveQueryHelper). */
export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
