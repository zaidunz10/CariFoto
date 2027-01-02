import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { fetchSessionSitemapEntries } from "@/lib/supabase-server";
import { SITE_URL } from "@/lib/site";
import { getPhotographerList } from "@/lib/photographer-data";
import { getLocationList } from "@/lib/location-data";
import { MIN_SESSIONS_FOR_INDEX } from "@/lib/locations";

const BASE_URL = SITE_URL;

async function getCachedSessionEntries() {
  "use cache";
  cacheLife("hours");

  return fetchSessionSitemapEntries();
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [sessions, photographers, locations] = await Promise.all([
    getCachedSessionEntries(),
    getPhotographerList(),
    getLocationList(),
  ]);

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: BASE_URL,
      changeFrequency: "daily",
      priority: 1,
    },
  ];

  const sessionEntries: MetadataRoute.Sitemap = sessions.map((session) => ({
    url: `${BASE_URL}/session/${session.id}`,
    lastModified: session.created_at ? new Date(session.created_at) : undefined,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const photographerEntries: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/fotografer`, changeFrequency: "daily", priority: 0.7 },
    ...photographers.map((p) => ({
      url: `${BASE_URL}/fotografer/${p.slug}`,
      lastModified: p.lastUploadAt ? new Date(p.lastUploadAt) : undefined,
      changeFrequency: "daily" as const,
      priority: 0.9,
    })),
  ];

  const locationEntries: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/lokasi`, changeFrequency: "daily", priority: 0.8 },
    ...locations.filter((l) => l.sessionCount >= MIN_SESSIONS_FOR_INDEX).map((l) => ({
      url: `${BASE_URL}/lokasi/${l.slug}`,
      lastModified: l.latestDate ? new Date(`${l.latestDate}T00:00:00`) : undefined,
      changeFrequency: "daily" as const,
      priority: 0.9,
    })),
  ];

  const infoEntries: MetadataRoute.Sitemap = ["/tentang", "/kontak", "/syarat-ketentuan", "/privasi"].map(
    (path) => ({ url: `${BASE_URL}${path}`, changeFrequency: "monthly", priority: 0.3 }),
  );

  return [...staticEntries, ...infoEntries, ...locationEntries, ...photographerEntries, ...sessionEntries];
}
