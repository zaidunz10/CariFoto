import { cacheLife } from "next/cache";
import {
  groupSessionsByPhotographer,
  listPhotographers,
  summarizePhotographer,
  type PhotographerStudio,
  type PhotographerSummary,
} from "./photographers";
import {
  fetchPhotographerAvatarsServer,
  fetchPublicSessionsServer,
  fetchSessionPhotoStats,
} from "./supabase-server";
import { normalizeWhatsAppNumber } from "./whatsapp";

const NEW_SESSION_MS = 3 * 24 * 60 * 60 * 1000;
// Photo stats take one small query per session; older sessions beyond this show no count.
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

export async function getPhotographerList(): Promise<PhotographerSummary[]> {
  "use cache";
  cacheLife("minutes");
  const [sessions, avatars] = await Promise.all([getPublicSessions(), getAvatars()]);
  return listPhotographers(sessions, avatars);
}

export async function getPhotographerStudio(slug: string): Promise<PhotographerStudio | null> {
  "use cache";
  cacheLife("minutes");

  const sessions = groupSessionsByPhotographer(await getPublicSessions()).get(slug);
  if (!sessions || sessions.length === 0) return null;

  const [stats, avatars] = await Promise.all([
    fetchSessionPhotoStats(sessions.slice(0, MAX_STATS_SESSIONS).map((s) => s.id)),
    getAvatars(),
  ]);
  const now = Date.now();
  const whatsappNumber =
    sessions.map((s) => normalizeWhatsAppNumber(s.whatsapp_number)).find(Boolean) || null;

  const summary = summarizePhotographer(slug, sessions, avatars);
  const countedPhotos = Object.values(stats).reduce((sum, s) => sum + s.photoCount, 0);

  return {
    ...summary,
    photoCount: Math.max(summary.photoCount, countedPhotos),
    whatsappNumber,
    sessions: sessions.map((s) => {
      const createdAt = s.created_at ? new Date(s.created_at).getTime() : 0;
      return {
        id: s.id,
        location: s.location,
        session_date: s.session_date ?? null,
        created_at: s.created_at ?? null,
        total_photos: Math.max(s.total_photos ?? 0, stats[s.id]?.photoCount ?? 0),
        cover_file_id: stats[s.id]?.coverFileId ?? null,
        is_new: createdAt > 0 && now - createdAt < NEW_SESSION_MS,
      };
    }),
  };
}
