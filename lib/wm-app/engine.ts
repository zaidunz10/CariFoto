// Mesin ekspor Watermark Pro versi web. Urutannya sama dengan BatchProcessWorker di aplikasi:
// baca EXIF -> kelompokkan per jam & part -> siapkan folder Drive + sesi CariFoto -> per foto:
// perkecil, scan AI (kalau aktif), watermark, simpan ke folder komputer, unggah ke Drive ->
// catat hasil scan ke tabel photos -> simpan jumlah foto sesi.
import {
  AppApiError,
  fetchOwnedSessions,
  fetchSessionPhotoNames,
  insertPhotoRows,
  insertSession,
  isAppTokenError,
  restoreOwnedSession,
  scanVehiclePhoto,
  updateSessionPhotoTotal,
  type AppSession,
  type PhotoRow,
} from "./api";
import {
  countImagesInFolderTree,
  DriveApiError,
  getOrCreateFolder,
  listFolderFiles,
  uploadPhoto,
  type DriveFileEntry,
  type DriveFolder,
  type TokenProvider,
} from "./drive";
import {
  listExistingOutputs,
  openChildDir,
  openOutputDir,
  writeOutputFile,
  type OutputDir,
  type PhotoFolder,
  type SourcePhoto,
} from "./local-folder";
import { scanWithGemini } from "./gemini";
import type { GeminiKeyPool } from "./gemini-keys";
import { canvasToAiBase64, canvasToJpeg, drawWatermark } from "./render";
import { decodePhoto, readPhotoDate, SMALL_RAW_PREVIEW } from "./source";
import {
  buildAiSourceKey,
  buildBatchPlans,
  cpuSlots,
  formatExifDisplayDate,
  generateOutputFileName,
  isRawFileName,
  parseExifHourAndTime,
  resolveOutputNames,
  sessionFolderName,
  type AiTags,
  type BatchPlan,
} from "./rules";
import { activeRootFolder, activeSubFolders, EXPORT_JPEG_QUALITY, type WmSettings } from "./settings";

/** Upload ke Drive yang berjalan bersamaan (aplikasi HP memakai 15). */
const UPLOAD_SLOTS = 20;
/**
 * Scan AI bersamaan. Batas per menit dari Google (Mode Gratis) ditangani di scanWithGemini: key
 * didinginkan sebentar, bukan ditandai habis.
 */
const AI_SLOTS = 10;

function browserCpuSlots(): number {
  if (typeof navigator === "undefined") return cpuSlots(12);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return cpuSlots(navigator.hardwareConcurrency, memory);
}

/** Pembatas jumlah pekerjaan bersamaan di satu jalur (prosesor / AI / upload). */
class Semaphore {
  private active = 0;
  private waiting: Array<() => void> = [];
  constructor(private readonly size: number) {}

  async use<T>(run: () => Promise<T>): Promise<T> {
    if (this.active >= this.size) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await run();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

/** Foto tidak bisa dibaca: dicatat gagal, ekspor lanjut. */
class DecodeError extends Error {}

export interface ExportOptions {
  session: AppSession;
  settings: WmSettings;
  logo: ImageBitmap | null;
  fontFamily: string;
  folder: PhotoFolder;
  saveLocal: boolean;
  /** "2026-12-30", sudah dicek (tidak di masa depan). */
  huntingDate: string;
  location: string;
  useAi: boolean;
  credits: number;
  /** Mode Gratis: key Gemini milik fotografer (null = API Berbayar / kredit). */
  geminiPool: GeminiKeyPool | null;
  getDriveToken: TokenProvider;
  signal: AbortSignal;
  onProgress: (progress: ExportProgress) => void;
}

export interface ExportFailure {
  name: string;
  reason: string;
}

export interface ExportProgress {
  stage: "prepare" | "drive" | "photos" | "finish";
  message: string;
  total: number;
  /** Foto yang sudah selesai ditangani (berhasil, dilewati, atau gagal). */
  done: number;
  uploaded: number;
  alreadyOnDrive: number;
  failed: number;
  aiTagged: number;
  aiUntagged: number;
  creditsUsed: number;
  creditsLeft: number | null;
  batchIndex: number;
  totalBatches: number;
  currentFile: string;
}

export interface ExportResult extends ExportProgress {
  sessionId: number;
  driveLink: string;
  sessionFolder: string;
  failures: ExportFailure[];
  localSaveFailed: boolean;
  /** File RAW yang JPEG bawaannya kecil (hasil lebih kecil dari RAW aslinya). */
  rawSmallPreviews: number;
  aiStoppedNoCredits: boolean;
  /** Mode Gratis: semua API key Gemini kena batas kuota di tengah ekspor. */
  aiStoppedNoKeys: boolean;
  cancelled: boolean;
}

/** Ekspor berhenti total (login habis, Drive penuh, sesi tidak bisa dibuat, dll.). */
export class ExportStopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportStopError";
  }
}

class CancelledError extends Error {}

interface PlanContext {
  plan: BatchPlan<PreparedPhoto>;
  targetId: string;
  driveFiles: Map<string, DriveFileEntry>;
  localDir: OutputDir | null;
  localExisting: Map<string, () => Promise<File>>;
  outputNames: string[];
}

interface PreparedPhoto {
  photo: SourcePhoto;
  hourFolder: string;
  exifTime: string;
  displayDate: string;
  sourceKey: string;
  baseOutputName: string;
}

export async function runExport(options: ExportOptions): Promise<ExportResult> {
  const { settings, signal, session } = options;
  const progress: ExportProgress = {
    stage: "prepare",
    message: "Membaca tanggal foto...",
    total: options.folder.photos.length,
    done: 0,
    uploaded: 0,
    alreadyOnDrive: 0,
    failed: 0,
    aiTagged: 0,
    aiUntagged: 0,
    creditsUsed: 0,
    creditsLeft: null,
    batchIndex: 0,
    totalBatches: 0,
    currentFile: "",
  };
  const failures: ExportFailure[] = [];
  let localSaveFailed = false;
  let outOfCredits = false;
  let rawSmallPreviews = 0;
  let keysExhausted = false;
  let sessionId = 0;
  let driveLink = "";
  const folderName = sessionFolderName(options.huntingDate, options.location);
  const emit = (patch: Partial<ExportProgress> = {}) => {
    Object.assign(progress, patch);
    options.onProgress({ ...progress });
  };
  const result = (cancelled: boolean): ExportResult => ({
    ...progress,
    sessionId,
    driveLink,
    sessionFolder: folderName,
    failures,
    localSaveFailed,
    rawSmallPreviews,
    aiStoppedNoCredits: outOfCredits,
    aiStoppedNoKeys: keysExhausted,
    cancelled,
  });
  const token: TokenProvider = (rejected) => raceAbort(options.getDriveToken(rejected), signal);

  try {
    if (options.folder.photos.length === 0) throw new ExportStopError("Tidak ada foto (JPG, PNG, WEBP, atau RAW) di folder ini.");
    emit();

    // 1. Tanggal & jam tiap foto (EXIF), lalu dikelompokkan per jam dan per part.
    const prepared = await mapLimit(options.folder.photos, 12, signal, (photo) => preparePhoto(photo, settings.fileSuffix));
    const byHour = new Map<string, PreparedPhoto[]>();
    for (const item of prepared) {
      const list = byHour.get(item.hourFolder) ?? [];
      list.push(item);
      byHour.set(item.hourFolder, list);
    }
    const plans = buildBatchPlans(byHour, settings.maxPhotosPerFolder, settings.showPart, settings.startPartNumber);
    emit({ stage: "drive", message: "Menyiapkan folder Google Drive...", totalBatches: plans.length });

    // 2. Folder Drive: folder induk / sub folder / "2026-12-30 Lokasi" (sama dengan aplikasi).
    let parent: DriveFolder = await getOrCreateFolder(token, activeRootFolder(settings), null);
    for (const name of [...activeSubFolders(settings), folderName]) {
      parent = await getOrCreateFolder(token, name, parent.id);
    }
    const sessionFolder = parent;
    driveLink = sessionFolder.webViewLink;
    if (!driveLink) throw new ExportStopError("Link folder Google Drive kosong, sesi tidak bisa dibuat.");

    // 3. Sesi CariFoto untuk folder ini: pakai yang sudah ada, hidupkan lagi yang terhapus, atau buat baru.
    emit({ message: "Menyiapkan sesi CariFoto..." });
    sessionId = await resolveSession(options, driveLink);
    const freeMode = options.geminiPool !== null;
    const aiActive = options.useAi && (freeMode ? options.geminiPool!.hasAvailable() : options.credits > 0);
    const recordedNames = aiActive ? await fetchSessionPhotoNames(sessionId).catch(() => new Set<string>()) : new Set<string>();

    const outputRoot =
      options.saveLocal && options.folder.kind === "handle"
        ? await openOutputDir(options.folder, [...activeSubFolders(settings), folderName]).catch(() => {
            localSaveFailed = true;
            return null;
          })
        : null;

    // 4a. Siapkan semua folder jam / part di Drive (dan di komputer) lebih dulu, supaya foto bisa
    //     diproses terus-menerus tanpa jeda setiap ganti folder.
    const hourFolderIds = new Map<string, string>();
    const contexts: PlanContext[] = [];
    for (const plan of plans) {
      throwIfCancelled(signal);
      emit({ message: `Menyiapkan folder ${plan.watermarkPartName}...` });
      let hourId = hourFolderIds.get(plan.hourFolder);
      if (!hourId) {
        hourId = (await getOrCreateFolder(token, plan.hourFolder, sessionFolder.id)).id;
        hourFolderIds.set(plan.hourFolder, hourId);
      }
      const targetId = plan.partFolderName ? (await getOrCreateFolder(token, plan.partFolderName, hourId)).id : hourId;
      const driveFiles = await listFolderFiles(token, targetId);

      let localDir: OutputDir | null = null;
      let localExisting = new Map<string, () => Promise<File>>();
      if (outputRoot) {
        try {
          localDir = await openChildDir(outputRoot, plan.partFolderName ? [plan.hourFolder, plan.partFolderName] : [plan.hourFolder]);
          localExisting = await listExistingOutputs(localDir);
        } catch {
          localSaveFailed = true;
          localDir = null;
        }
      }

      // Nama sama tapi foto beda (kartu memori lain): diberi nama baru, seperti aplikasi.
      const existingNames = new Set<string>([...driveFiles.keys(), ...localExisting.keys()]);
      const index = new Map<string, string>();
      driveFiles.forEach((entry, name) => {
        if (entry.sourceKey) index.set(name, entry.sourceKey);
      });
      const outputNames = resolveOutputNames(
        plan.items.map((item) => item.baseOutputName),
        plan.items.map((item) => item.sourceKey),
        existingNames,
        index,
      );
      contexts.push({ plan, targetId, driveFiles, localDir, localExisting, outputNames });
    }

    // 4b. Semua foto mengalir bersamaan: proses gambar (dibatasi inti prosesor), scan AI, dan upload
    //     berjalan paralel di jalur masing-masing.
    const tasks = contexts.flatMap((ctx) => ctx.plan.items.map((item, i) => ({ ctx, item, outName: ctx.outputNames[i] })));
    const cpuCount = browserCpuSlots();
    const cpu = new Semaphore(cpuCount);
    const uploads = new Semaphore(UPLOAD_SLOTS);
    const aiLane = new Semaphore(AI_SLOTS);
    const pendingRows: PhotoRow[] = [];
    const flushRows = async (all: boolean) => {
      if (pendingRows.length === 0 || (!all && pendingRows.length < 50)) return;
      const batch = pendingRows.splice(0, pendingRows.length);
      await insertPhotoRows(batch).catch(() => 0);
    };

    const scanOne = async (image: string): Promise<AiTags | null> => {
      if (freeMode) {
        // Mode Gratis: key Gemini milik fotografer, tanpa kredit.
        if (!options.geminiPool!.hasAvailable()) return null;
        const tags = await scanWithGemini(image, options.geminiPool!, signal);
        if (!options.geminiPool!.hasAvailable()) keysExhausted = true;
        emit({ aiTagged: progress.aiTagged + (tags ? 1 : 0), aiUntagged: progress.aiUntagged + (tags ? 0 : 1) });
        return tags;
      }
      if (outOfCredits) return null;
      const scan = await scanVehiclePhoto(session, image);
      if (scan.outOfCredits) outOfCredits = true;
      emit({
        creditsLeft: scan.creditsLeft ?? progress.creditsLeft,
        aiTagged: progress.aiTagged + (scan.tags ? 1 : 0),
        aiUntagged: progress.aiUntagged + (scan.tags || scan.outOfCredits ? 0 : 1),
        creditsUsed: progress.creditsUsed + (scan.tags ? 1 : 0),
      });
      return scan.tags;
    };

    emit({ stage: "photos", message: "Memproses dan mengunggah foto" });
    try {
      await eachLimit(tasks, cpuCount + UPLOAD_SLOTS + 2, signal, async ({ ctx, item, outName }) => {
        emit({ currentFile: outName, batchIndex: ctx.plan.batchNumber, message: `Folder ${ctx.plan.watermarkPartName}` });
        try {
          if (ctx.driveFiles.has(outName)) {
            // Sudah ada di Drive: tidak diproses ulang (tidak memakai kredit lagi).
            emit({ alreadyOnDrive: progress.alreadyOnDrive + 1, done: progress.done + 1 });
            return;
          }
          const localFile = ctx.localExisting.get(outName);
          if (localFile) {
            // Sudah jadi di folder komputer tapi belum di Drive: langsung diunggah, seperti aplikasi.
            await uploads.use(async () => {
              throwIfCancelled(signal);
              await uploadPhoto(token, ctx.targetId, outName, await localFile(), item.sourceKey);
            });
            emit({ uploaded: progress.uploaded + 1, done: progress.done + 1 });
            return;
          }

          // Jalur prosesor: baca & perkecil, siapkan foto kecil untuk AI, watermark, simpan JPEG.
          let processed: { jpeg: Blob; aiImage: string | null };
          try {
            processed = await cpu.use(async () => {
              throwIfCancelled(signal);
              let decoded;
              try {
                decoded = await decodePhoto(await item.photo.getFile(), settings.resizePercent);
              } catch (error) {
                throw new DecodeError(
                  isRawFileName(item.photo.name)
                    ? error instanceof Error && error.message.startsWith("File RAW")
                      ? error.message
                      : "File RAW rusak atau tidak bisa dibaca."
                    : "File rusak atau formatnya tidak bisa dibaca browser.",
                );
              }
              if (decoded.rawPreviewLongSide !== null && decoded.rawPreviewLongSide < SMALL_RAW_PREVIEW) rawSmallPreviews++;
              const wantsAi = aiActive && (freeMode ? options.geminiPool!.hasAvailable() : !outOfCredits);
              const aiImage = wantsAi ? await canvasToAiBase64(decoded.canvas) : null;
              drawWatermark(
                decoded.canvas,
                settings,
                options.logo,
                { fileName: outName, partName: ctx.plan.watermarkPartName, exifDate: settings.showTimestamp ? item.displayDate : "" },
                options.fontFamily,
              );
              const jpeg = await canvasToJpeg(decoded.canvas, EXPORT_JPEG_QUALITY);
              releaseCanvas(decoded.canvas);
              return { jpeg, aiImage };
            });
          } catch (error) {
            if (!(error instanceof DecodeError)) throw error;
            failures.push({ name: item.photo.name, reason: error.message });
            emit({ failed: progress.failed + 1, done: progress.done + 1 });
            return;
          }

          // Simpan ke komputer, scan AI, dan upload berjalan bersamaan.
          const localWrite = ctx.localDir
            ? writeOutputFile(ctx.localDir, outName, processed.jpeg).catch(() => {
                localSaveFailed = true;
              })
            : Promise.resolve();
          const aiScan = processed.aiImage ? aiLane.use(() => scanOne(processed.aiImage!)) : Promise.resolve(null);
          const upload = uploads.use(async () => {
            throwIfCancelled(signal);
            return uploadPhoto(token, ctx.targetId, outName, processed.jpeg, item.sourceKey);
          });
          const [tags, driveFileId] = await Promise.all([aiScan, upload]);
          await localWrite;

          if (tags && !recordedNames.has(outName)) {
            recordedNames.add(outName);
            pendingRows.push({
              session_id: sessionId,
              drive_file_id: driveFileId,
              file_name: outName,
              exif_time: item.exifTime || null,
              bike_model: tags.bikeModel,
              plate_number: tags.plateNumber,
              bike_color: tags.bikeColor,
              jacket_color: tags.jacketColor,
            });
            await flushRows(false);
          }
          emit({ uploaded: progress.uploaded + 1, done: progress.done + 1 });
        } catch (error) {
          if (isFatal(error)) throw error;
          failures.push({ name: item.photo.name, reason: error instanceof Error ? error.message : "Gagal diproses." });
          emit({ failed: progress.failed + 1, done: progress.done + 1 });
        }
      });
    } finally {
      // Juga saat dihentikan / berhenti karena error: foto yang sudah masuk Drive tidak di-scan lagi
      // di ekspor berikutnya, jadi tag AI-nya harus tercatat sekarang.
      await flushRows(true);
    }

    // 5. Jumlah foto sesi (dihitung dari folder Drive, sama dengan aplikasi).
    emit({ stage: "finish", message: "Menyimpan jumlah foto sesi...", currentFile: "" });
    try {
      await updateSessionPhotoTotal(sessionId, await countImagesInFolderTree(token, sessionFolder.id));
    } catch {
      // Tidak menggagalkan ekspor.
    }
    emit({ message: "Selesai" });
    return result(false);
  } catch (error) {
    if (error instanceof CancelledError || signal.aborted) return result(true);
    if (isAppTokenError(error)) throw new ExportStopError("Login kedaluwarsa. Keluar, lalu login lagi, kemudian ekspor ulang folder ini.");
    if (error instanceof ExportStopError) throw error;
    if (error instanceof DriveApiError || error instanceof AppApiError) throw new ExportStopError(error.message);
    throw new ExportStopError(error instanceof Error ? error.message : "Ekspor berhenti karena kesalahan.");
  }
}

async function preparePhoto(photo: SourcePhoto, suffix: string): Promise<PreparedPhoto> {
  let raw: string | null = null;
  // Ukuran & waktu dari file saat ini (bukan dari daftar saat folder dipilih), untuk sidik foto.
  let size = photo.size;
  let lastModified = photo.lastModified;
  try {
    const file = await photo.getFile();
    size = file.size;
    lastModified = file.lastModified;
    raw = await readPhotoDate(file);
  } catch {
    raw = null;
  }
  const parsed = parseExifHourAndTime(raw, lastModified);
  return {
    photo,
    hourFolder: parsed.hourFolder,
    exifTime: parsed.exifTime,
    displayDate: formatExifDisplayDate(raw),
    sourceKey: buildAiSourceKey(size, parsed.exifTime),
    baseOutputName: generateOutputFileName(photo.name, suffix),
  };
}

async function resolveSession(options: ExportOptions, driveLink: string): Promise<number> {
  const { session, settings } = options;
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    throwIfCancelled(options.signal);
    try {
      const matches = (await fetchOwnedSessions(session))
        .filter((s) => s.drive_folder_id === driveLink)
        .sort((a, b) => a.id - b.id);
      const existing = [...matches].reverse().find((s) => !s.deleted_at) ?? matches[matches.length - 1];
      if (existing && (!existing.deleted_at || (await restoreOwnedSession(session, existing.id)))) {
        return existing.id;
      }
      return await insertSession({
        photographer_id: session.email,
        location: options.location.trim() || "Sesi Fotografer",
        session_date: options.huntingDate,
        drive_folder_id: driveLink,
        whatsapp_number: settings.whatsapp.trim(),
        instagram_link: settings.instagram.trim(),
        price_single: settings.priceSingle > 0 ? settings.priceSingle : 10000,
        min_qty_discount: settings.minQtyDiscount,
        price_discount: settings.priceDiscount,
      });
    } catch (error) {
      if (isAppTokenError(error)) throw error;
      lastError = error instanceof Error ? error.message : String(error);
      await sleep(2000 * (attempt + 1));
    }
  }
  throw new ExportStopError(
    `Sesi CariFoto belum bisa dibuat (${lastError || "server tidak menjawab"}). Belum ada foto yang diunggah, coba lagi.`,
  );
}

function isFatal(error: unknown): boolean {
  if (error instanceof CancelledError || isAppTokenError(error)) return true;
  return error instanceof DriveApiError && (error.status === 401 || error.message.includes("penuh"));
}

function releaseCanvas(canvas: { width: number; height: number }) {
  canvas.width = 0;
  canvas.height = 0;
}

function throwIfCancelled(signal: AbortSignal) {
  if (signal.aborted) throw new CancelledError("Dihentikan");
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new CancelledError("Dihentikan"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new CancelledError("Dihentikan"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

async function eachLimit<T>(
  items: T[],
  limit: number,
  signal: AbortSignal,
  run: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  let fatal: unknown = null;
  const worker = async () => {
    while (fatal === null && !signal.aborted && next < items.length) {
      const index = next++;
      try {
        await run(items[index], index);
      } catch (error) {
        fatal = error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (fatal !== null) throw fatal;
  throwIfCancelled(signal);
}

async function mapLimit<T, R>(items: T[], limit: number, signal: AbortSignal, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  await eachLimit(items, limit, signal, async (item, index) => {
    out[index] = await run(item);
  });
  return out;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
