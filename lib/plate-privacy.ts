// Kolom plat nomor hanya dibaca server. Browser menerima foto yang cocok dengan plat yang
// diketik rider, beserta nomor platnya kalau pencariannya cukup spesifik (lihat
// PLATE_TEXT_LIMIT), supaya daftar plat + lokasi + jam tidak bisa diambil sekaligus.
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

/**
 * Nomor plat ikut dikirim hanya kalau foto yang cocok paling banyak segini. Pencarian yang
 * terlalu umum (mis. satu angka yang cocok ke ratusan foto) tetap menemukan fotonya, tapi
 * tanpa nomor plat, supaya tidak bisa dipakai mengumpulkan plat semua rider.
 */
export const PLATE_TEXT_LIMIT = 200;

/** Server: baris yang platnya cocok, dengan hasil cocoknya (dan nomor plat bila cukup spesifik). */
export function matchPlateRows(rows: PhotoMetadata[], plate: string): PhotoMetadata[] {
  const key = plateQueryKey(plate);
  const hits: Array<{ row: PhotoMetadata; match: NonNullable<PhotoMetadata["plate_match"]> }> = [];
  for (const row of rows) {
    const match = getPlateMatchDetails(row.plate_number, plate);
    if (match) hits.push({ row, match });
  }
  const withText = hits.length <= PLATE_TEXT_LIMIT;
  return hits.map(({ row, match }) => {
    const { plate_number: plateText, ...rest } = row;
    return {
      ...rest,
      ...(withText && plateText ? { plate_number: plateText } : {}),
      plate_match: match,
      plate_match_query: key,
    };
  });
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
  const byId = new Map(matched.map((row) => [row.id, row]));
  return rows.map((row) => {
    const { plate_number: _plate, ...rest } = row;
    void _plate;
    const hit = byId.get(row.id);
    return {
      ...rest,
      ...(hit?.plate_number ? { plate_number: hit.plate_number } : {}),
      plate_match: hit?.plate_match ?? null,
      plate_match_query: key,
    };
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
