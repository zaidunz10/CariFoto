// Google Drive lewat REST API langsung dari browser, memakai token akses fotografer.
// Sama dengan GoogleDriveRepository di aplikasi: folder dibuat "siapa saja yang punya link bisa melihat",
// supaya foto bisa tampil di CariFoto.
import { escapeDriveQueryValue } from "./rules";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";

/** Nama properti di file Drive untuk sidik foto sumber (ukuran|waktu EXIF). */
export const SOURCE_KEY_PROPERTY = "wmproSource";

/**
 * Memberi token akses Drive. `rejectedToken` = token yang baru saja ditolak Drive (401):
 * pemberi token meminta izin baru hanya kalau token itu masih token yang sedang dipakai.
 */
export type TokenProvider = (rejectedToken?: string) => Promise<string>;

export class DriveApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "DriveApiError";
  }
}

export interface DriveFolder {
  id: string;
  webViewLink: string;
}

export interface DriveFileEntry {
  id: string;
  sourceKey: string | null;
}

async function driveRequest<T>(
  getToken: TokenProvider,
  url: string,
  init: RequestInit = {},
  timeoutMs = 60_000,
): Promise<T> {
  let rejectedToken: string | undefined;
  for (let attempt = 1; ; attempt++) {
    const token = await getToken(rejectedToken);
    rejectedToken = undefined;
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      if (attempt >= 4) throw new DriveApiError("Tidak tersambung ke Google Drive.", 0);
      await sleep(1000 * attempt);
      continue;
    }
    if (response.ok) {
      return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
    }
    if (response.status === 401) rejectedToken = token;
    const retryable = response.status === 401 || response.status === 403 || response.status === 429 || response.status >= 500;
    if (!retryable || attempt >= 4) {
      const detail = await response.text().catch(() => "");
      throw new DriveApiError(describeDriveError(response.status, detail), response.status);
    }
    if (response.status !== 401) await sleep(1200 * attempt + Math.random() * 700);
  }
}

function describeDriveError(status: number, detail: string): string {
  if (status === 401) return "Izin Google Drive habis. Klik perpanjang izin lalu lanjutkan.";
  if (status === 403 && detail.includes("storageQuotaExceeded")) return "Penyimpanan Google Drive penuh.";
  if (status === 403) return "Google Drive menolak permintaan (403). Coba lagi beberapa saat lagi.";
  if (status === 404) return "Folder Google Drive tidak ditemukan.";
  return `Google Drive menolak permintaan (kode ${status}).`;
}

function folderQuery(name: string, parentId: string | null): string {
  const parent = parentId ? `'${escapeDriveQueryValue(parentId)}' in parents` : "'root' in parents";
  return `mimeType='${FOLDER_MIME}' and trashed=false and name='${escapeDriveQueryValue(name.trim())}' and ${parent}`;
}

const publicFolders = new Set<string>();

async function ensurePublicRead(getToken: TokenProvider, folderId: string, checkExisting: boolean) {
  if (!folderId || publicFolders.has(folderId)) return;
  try {
    if (checkExisting) {
      const data = await driveRequest<{ permissions?: Array<{ type?: string; role?: string }> }>(
        getToken,
        `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?fields=permissions(id,type,role)`,
      );
      const isPublic = (data.permissions ?? []).some(
        (p) => p.type === "anyone" && ["reader", "commenter", "writer", "organizer", "fileOrganizer"].includes(p.role ?? ""),
      );
      if (isPublic) {
        publicFolders.add(folderId);
        return;
      }
    }
    await driveRequest(getToken, `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "anyone", role: "reader" }),
    });
    publicFolders.add(folderId);
  } catch {
    // Sama dengan aplikasi: gagal membuka akses tidak menghentikan ekspor.
  }
}

async function findFolderId(getToken: TokenProvider, name: string, parentId: string | null): Promise<string | null> {
  const params = new URLSearchParams({
    q: folderQuery(name, parentId),
    spaces: "drive",
    fields: "files(id,name,createdTime)",
  });
  const data = await driveRequest<{ files?: Array<{ id: string; createdTime?: string }> }>(
    getToken,
    `${DRIVE_API}/files?${params}`,
  );
  const files = data.files ?? [];
  if (files.length === 0) return null;
  // Ada beberapa folder bernama sama: pakai yang paling awal dibuat (sama dengan aplikasi).
  return [...files].sort((a, b) => (a.createdTime ?? "￿").localeCompare(b.createdTime ?? "￿"))[0].id;
}

async function createFolder(getToken: TokenProvider, name: string, parentId: string | null): Promise<DriveFolder> {
  const created = await driveRequest<{ id: string; webViewLink?: string }>(
    getToken,
    `${DRIVE_API}/files?fields=id,webViewLink`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }),
    },
  );
  await ensurePublicRead(getToken, created.id, false);
  return { id: created.id, webViewLink: created.webViewLink ?? "" };
}

export async function getOrCreateFolder(
  getToken: TokenProvider,
  name: string,
  parentId: string | null,
): Promise<DriveFolder> {
  const existing = await findFolderId(getToken, name, parentId);
  if (!existing) return createFolder(getToken, name, parentId);
  await ensurePublicRead(getToken, existing, true);
  const file = await driveRequest<{ id: string; webViewLink?: string }>(
    getToken,
    `${DRIVE_API}/files/${encodeURIComponent(existing)}?fields=id,webViewLink`,
  );
  return { id: file.id, webViewLink: file.webViewLink ?? "" };
}

/** Semua file (bukan sampah) di satu folder: nama -> id + sidik foto sumber (kalau diunggah dari web). */
export async function listFolderFiles(getToken: TokenProvider, folderId: string): Promise<Map<string, DriveFileEntry>> {
  const result = new Map<string, DriveFileEntry>();
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQueryValue(folderId)}' in parents and trashed=false`,
      spaces: "drive",
      pageSize: "1000",
      fields: "nextPageToken,files(id,name,appProperties)",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const data = await driveRequest<{
      nextPageToken?: string;
      files?: Array<{ id: string; name: string; appProperties?: Record<string, string> }>;
    }>(getToken, `${DRIVE_API}/files?${params}`);
    for (const file of data.files ?? []) {
      if (!result.has(file.name)) {
        result.set(file.name, { id: file.id, sourceKey: file.appProperties?.[SOURCE_KEY_PROPERTY] ?? null });
      }
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return result;
}

async function findFileId(getToken: TokenProvider, folderId: string, name: string): Promise<string | null> {
  const params = new URLSearchParams({
    q: `'${escapeDriveQueryValue(folderId)}' in parents and name='${escapeDriveQueryValue(name)}' and trashed=false`,
    spaces: "drive",
    fields: "files(id,name)",
  });
  const data = await driveRequest<{ files?: Array<{ id: string }> }>(getToken, `${DRIVE_API}/files?${params}`);
  return data.files?.[0]?.id ?? null;
}

/**
 * Unggah satu foto (multipart). Percobaan pertama langsung unggah; percobaan ulang mengecek dulu
 * apakah file sebenarnya sudah masuk, supaya tidak ada foto dobel (sama dengan aplikasi).
 */
export async function uploadPhoto(
  getToken: TokenProvider,
  folderId: string,
  name: string,
  blob: Blob,
  sourceKey: string | null,
): Promise<string> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (attempt > 0) {
        const existing = await findFileId(getToken, folderId, name);
        if (existing) return existing;
      }
      const metadata = {
        name,
        parents: [folderId],
        ...(sourceKey ? { appProperties: { [SOURCE_KEY_PROPERTY]: sourceKey } } : {}),
      };
      const boundary = `wmpro${crypto.randomUUID().replace(/-/g, "")}`;
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
        `--${boundary}\r\nContent-Type: ${blob.type || "image/jpeg"}\r\n\r\n`,
        blob,
        `\r\n--${boundary}--`,
      ]);
      const uploaded = await driveRequest<{ id: string }>(
        getToken,
        `${DRIVE_UPLOAD}?uploadType=multipart&fields=id,name`,
        { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body },
        180_000,
      );
      if (uploaded?.id) return uploaded.id;
    } catch (error) {
      lastError = error;
      if (error instanceof DriveApiError && error.status === 403 && error.message.includes("penuh")) throw error;
      await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new DriveApiError("Unggah ke Google Drive gagal.", 0);
}

/** Jumlah foto di folder sesi beserta subfolder jam/part (sama dengan aplikasi, maks 60 permintaan). */
export async function countImagesInFolderTree(getToken: TokenProvider, folderId: string): Promise<number> {
  let count = 0;
  let calls = 0;
  let level = [folderId];
  for (let depth = 0; level.length > 0 && depth <= 4; depth++) {
    const next: string[] = [];
    for (const parentId of level) {
      let pageToken = "";
      do {
        if (calls >= 60) return count;
        calls++;
        const params = new URLSearchParams({
          q: `'${escapeDriveQueryValue(parentId)}' in parents and trashed=false`,
          spaces: "drive",
          pageSize: "1000",
          fields: "nextPageToken,files(id,mimeType)",
        });
        if (pageToken) params.set("pageToken", pageToken);
        const data = await driveRequest<{ nextPageToken?: string; files?: Array<{ id: string; mimeType?: string }> }>(
          getToken,
          `${DRIVE_API}/files?${params}`,
        );
        for (const file of data.files ?? []) {
          if (file.mimeType === FOLDER_MIME) next.push(file.id);
          else if (file.mimeType?.startsWith("image/")) count++;
        }
        pageToken = data.nextPageToken ?? "";
      } while (pageToken);
    }
    level = next;
  }
  return count;
}

export interface DriveAccount {
  /** Email akun Google yang memberi izin Drive, untuk dicocokkan dengan akun login. */
  email: string;
  /** Byte terpakai (Drive + Gmail + Foto). */
  usage: number;
  /** Batas byte; null kalau tanpa batas. */
  limit: number | null;
}

export async function fetchDriveAccount(getToken: TokenProvider): Promise<DriveAccount> {
  const data = await driveRequest<{
    user?: { emailAddress?: string };
    storageQuota?: { limit?: string; usage?: string };
  }>(getToken, `${DRIVE_API}/about?fields=user(emailAddress),storageQuota(limit,usage)`);
  const limit = Number(data.storageQuota?.limit);
  return {
    email: String(data.user?.emailAddress ?? "").trim().toLowerCase(),
    usage: Math.max(0, Number(data.storageQuota?.usage) || 0),
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
