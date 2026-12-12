import { createClient } from "@supabase/supabase-js";
import type { Session } from "./types";

function getServerSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });
}

export async function fetchSessionsServer(): Promise<{
  sessions: Session[];
  error: string | null;
}> {
  const client = getServerSupabaseClient();
  if (!client) {
    return {
      sessions: [],
      error: "Konfigurasi Supabase belum tersedia di server.",
    };
  }

  try {
    const { data, error } = await client
      .from("sessions")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    if (error) {
      return { sessions: [], error: error.message };
    }

    return { sessions: (data || []) as Session[], error: null };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal terhubung ke Supabase.";
    return { sessions: [], error: message };
  }
}

export async function fetchSessionByIdServer(id: number): Promise<{
  session: Session | null;
  notFound: boolean;
  error: string | null;
}> {
  if (!Number.isInteger(id) || id <= 0) {
    return { session: null, notFound: true, error: null };
  }

  const client = getServerSupabaseClient();
  if (!client) {
    return {
      session: null,
      notFound: false,
      error: "Konfigurasi Supabase belum tersedia di server.",
    };
  }

  try {
    const { data, error } = await client
      .from("sessions")
      .select("*")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      return { session: null, notFound: false, error: error.message };
    }

    if (!data) {
      return { session: null, notFound: true, error: null };
    }

    return { session: data as Session, notFound: false, error: null };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal memuat data sesi.";
    return { session: null, notFound: false, error: message };
  }
}

export async function fetchSessionSitemapEntries(): Promise<
  Array<{ id: number; created_at?: string | null }>
> {
  const client = getServerSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client
      .from("sessions")
      .select("id,created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error || !data) return [];
    return data as Array<{ id: number; created_at?: string | null }>;
  } catch {
    return [];
  }
}

// Columns for photographer pages. photographer_id holds an email or account id: it is only
// used on the server to find the owner's profile photo and must never reach the browser.
const PUBLIC_SESSION_COLUMNS =
  "id,photographer_id,location,session_date,created_at,instagram_link,whatsapp_number,total_photos,drive_folder_id";

export async function fetchPublicSessionsServer(): Promise<{
  sessions: Session[];
  error: string | null;
}> {
  const client = getServerSupabaseClient();
  if (!client) {
    return { sessions: [], error: "Konfigurasi Supabase belum tersedia di server." };
  }

  try {
    const { data, error } = await client
      .from("sessions")
      .select(PUBLIC_SESSION_COLUMNS)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(5000);

    if (error) return { sessions: [], error: error.message };
    return { sessions: (data || []) as Session[], error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal terhubung ke Supabase.";
    return { sessions: [], error: message };
  }
}

/**
 * Cover photo and photo count of each session, read from the photos table (the app does
 * not fill sessions.total_photos). Sessions that fail to load are left out.
 */
export async function fetchSessionPhotoStats(
  sessionIds: number[],
): Promise<Record<number, { coverFileId: string | null; photoCount: number }>> {
  const client = getServerSupabaseClient();
  if (!client || sessionIds.length === 0) return {};

  const results = await Promise.all(
    sessionIds.map(async (sessionId) => {
      try {
        const { data, count, error } = await client
          .from("photos")
          .select("drive_file_id", { count: "exact" })
          .eq("session_id", sessionId)
          .order("id", { ascending: true })
          .limit(1);
        if (error) return null;
        const first = (data as Array<{ drive_file_id?: string | null }> | null)?.[0];
        return [
          sessionId,
          { coverFileId: first?.drive_file_id || null, photoCount: count ?? 0 },
        ] as const;
      } catch {
        return null;
      }
    }),
  );

  const stats: Record<number, { coverFileId: string | null; photoCount: number }> = {};
  for (const entry of results) {
    if (entry) stats[entry[0]] = entry[1];
  }
  return stats;
}

/**
 * Profile photo of each photographer account (their Google photo from the app), keyed by
 * lowercased account id and email, so it can be matched to sessions.photographer_id.
 */
export async function fetchPhotographerAvatarsServer(): Promise<Record<string, string>> {
  const client = getServerSupabaseClient();
  if (!client) return {};

  try {
    const { data, error } = await client
      .from("users")
      .select("id,email,avatar_url")
      .not("avatar_url", "is", null)
      .limit(5000);
    if (error || !data) return {};

    const avatars: Record<string, string> = {};
    for (const row of data as Array<{ id?: string | null; email?: string | null; avatar_url?: string | null }>) {
      const url = row.avatar_url?.trim();
      if (!url || !/^https:\/\//.test(url)) continue;
      for (const key of [row.id, row.email]) {
        const normalized = key?.trim().toLowerCase();
        if (normalized) avatars[normalized] = url;
      }
    }
    return avatars;
  } catch {
    return {};
  }
}
