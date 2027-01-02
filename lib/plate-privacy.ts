// Teks plat nomor hanya dibaca server. Browser menerima hasil cocoknya saja (plate_match),
// supaya tidak ada yang bisa mengunduh daftar plat + lokasi + jam dari database.
// Fungsi murni: dipakai server (/api/plate-match, Kabari saya) dan browser.
import { getPlateMatchDetails, plateQueryKey, sanitizePlateSearchInput } from "./drive";
import type { PhotoMetadata } from "./types";

/** Kolom foto yang boleh dibaca kunci publik (tanpa plate_number). */
export const BROWSER_PHOTO_COLUMNS =
  "id,session_id,drive_file_id,file_name,exif_time,bike_model,bike_color,jacket_color";

/** Kolom yang dibaca server untuk mencocokkan plat. */
export const SERVER_PHOTO_COLUMNS = `${BROWSER_PHOTO_COLUMNS},plate_number`;

export const MAX_PLATE_QUERY_LENGTH = 40;

/** Isian plat yang layak dicari (minimal satu huruf/angka), atau "" kalau tidak layak. */
export function cleanPlateQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().slice(0, MAX_PLATE_QUERY_LENGTH);
  return sanitizePlateSearchInput(trimmed.replace(/\//g, " ")).length > 0 ? trimmed : "";
}

/** Server: baris yang platnya cocok, tanpa teks plat, dengan hasil cocoknya. */
export function matchPlateRows(rows: PhotoMetadata[], plate: string): PhotoMetadata[] {
  const key = plateQueryKey(plate);
  const matched: PhotoMetadata[] = [];
  for (const row of rows) {
    const match = getPlateMatchDetails(row.plate_number, plate);
    if (!match) continue;
    const { plate_number: _plate, ...rest } = row;
    void _plate;
    matched.push({ ...rest, plate_match: match, plate_match_query: key });
  }
  return matched;
}

/**
 * Browser: tempelkan hasil cocok dari server ke baris sesi. Baris yang tidak ada di hasil
 * server berarti platnya tidak cocok (atau belum terbaca) untuk pencarian ini.
 */
export function attachPlateMatches(
  rows: PhotoMetadata[],
  matched: PhotoMetadata[],
  plate: string,
): PhotoMetadata[] {
  const key = plateQueryKey(plate);
  const byId = new Map(matched.map((row) => [row.id, row.plate_match ?? null]));
  return rows.map((row) => {
    const { plate_number: _plate, ...rest } = row;
    void _plate;
    return { ...rest, plate_match: byId.get(row.id) ?? null, plate_match_query: key };
  });
}

/** Browser (cari di semua sesi): gabungkan baris biasa dengan baris yang cocok platnya. */
export function mergePlateRows(
  rows: PhotoMetadata[],
  matched: PhotoMetadata[],
  plate: string,
): PhotoMetadata[] {
  const attached = attachPlateMatches(rows, matched, plate);
  const seen = new Set(attached.map((row) => row.id));
  const extra = matched.filter((row) => !seen.has(row.id));
  return [...attached, ...extra];
}
