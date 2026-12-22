// Photographer "studio" pages group sessions by the Instagram handle each session was
// uploaded with. Handles are typed by hand in the app ("@JaguarShoot", "jaguarshoot ",
// "queen r"), so they are reduced to one slug before grouping.
import type { Session } from "./types";
import { locationSlug } from "./locations";

export interface StudioSession {
  id: number;
  location: string;
  session_date: string | null;
  created_at: string | null;
  total_photos: number;
  cover_file_id: string | null;
  /** Uploaded in the last few days. */
  is_new: boolean;
}

export interface PhotographerSummary {
  slug: string;
  /** Handle as the photographer wrote it most recently, without "@". */
  handle: string;
  sessionCount: number;
  photoCount: number;
  lastUploadAt: string | null;
  /** Most common session location, shown under the name. */
  topLocation: string | null;
  /** Profile photo of the account that uploads these sessions. */
  avatarUrl: string | null;
  /** Newest sessions first (up to 3): thumbnails and shooting hours on the directory. */
  recentSessionIds: number[];
  /** Every location slug this photographer has a session at (location filter). */
  locationSlugs: string[];
}

export interface PhotographerStudio extends PhotographerSummary {
  whatsappNumber: string | null;
  sessions: StudioSession[];
}

/** "@Jaguar.Shoot " or "instagram.com/jaguar.shoot/" -> "jaguar.shoot". */
export function photographerSlug(raw?: string | null): string {
  let value = (raw ?? "").trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "").replace(/^(www\.)?instagram\.com\//, "");
  value = value.split(/[/?#]/)[0] ?? "";
  value = value.replace(/^@+/, "");
  return value.replace(/[^a-z0-9._]/g, "");
}

export function photographerPath(raw?: string | null): string | null {
  const slug = photographerSlug(raw);
  return slug ? `/fotografer/${slug}` : null;
}

function displayHandle(raw?: string | null): string {
  return (raw ?? "").trim().replace(/^@+/, "").trim();
}

function sessionTime(session: Pick<Session, "session_date" | "created_at">): number {
  const value = session.session_date || session.created_at;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isNaN(time) ? 0 : time;
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, { label: string; count: number }>();
  for (const value of values) {
    const label = value.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const entry = counts.get(key) ?? { label, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  let best: { label: string; count: number } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  return best?.label ?? null;
}

/** Groups sessions by photographer slug, newest session first inside each group. */
export function groupSessionsByPhotographer(sessions: Session[]): Map<string, Session[]> {
  const groups = new Map<string, Session[]>();
  for (const session of sessions) {
    const slug = photographerSlug(session.instagram_link);
    if (!slug) continue;
    const list = groups.get(slug) ?? [];
    list.push(session);
    groups.set(slug, list);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => sessionTime(b) - sessionTime(a));
  }
  return groups;
}

/**
 * Profile photo for a group of sessions: the first (newest) session whose uploader account
 * has one. Google photo URLs are resized to [size] px.
 */
export function pickAvatarUrl(
  sessions: Session[],
  avatarsByAccount: Record<string, string>,
  size = 256,
): string | null {
  for (const session of sessions) {
    const key = session.photographer_id?.trim().toLowerCase();
    const url = key ? avatarsByAccount[key] : undefined;
    if (url) return url.replace(/=s\d+(-c)?$/, `=s${size}-c`);
  }
  return null;
}

export function summarizePhotographer(
  slug: string,
  sessions: Session[],
  avatarsByAccount: Record<string, string> = {},
): PhotographerSummary {
  const latest = sessions[0];
  return {
    slug,
    handle: displayHandle(latest?.instagram_link) || slug,
    sessionCount: sessions.length,
    photoCount: sessions.reduce((sum, s) => sum + (s.total_photos ?? 0), 0),
    lastUploadAt: latest?.created_at ?? latest?.session_date ?? null,
    topLocation: mostCommon(sessions.map((s) => s.location ?? "")),
    avatarUrl: pickAvatarUrl(sessions, avatarsByAccount),
    recentSessionIds: sessions.slice(0, 3).map((s) => s.id),
    locationSlugs: Array.from(
      new Set(sessions.map((s) => locationSlug(s.location)).filter(Boolean)),
    ),
  };
}

/** Most recently active photographers first. */
export function listPhotographers(
  sessions: Session[],
  avatarsByAccount: Record<string, string> = {},
): PhotographerSummary[] {
  const summaries = [...groupSessionsByPhotographer(sessions)].map(([slug, list]) =>
    summarizePhotographer(slug, list, avatarsByAccount),
  );
  return summaries.sort((a, b) => {
    const at = a.lastUploadAt ? new Date(a.lastUploadAt).getTime() : 0;
    const bt = b.lastUploadAt ? new Date(b.lastUploadAt).getTime() : 0;
    return bt - at;
  });
}
