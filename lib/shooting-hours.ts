// Jam motret: dibaca dari nama folder jam di Drive ("06.00 - 07.00", "23.00-00.00") atau
// dari jam EXIF foto. Fungsi murni: aman dipakai di server maupun browser.

export interface HourRange {
  /** Menit sejak 00.00. */
  start: number;
  /** Menit sejak 00.00; bisa sampai 1440 (24.00) untuk folder "23.00 - 00.00". */
  end: number;
}

const RANGE_PATTERN = /(\d{1,2})(?:[.:](\d{2}))?\s*(?:-|–|—|s\/d|sampai)\s*(\d{1,2})(?:[.:](\d{2}))?/i;

function toMinutes(hour: string, minute?: string): number | null {
  const h = Number(hour);
  const m = minute ? Number(minute) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 24 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** "07.00 - 08.00" -> { start: 420, end: 480 }; nama lain (mis. "Video") -> null. */
export function parseHourRangeFromName(name?: string | null): HourRange | null {
  const match = (name ?? "").match(RANGE_PATTERN);
  if (!match) return null;
  const start = toMinutes(match[1], match[2]);
  let end = toMinutes(match[3], match[4]);
  if (start === null || end === null || start >= 1440) return null;
  // "23.00 - 00.00": selesai tengah malam.
  if (end <= start) end += 1440;
  if (end - start > 6 * 60) return null;
  return { start, end: Math.min(end, 1440) };
}

/** Rentang dari jam awal paling pagi sampai jam akhir paling akhir; null jika kosong. */
export function combineHourRanges(ranges: Array<HourRange | null | undefined>): HourRange | null {
  const valid = ranges.filter((r): r is HourRange => Boolean(r));
  if (valid.length === 0) return null;
  return {
    start: Math.min(...valid.map((r) => r.start)),
    end: Math.max(...valid.map((r) => r.end)),
  };
}

/**
 * Rentang jam utama: rentang yang bersambung dikelompokkan, lalu dipilih kelompok dengan anggota
 * terbanyak (seri: yang paling pagi). Folder nyasar seperti "00.00 - 01.00" karena jam kamera
 * belum diset tidak ikut melebarkan rentang.
 * [joinGapMinutes]: 60 untuk folder jam (07–08 lalu 08–09 tersambung); -1 untuk sesi, yang
 * hanya digabung bila benar-benar tumpang tindih.
 */
export function mainHourCluster(
  ranges: Array<HourRange | null | undefined>,
  joinGapMinutes = 60,
): HourRange | null {
  const sorted = ranges
    .filter((r): r is HourRange => Boolean(r))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (sorted.length === 0) return null;
  const clusters: Array<{ range: HourRange; count: number }> = [];
  for (const range of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && range.start <= last.range.end + joinGapMinutes) {
      last.range = { start: last.range.start, end: Math.max(last.range.end, range.end) };
      last.count += 1;
    } else {
      clusters.push({ range: { ...range }, count: 1 });
    }
  }
  let best = clusters[0];
  for (const cluster of clusters) {
    if (cluster.count > best.count) best = cluster;
  }
  return best.range;
}

/** Jam EXIF terawal & terakhir ("06:41", "10:58") menjadi rentang per jam penuh (06.00–11.00). */
export function hourRangeFromTimes(first: number | null, last: number | null): HourRange | null {
  if (first === null || last === null) return null;
  const start = Math.floor(Math.min(first, last) / 60) * 60;
  const end = Math.min(1440, Math.ceil((Math.max(first, last) + 1) / 60) * 60);
  return { start, end };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 420 -> "07.00"; 1440 -> "24.00". */
export function formatHourMinutes(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}.${pad(minutes % 60)}`;
}

/** { start: 360, end: 660 } -> "06.00–11.00". */
export function formatHourRange(range: HourRange): string {
  return `${formatHourMinutes(range.start)}–${formatHourMinutes(range.end)}`;
}

/** Apakah rentang motret beririsan dengan jam yang dicari rider. */
export function hourRangesOverlap(range: HourRange, from: number, to: number): boolean {
  return range.start < to && range.end > from;
}
