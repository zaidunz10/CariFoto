import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { fetchSessionSitemapEntries } from "@/lib/supabase-server";
import { SITE_URL } from "@/lib/site";
import { getPhotographerList } from "@/lib/photographer-data";

const BASE_URL = SITE_URL;

async function getCachedSessionEntries() {
  "use cache";
  cacheLife("hours");

  return fetchSessionSitemapEntries();
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [sessions, photographers] = await Promise.all([
    getCachedSessionEntries(),
    getPhotographerList(),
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

  return [...staticEntries, ...photographerEntries, ...sessionEntries];
}
