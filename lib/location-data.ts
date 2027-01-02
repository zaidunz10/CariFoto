import { cacheLife } from "next/cache";
import {
  getLocationDetail,
  listLocations,
  locationSlug,
  type LocationDetail,
  type LocationSummary,
} from "./locations";
import type { Session } from "./types";
import { fetchPublicSessionsServer, toBrowserSession } from "./supabase-server";

async function getSessionsForLocations() {
  "use cache";
  // New uploads appear on location pages within a few minutes.
  cacheLife("minutes");
  const { sessions } = await fetchPublicSessionsServer();
  return sessions;
}

/**
 * Semua sesi publik, dari cache yang sama dengan halaman lokasi (untuk server MCP).
 * Baris ini masih memuat photographer_id: jangan kirim utuh ke browser.
 */
export async function getPublicSessions(): Promise<Session[]> {
  return getSessionsForLocations();
}

export async function getLocationList(): Promise<LocationSummary[]> {
  return listLocations(await getSessionsForLocations());
}

export async function getLocation(slug: string): Promise<LocationDetail | null> {
  return getLocationDetail(await getSessionsForLocations(), slug);
}

/**
 * Full session rows of one location, for the search on its page. Spellings of the same
 * place ("Ciwidey", "ciwidey ") all get the page's display name, so the search treats them
 * as one location.
 */
export async function getLocationSessions(slug: string, displayName: string): Promise<Session[]> {
  const sessions = await getSessionsForLocations();
  return sessions
    .filter((s) => locationSlug(s.location) === slug)
    // These rows go to the browser (HomeClient), so the owner's account is removed.
    .map((s) => ({ ...toBrowserSession(s), location: displayName }));
}
