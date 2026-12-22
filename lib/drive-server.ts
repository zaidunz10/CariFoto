import { cacheLife } from "next/cache";
import { extractFolderId } from "./drive";

const FOLDER_MIME = "application/vnd.google-apps.folder";
// Session folders hold hour or part subfolders ("07.00 - 08.00", "edited"), sometimes one
// level deeper. These caps keep one session to a handful of Drive API calls.
const MAX_DEPTH = 3;
const MAX_LIST_CALLS = 40;

interface DriveListResponse {
  nextPageToken?: string;
  files?: Array<{ id: string; mimeType: string }>;
}

export interface DriveFolderStats {
  photoCount: number;
  firstImageId: string | null;
}

/**
 * Counts the images in a session's Drive folder, subfolders included, and returns one of
 * them as a cover. Used for sessions the app did not record in the photos table.
 * Cached per folder for hours; returns null when Drive cannot be read.
 */
export async function getDriveFolderStats(
  folderUrlOrId?: string | null,
): Promise<DriveFolderStats | null> {
  const folderId = extractFolderId(folderUrlOrId);
  if (!folderId) return null;
  return getCachedFolderStats(folderId);
}

async function getCachedFolderStats(folderId: string): Promise<DriveFolderStats | null> {
  "use cache";
  cacheLife("hours");

  const apiKey =
    process.env.GOOGLE_DRIVE_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;
  if (!apiKey) return null;

  let photoCount = 0;
  let firstImageId: string | null = null;
  let calls = 0;
  let queue: string[] = [folderId];

  try {
    for (let depth = 0; depth <= MAX_DEPTH && queue.length > 0; depth++) {
      const next: string[] = [];
      for (const parent of queue) {
        let pageToken: string | undefined;
        do {
          if (calls >= MAX_LIST_CALLS) return { photoCount, firstImageId };
          calls++;
          const params = new URLSearchParams({
            q: `'${parent}' in parents and trashed=false`,
            fields: "nextPageToken,files(id,mimeType)",
            pageSize: "1000",
            orderBy: "name",
            supportsAllDrives: "true",
            includeItemsFromAllDrives: "true",
            key: apiKey,
          });
          if (pageToken) params.set("pageToken", pageToken);
          const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`);
          if (!res.ok) return calls === 1 ? null : { photoCount, firstImageId };
          const data = (await res.json()) as DriveListResponse;
          for (const file of data.files ?? []) {
            if (file.mimeType === FOLDER_MIME) {
              next.push(file.id);
            } else if (file.mimeType.startsWith("image/")) {
              photoCount++;
              firstImageId ??= file.id;
            }
          }
          pageToken = data.nextPageToken;
        } while (pageToken);
      }
      queue = next;
    }
  } catch {
    return calls <= 1 ? null : { photoCount, firstImageId };
  }

  return { photoCount, firstImageId };
}

/** Names of the subfolders directly inside a session folder (hour folders), one list call. */
export async function listDriveSubfolderNames(folderUrlOrId?: string | null): Promise<string[] | null> {
  const folderId = extractFolderId(folderUrlOrId);
  const apiKey =
    process.env.GOOGLE_DRIVE_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;
  if (!folderId || !apiKey) return null;
  try {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false and mimeType='${FOLDER_MIME}'`,
      fields: "files(name)",
      pageSize: "200",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      key: apiKey,
    });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { files?: Array<{ name?: string }> };
    return (data.files ?? []).map((file) => file.name ?? "").filter(Boolean);
  } catch {
    return null;
  }
}

interface DriveNamedListResponse {
  files?: Array<{ id: string; name?: string; mimeType: string }>;
}

/**
 * One photo to use as a small session cover, straight from Drive, for sessions with no
 * AI-tagged photos. Walks down the first folder at each level (the "Video" folder is skipped)
 * until a photo turns up: session → hour folder ("07.00 - 08.00") → part folder ("part 1").
 * At most four list calls. Not cached here: the caller caches the result per session.
 */
export async function findDriveFolderCover(folderUrlOrId?: string | null): Promise<string | null> {
  const folderId = extractFolderId(folderUrlOrId);
  const apiKey =
    process.env.GOOGLE_DRIVE_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY;
  if (!folderId || !apiKey) return null;

  async function list(parent: string) {
    const params = new URLSearchParams({
      q: `'${parent}' in parents and trashed=false and (mimeType contains 'image/' or mimeType='${FOLDER_MIME}')`,
      fields: "files(id,name,mimeType)",
      pageSize: "100",
      orderBy: "name",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      key: apiKey!,
    });
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`);
    if (!res.ok) return [];
    return ((await res.json()) as DriveNamedListResponse).files ?? [];
  }

  try {
    let current = folderId;
    for (let depth = 0; depth < 4; depth += 1) {
      const files = await list(current);
      const image = files.find((file) => file.mimeType.startsWith("image/"));
      if (image) return image.id;
      const next = files.find(
        (file) => file.mimeType === FOLDER_MIME && (file.name ?? "").trim().toLowerCase() !== "video",
      );
      if (!next) return null;
      current = next.id;
    }
    return null;
  } catch {
    return null;
  }
}
