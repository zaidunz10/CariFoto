// Foto yang disembunyikan admin (permintaan hapus dari rider). Server saja: tabel
// hidden_photos tidak bisa dibaca kunci publik. File aslinya tetap di Drive fotografer;
// CariFotoku hanya berhenti menampilkannya.
import { getServiceSupabaseClient } from "./supabase-server";

const TTL_MS = 60_000;
let cache: { ids: Set<string>; at: number } | null = null;

/** Semua drive_file_id yang disembunyikan (tabelnya kecil, disimpan 1 menit di memori). */
export async function getHiddenPhotoIds(): Promise<Set<string>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.ids;
  const client = getServiceSupabaseClient();
  if (!client) return new Set();
  const ids = new Set<string>();
  try {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await client
        .from("hidden_photos")
        .select("drive_file_id")
        .range(from, from + 999);
      if (error) throw error;
      for (const row of (data || []) as Array<{ drive_file_id?: string | null }>) {
        if (row.drive_file_id) ids.add(row.drive_file_id);
      }
      if (!data || data.length < 1000) break;
    }
  } catch (error) {
    // Tabel belum dibuat (SQL belum dijalankan) atau server sibuk: tampilkan semua seperti biasa.
    console.error("hidden_photos belum bisa dibaca:", error);
    cache = { ids: cache?.ids ?? new Set(), at: Date.now() };
    return cache.ids;
  }
  cache = { ids, at: Date.now() };
  return ids;
}

export function invalidateHiddenPhotoCache() {
  cache = null;
}

export async function isPhotoHidden(driveFileId: string): Promise<boolean> {
  return (await getHiddenPhotoIds()).has(driveFileId);
}
