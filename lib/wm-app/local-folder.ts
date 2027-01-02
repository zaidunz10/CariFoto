// Folder foto di komputer. Chrome/Edge: File System Access API (bisa membaca dan menyimpan hasil
// ke folder yang sama, seperti aplikasi HP). Browser lain: pilih folder lewat <input> (hanya baca).
import { idbGet, idbPut } from "./idb";
import { IMAGE_FILE_REGEX, isRawFileName, isSupportedPhotoName, selectSourcePhotos } from "./rules";

const LAST_FOLDER_KEY = "lastPhotoFolder";

export interface SourcePhoto {
  name: string;
  size: number;
  lastModified: number;
  getFile: () => Promise<File>;
}

export interface DirectoryHandle {
  kind: "directory";
  name: string;
  values: () => AsyncIterable<DirectoryHandle | FileEntryHandle>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<DirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileEntryHandle>;
  queryPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

interface FileEntryHandle {
  kind: "file";
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void>; abort?: () => Promise<void> }>;
}

interface FolderCounts {
  /** Jumlah file RAW yang ikut diekspor (diubah ke JPG). */
  rawCount: number;
  /** File RAW yang dilewati karena ada JPG bernama sama (kamera RAW+JPG). */
  rawTwinsSkipped: number;
}

export type PhotoFolder =
  | ({ kind: "handle"; name: string; handle: DirectoryHandle; photos: SourcePhoto[] } & FolderCounts)
  | ({ kind: "files"; name: string; photos: SourcePhoto[] } & FolderCounts);

function withCounts(all: SourcePhoto[]): { photos: SourcePhoto[] } & FolderCounts {
  const { photos, rawTwinsSkipped } = selectSourcePhotos(all);
  return { photos, rawTwinsSkipped, rawCount: photos.filter((p) => isRawFileName(p.name)).length };
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: "read" | "readwrite"; id?: string }) => Promise<DirectoryHandle>;
};

/** Browser bisa menyimpan hasil ke folder komputer (Chrome/Edge di komputer). */
export function canWriteToFolder(): boolean {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

export class FolderPickCancelled extends Error {}

/** Membuka pemilih folder (Chrome/Edge). Melempar FolderPickCancelled kalau dibatalkan. */
export async function pickPhotoFolder(): Promise<PhotoFolder> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) throw new Error("Browser ini belum bisa memilih folder. Pakai Chrome atau Edge di komputer.");
  let handle: DirectoryHandle;
  try {
    handle = await picker.call(window, { mode: "readwrite", id: "wmpro-photos" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new FolderPickCancelled();
    throw new Error("Folder tidak bisa dibuka. Pilih folder lain, atau izinkan akses folder di browser.");
  }
  // Diingat supaya setelah halaman dimuat ulang tidak perlu mencari folder lagi.
  await idbPut(LAST_FOLDER_KEY, handle).catch(() => undefined);
  return { kind: "handle", name: handle.name, handle, ...withCounts(await listPhotos(handle)) };
}

/** Folder foto terakhir yang dipilih di browser ini (Chrome/Edge), tanpa membukanya. */
export async function loadLastPhotoFolder(): Promise<{ name: string; handle: DirectoryHandle } | null> {
  if (!canWriteToFolder()) return null;
  const handle = await idbGet<DirectoryHandle>(LAST_FOLDER_KEY);
  return handle && handle.kind === "directory" ? { name: handle.name, handle } : null;
}

/**
 * Buka lagi folder terakhir. `askPermission` = boleh memunculkan permintaan izin browser (harus dari
 * klik). Tanpa izin: null (tampilkan tombol "Buka lagi").
 */
export async function reopenPhotoFolder(
  handle: DirectoryHandle,
  askPermission: boolean,
): Promise<PhotoFolder | null> {
  const options = { mode: "readwrite" as const };
  let state = await handle.queryPermission?.(options).catch(() => "denied" as PermissionState);
  if (state !== "granted" && askPermission) {
    state = await handle.requestPermission?.(options).catch(() => "denied" as PermissionState);
  }
  if (state !== "granted") return null;
  try {
    return { kind: "handle", name: handle.name, handle, ...withCounts(await listPhotos(handle)) };
  } catch {
    throw new Error("Folder terakhir tidak bisa dibuka lagi (mungkin sudah dipindah atau dihapus). Pilih folder lagi.");
  }
}

async function listPhotos(handle: DirectoryHandle): Promise<SourcePhoto[]> {
  const photos: SourcePhoto[] = [];
  // Hanya isi langsung folder (tidak masuk subfolder), sama dengan aplikasi.
  for await (const entry of handle.values()) {
    if (entry.kind !== "file" || !isSupportedPhotoName(entry.name)) continue;
    const file = await entry.getFile();
    photos.push({
      name: entry.name,
      size: file.size,
      lastModified: file.lastModified,
      getFile: () => entry.getFile(),
    });
  }
  return photos;
}

/** Dari <input type="file" webkitdirectory>: hanya foto yang langsung di dalam folder terpilih. */
export function photoFolderFromFileList(list: FileList | null): PhotoFolder | null {
  const files = Array.from(list ?? []);
  if (files.length === 0) return null;
  const top = files.filter((file) => {
    const parts = (file.webkitRelativePath || file.name).split("/");
    return parts.length <= 2 && isSupportedPhotoName(file.name);
  });
  const folderName = (files[0].webkitRelativePath || "").split("/")[0] || "Folder";
  const photos = top.map((file) => ({
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    getFile: async () => file,
  }));
  return { kind: "files", name: folderName, ...withCounts(photos) };
}

/** Memastikan izin tulis masih ada (Chrome bisa mencabutnya setelah tab lama tidak dipakai). */
export async function ensureWritePermission(folder: PhotoFolder): Promise<boolean> {
  if (folder.kind !== "handle") return false;
  const options = { mode: "readwrite" as const };
  if ((await folder.handle.queryPermission?.(options)) === "granted") return true;
  return (await folder.handle.requestPermission?.(options)) === "granted";
}

export interface OutputDir {
  handle: DirectoryHandle;
}

/** Membuat (atau membuka) subfolder berurutan di dalam folder foto. */
export async function openOutputDir(folder: PhotoFolder, names: string[]): Promise<OutputDir | null> {
  if (folder.kind !== "handle") return null;
  let dir = folder.handle;
  for (const name of names) dir = await dir.getDirectoryHandle(name, { create: true });
  return { handle: dir };
}

export async function openChildDir(parent: OutputDir, names: string[]): Promise<OutputDir> {
  let dir = parent.handle;
  for (const name of names) dir = await dir.getDirectoryHandle(name, { create: true });
  return { handle: dir };
}

/** File yang sudah ada (ukuran > 0) di folder hasil: nama -> getter file. */
export async function listExistingOutputs(dir: OutputDir): Promise<Map<string, () => Promise<File>>> {
  const result = new Map<string, () => Promise<File>>();
  for await (const entry of dir.handle.values()) {
    if (entry.kind !== "file" || !IMAGE_FILE_REGEX.test(entry.name)) continue;
    const file = await entry.getFile();
    if (file.size > 0) result.set(entry.name, () => entry.getFile());
  }
  return result;
}

export async function writeOutputFile(dir: OutputDir, name: string, blob: Blob): Promise<void> {
  const fileHandle = await dir.handle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}
