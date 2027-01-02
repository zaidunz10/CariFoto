import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Session } from "./types";
import { BROWSER_SESSION_COLUMNS } from "./session-columns";
import { photographerSlug } from "./photographers";

// Accounts whose sessions are pinned once a location and a date are chosen, in this order. Matched on the
// server so these emails and every session's photographer_id stay out of the browser.
const PINNED_ACCOUNT_EMAILS = ["zdnsyh10@gmail.com", "zindantaqiyanew@gmail.com"];

// Accounts whose sessions come first once a location and a date are chosen (pin_top), ahead
// of the ranked accounts. Each one must also be in PINNED_ACCOUNT_EMAILS.
const ALWAYS_TOP_ACCOUNT_EMAILS = ["zdnsyh10@gmail.com"];
// Instagram handles of those accounts. The handle is public, so these sessions stay first
// even where the owner's account cannot be read (no service role key, e.g. local dev).
const ALWAYS_TOP_HANDLES = new Set(["zaidun_photo"]);
const ALWAYS_TOP_RANKS = new Set(
  ALWAYS_TOP_ACCOUNT_EMAILS.map((email) => PINNED_ACCOUNT_EMAILS.indexOf(email) + 1).filter(
    (rank) => rank > 0,
  ),
);

/** Lowercased email and account id of each pinned account, mapped to its rank (1, 2, ...). */
async function fetchPinnedAccountRanks(client: SupabaseClient): Promise<Map<string, number>> {
  const ranks = new Map<string, number>();
  PINNED_ACCOUNT_EMAILS.forEach((email, index) => ranks.set(email, index + 1));
  try {
    const { data } = await client
      .from("users")
      .select("id,email")
      .in("email", PINNED_ACCOUNT_EMAILS);
    for (const row of (data || []) as Array<{ id?: string | null; email?: string | null }>) {
      const rank = ranks.get(row.email?.trim().toLowerCase() || "");
      const id = row.id?.trim().toLowerCase();
      if (rank && id) ranks.set(id, rank);
    }
  } catch {
    // Without account ids, sessions saved under an email are still pinned.
  }
  return ranks;
}

function rankOf(session: Session, ranks: Map<string, number>): number {
  return ranks.get(session.photographer_id?.trim().toLowerCase() || "") ?? 0;
}

function isAlwaysTop(session: Session, ranks: Map<string, number>): boolean {
  return (
    ALWAYS_TOP_RANKS.has(rankOf(session, ranks)) ||
    ALWAYS_TOP_HANDLES.has(photographerSlug(session.instagram_link))
  );
}

/** The session as the browser may see it: no photographer_id. */
export function toBrowserSession(session: Session): Session {
  const { photographer_id: _owner, ...rest } = session;
  void _owner;
  return rest;
}

/**
 * Server-side reads use the service role key: once the public key can no longer read
 * users or sessions.photographer_id (supabase/migrations/20261218_private_chat_step2.sql in
 * the app repo), only this key can. Falls back to the public key while it is not set.
 */
export function getServerSupabaseClient() {
  return getServiceSupabaseClient() ?? getAnonServerClient();
}

/**
 * photographer_id hanya ikut dibaca dengan kunci service role. Kunci publik ditolak membaca kolom itu
 * (penguncian sessions), dan seluruh query akan gagal ("permission denied for table sessions").
 * Tanpa kunci service role: sesi tetap tampil, hanya pengelompokan per fotografer & sematan yang hilang.
 */
function withOwnerColumn(columns: string): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ? `${columns},photographer_id` : columns;
}

function getAnonServerClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!supabaseUrl || !supabaseAnonKey) return null;
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });
}

/** Service role client, or null when SUPABASE_SERVICE_ROLE_KEY is not configured. Server only. */
export function getServiceSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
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
    const [{ data, error }, ranks] = await Promise.all([
      client
        .from("sessions")
        .select(withOwnerColumn(BROWSER_SESSION_COLUMNS))
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      fetchPinnedAccountRanks(client),
    ]);

    if (error) {
      return { sessions: [], error: error.message };
    }

    const sessions = ((data || []) as unknown as Session[]).map((session) => ({
      ...toBrowserSession(session),
      pin_rank: rankOf(session, ranks),
      pin_top: isAlwaysTop(session, ranks),
    }));
    return { sessions, error: null };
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
      .select(BROWSER_SESSION_COLUMNS)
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

// Columns for photographer and location pages. photographer_id holds an email or account id:
// it is only used on the server (grouping, profile photo, pinning) and must never reach the
// browser. Pass rows through toBrowserSession() before handing them to a client component.
const PUBLIC_SESSION_COLUMNS_NO_OWNER =
  "id,location,session_date,created_at,instagram_link,whatsapp_number,total_photos,drive_folder_id";

export async function fetchPublicSessionsServer(): Promise<{
  sessions: Session[];
  error: string | null;
}> {
  const client = getServerSupabaseClient();
  if (!client) {
    return { sessions: [], error: "Konfigurasi Supabase belum tersedia di server." };
  }

  try {
    const [{ data, error }, ranks] = await Promise.all([
      client
        .from("sessions")
        .select(withOwnerColumn(PUBLIC_SESSION_COLUMNS_NO_OWNER))
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(5000),
      fetchPinnedAccountRanks(client),
    ]);

    if (error) return { sessions: [], error: error.message };
    const sessions = ((data || []) as unknown as Session[]).map((session) => ({
      ...session,
      pin_rank: rankOf(session, ranks),
      pin_top: isAlwaysTop(session, ranks),
    }));
    return { sessions, error: null };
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

/** Earliest and latest EXIF time ("06:41") among a session's AI-tagged photos. */
export async function fetchSessionExifRange(
  sessionId: number,
): Promise<{ first: string | null; last: string | null }> {
  const client = getServerSupabaseClient();
  if (!client) return { first: null, last: null };
  async function edge(ascending: boolean) {
    const { data } = await client!
      .from("photos")
      .select("exif_time")
      .eq("session_id", sessionId)
      .not("exif_time", "is", null)
      .order("exif_time", { ascending })
      .limit(1);
    return (data as Array<{ exif_time?: string | null }> | null)?.[0]?.exif_time ?? null;
  }
  try {
    const [first, last] = await Promise.all([edge(true), edge(false)]);
    return { first, last };
  } catch {
    return { first: null, last: null };
  }
}
