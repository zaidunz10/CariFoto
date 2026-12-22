import { cacheLife } from "next/cache";
import {
  groupSessionsByPhotographer,
  listPhotographers,
  pickAvatarUrl,
  summarizePhotographer,
  type PhotographerStudio,
  type PhotographerSummary,
} from "./photographers";
import {
  fetchPhotographerAvatarsServer,
  fetchPublicSessionsServer,
  fetchSessionByIdServer,
  fetchSessionExifRange,
  fetchSessionPhotoStats,
} from "./supabase-server";
import {
  findDriveFolderCover,
  getDriveFolderStats,
  listDriveSubfolderNames,
} from "./drive-server";
import { parseTimeToMinutes } from "./drive";
import {
  hourRangeFromTimes,
  mainHourCluster,
  parseHourRangeFromName,
  type HourRange,
} from "./shooting-hours";
import { normalizeWhatsAppNumber } from "./whatsapp";

// Each "use cache" function below fetches on its own and never calls another cached
// function: Next.js rejects a cached function that awaits a promise shared with another
// cache scope. The exported functions are plain and only combine cached results.

const NEW_SESSION_MS = 3 * 24 * 60 * 60 * 1000;
// Photo stats take a few small queries per session; older sessions beyond this show no count.
const MAX_STATS_SESSIONS = 60;

async function getPublicSessions() {
  "use cache";
  // New uploads appear on studio pages within a few minutes.
  cacheLife("minutes");
  const { sessions } = await fetchPublicSessionsServer();
  return sessions;
}

async function getAvatars() {
  "use cache";
  // Profile photos change rarely.
  cacheLife("hours");
  return fetchPhotographerAvatarsServer();
}

/**
 * Google profile photo of each photographer, keyed by handle slug (photographerSlug), for the
 * session lists on the home and location pages. Only the handle and the photo URL reach the
 * browser, never the account email or id. Photographers without a Google photo are left out.
 */
export async function getAvatarsByHandle(): Promise<Record<string, string>> {
  "use cache";
  cacheLife("hours");
  const [{ sessions }, avatars] = await Promise.all([
    fetchPublicSessionsServer(),
    fetchPhotographerAvatarsServer(),
  ]);
  const byHandle: Record<string, string> = {};
  for (const [slug, list] of groupSessionsByPhotographer(sessions)) {
    const url = pickAvatarUrl(list, avatars, 128);
    if (url) byHandle[slug] = url;
  }
  return byHandle;
}

/**
 * Small cover and photo count of one session, cached per session for a day: the first
 * AI-tagged photo, or else the first photo in the session's Drive folder.
 */
export async function getSessionCover(
  sessionId: number,
): Promise<{ coverFileId: string | null; photoCount: number }> {
  "use cache";
  cacheLife("days");
  const stats = await fetchSessionPhotoStats([sessionId]);
  const fromTable = stats[sessionId] ?? { coverFileId: null, photoCount: 0 };
  if (fromTable.coverFileId) return fromTable;
  const { session } = await fetchSessionByIdServer(sessionId);
  const driveCover = session ? await findDriveFolderCover(session.drive_folder_id) : null;
  return { coverFileId: driveCover, photoCount: fromTable.photoCount };
}

/**
 * Jam motret satu sesi, cached per sesi sehari: dari nama folder jam di Drive
 * ("06.00 - 07.00" ...), atau dari jam EXIF foto bila sesi tidak punya folder jam.
 */
export async function getSessionHours(sessionId: number): Promise<HourRange | null> {
  "use cache";
  cacheLife("days");
  const { session } = await fetchSessionByIdServer(sessionId);
  if (!session) return null;
  const names = await listDriveSubfolderNames(session.drive_folder_id);
  const fromFolders = mainHourCluster((names ?? []).map(parseHourRangeFromName));
  if (fromFolders) return fromFolders;
  const exif = await fetchSessionExifRange(sessionId);
  return hourRangeFromTimes(parseTimeToMinutes(exif.first), parseTimeToMinutes(exif.last));
}

async function getPhotoStats(sessionIds: number[]) {
  "use cache";
  cacheLife("minutes");
  return fetchSessionPhotoStats(sessionIds);
}

// Next.js does not allow reading the clock outside a cache while preparing a page, so the
// time used for the "Baru" badge is cached too (refreshed every few minutes).
async function getCurrentTime() {
  "use cache";
  cacheLife("minutes");
  return Date.now();
}

/** Runs [task] over [items] with at most [limit] running at once. */
async function mapWithLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await task(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function getPhotographerList(): Promise<PhotographerSummary[]> {
  const [sessions, avatars] = await Promise.all([getPublicSessions(), getAvatars()]);
  return listPhotographers(sessions, avatars);
}

export async function getPhotographerStudio(slug: string): Promise<PhotographerStudio | null> {
  const sessions = groupSessionsByPhotographer(await getPublicSessions()).get(slug);
  if (!sessions || sessions.length === 0) return null;

  const recent = sessions.slice(0, MAX_STATS_SESSIONS);
  const [stats, avatars, now, driveStatsList] = await Promise.all([
    getPhotoStats(recent.map((s) => s.id)),
    getAvatars(),
    getCurrentTime(),
    // The photos table only holds AI-tagged photos, so count what is really in Drive.
    // Sessions whose count the app already saved need no Drive calls.
    mapWithLimit(recent, 6, (s) =>
      (s.total_photos ?? 0) > 0 ? Promise.resolve(null) : getDriveFolderStats(s.drive_folder_id),
    ),
  ]);
  const driveStats = new Map(recent.map((s, i) => [s.id, driveStatsList[i]]));

  const whatsappNumber =
    sessions.map((s) => normalizeWhatsAppNumber(s.whatsapp_number)).find(Boolean) || null;

  const studioSessions = sessions.map((s) => {
    const createdAt = s.created_at ? new Date(s.created_at).getTime() : 0;
    const drive = driveStats.get(s.id) ?? null;
    // Best count first: saved by the app, then counted in Drive, then AI-tagged rows.
    const totalPhotos =
      (s.total_photos ?? 0) > 0
        ? (s.total_photos ?? 0)
        : drive && drive.photoCount > 0
          ? drive.photoCount
          : (stats[s.id]?.photoCount ?? 0);
    return {
      id: s.id,
      location: s.location,
      session_date: s.session_date ?? null,
      created_at: s.created_at ?? null,
      total_photos: totalPhotos,
      cover_file_id: stats[s.id]?.coverFileId ?? drive?.firstImageId ?? null,
      is_new: createdAt > 0 && now - createdAt < NEW_SESSION_MS,
    };
  });

  return {
    ...summarizePhotographer(slug, sessions, avatars),
    photoCount: studioSessions.reduce((sum, s) => sum + s.total_photos, 0),
    whatsappNumber,
    sessions: studioSessions,
  };
}
