// Location pages ("/lokasi/ciwidey") group sessions by the location typed in the app.
// Locations are typed by hand ("Ciwidey", "ciwidey ", "Satmori Lembang"), so they are
// reduced to one slug before grouping. Pure functions: safe on the server and in the browser.
import type { Session } from "./types";

export interface LocationSummary {
  slug: string;
  /** Display name, e.g. "Satmori Lembang". */
  name: string;
  sessionCount: number;
  /** Newest session date (YYYY-MM-DD) or null. */
  latestDate: string | null;
}

export interface LocationSession {
  id: number;
  session_date: string | null;
  instagram_link: string | null;
}

export interface LocationDetail extends LocationSummary {
  photographerCount: number;
  sessions: LocationSession[];
}

/** "Satmori  Lembang!" -> "satmori-lembang". */
export function locationSlug(raw?: string | null): string {
  return (raw ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function locationPath(raw?: string | null): string | null {
  const slug = locationSlug(raw);
  return slug ? `/lokasi/${slug}` : null;
}

/** Locations with fewer sessions are thin pages: reachable, but not offered to search engines. */
export const MIN_SESSIONS_FOR_INDEX = 2;

/** "satmori lembang ✨" -> "Satmori Lembang"; words already capitalised ("JJB") are kept. */
function displayName(label: string): string {
  return label
    // Emoji and other symbols typed into the location name.
    .replace(/[^\p{L}\p{N}\s&().,'-]/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => (word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function sessionDay(session: Pick<Session, "session_date" | "created_at">): string {
  return (session.session_date || session.created_at || "").slice(0, 10);
}

function groupByLocation(sessions: Session[]): Map<string, Session[]> {
  const groups = new Map<string, Session[]>();
  for (const session of sessions) {
    const slug = locationSlug(session.location);
    if (!slug) continue;
    const list = groups.get(slug) ?? [];
    list.push(session);
    groups.set(slug, list);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => sessionDay(b).localeCompare(sessionDay(a)));
  }
  return groups;
}

/** Most frequent spelling of the location, nicely capitalised. */
function pickName(sessions: Session[]): string {
  const counts = new Map<string, number>();
  for (const s of sessions) {
    const label = (s.location ?? "").trim().replace(/\s+/g, " ");
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [label, count] of counts) {
    // Prefer a spelling with capitals when counts tie ("Ciwidey" over "ciwidey").
    if (count > bestCount || (count === bestCount && label !== label.toLowerCase())) {
      best = label;
      bestCount = count;
    }
  }
  return displayName(best);
}

function summarize(slug: string, sessions: Session[]): LocationSummary {
  return {
    slug,
    name: pickName(sessions),
    sessionCount: sessions.length,
    latestDate: sessionDay(sessions[0]) || null,
  };
}

/** Busiest locations first. */
export function listLocations(sessions: Session[]): LocationSummary[] {
  return [...groupByLocation(sessions)]
    .map(([slug, list]) => summarize(slug, list))
    .sort((a, b) => b.sessionCount - a.sessionCount || (b.latestDate ?? "").localeCompare(a.latestDate ?? ""));
}

export function getLocationDetail(sessions: Session[], slug: string): LocationDetail | null {
  const list = groupByLocation(sessions).get(slug);
  if (!list || list.length === 0) return null;
  const photographers = new Set(
    list.map((s) => (s.instagram_link ?? "").trim().replace(/^@+/, "").toLowerCase()).filter(Boolean),
  );
  return {
    ...summarize(slug, list),
    photographerCount: photographers.size,
    sessions: list.map((s) => ({
      id: s.id,
      session_date: s.session_date ?? null,
      instagram_link: s.instagram_link ?? null,
    })),
  };
}
