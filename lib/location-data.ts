import { cacheLife } from "next/cache";
import { getLocationDetail, listLocations, type LocationDetail, type LocationSummary } from "./locations";
import { fetchPublicSessionsServer } from "./supabase-server";

async function getSessionsForLocations() {
  "use cache";
  // New uploads appear on location pages within a few minutes.
  cacheLife("minutes");
  const { sessions } = await fetchPublicSessionsServer();
  return sessions;
}

export async function getLocationList(): Promise<LocationSummary[]> {
  return listLocations(await getSessionsForLocations());
}

export async function getLocation(slug: string): Promise<LocationDetail | null> {
  return getLocationDetail(await getSessionsForLocations(), slug);
}
