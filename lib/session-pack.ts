// Daftar sesi untuk beranda & halaman lokasi dikirim ringkas: nama kolom sekali saja, tanpa
// kolom yang tidak dipakai tampilan daftar (harga, link Drive), dan teks yang sering berulang
// (lokasi, tanggal, fotografer) ditulis sekali lalu dirujuk dengan nomor. Halaman jadi jauh
// lebih kecil untuk browser maupun agen AI. Fungsi murni: dipakai server (pack) dan browser (unpack).
import type { Session } from "./types";

/** Kolom yang tidak dipakai beranda/halaman lokasi (halaman sesi mengambil sesinya sendiri). */
const LIST_DROP_KEYS = new Set(["price_single", "min_qty_discount", "price_discount", "drive_folder_id", "photographer_id"]);

export interface PackedSessions {
  /** Nama kolom, urutannya sama dengan isi setiap baris. */
  k: string[];
  r: unknown[][];
  /** Kolom teks yang berulang: isi barisnya nomor urut di daftar ini. */
  d?: Record<string, string[]>;
}

export function packSessions(sessions: Session[]): PackedSessions {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    for (const key of Object.keys(session)) {
      if (LIST_DROP_KEYS.has(key) || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  }
  const records = sessions as unknown as Record<string, unknown>[];

  // Kamus hanya untuk kolom yang semua isinya teks dan paling banyak separuhnya berbeda.
  const dictionaries: Record<string, string[]> = {};
  const indexes: Record<string, Map<string, number>> = {};
  for (const key of keys) {
    const distinct = new Map<string, number>();
    let onlyText = true;
    for (const record of records) {
      const value = record[key];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string") {
        onlyText = false;
        break;
      }
      if (!distinct.has(value)) distinct.set(value, distinct.size);
    }
    if (onlyText && distinct.size > 0 && distinct.size * 2 <= records.length) {
      dictionaries[key] = [...distinct.keys()];
      indexes[key] = distinct;
    }
  }

  const rows = records.map((record) =>
    keys.map((key) => {
      const value = record[key];
      if (value === undefined || value === null) return null;
      const index = indexes[key];
      return index ? index.get(value as string) : value;
    }),
  );
  return Object.keys(dictionaries).length > 0 ? { k: keys, r: rows, d: dictionaries } : { k: keys, r: rows };
}

export function unpackSessions(packed: PackedSessions): Session[] {
  const dictionaries = packed.d ?? {};
  return packed.r.map((row) => {
    const session: Record<string, unknown> = {};
    packed.k.forEach((key, index) => {
      const value = row[index] ?? null;
      const dictionary = dictionaries[key];
      session[key] = dictionary && typeof value === "number" ? dictionary[value] ?? null : value;
    });
    return session as unknown as Session;
  });
}
