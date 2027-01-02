import {
  getBikeModelMatchScore,
  getCandidateMatchScore,
  getModelFamilySearchTerms,
  parseTimeToMinutes,
  resolvePlateMatch,
  sanitizePlateSearchInput,
  splitCandidateValues,
} from "./drive";
import type { DriveItem, PhotoMetadata, Session } from "./types";

export const ALLOWED_VEHICLE_COLORS = [
  "Hitam",
  "Putih",
  "Abu-abu",
  "Merah",
  "Biru",
  "Hijau",
  "Kuning",
  "Oranye",
  "Ungu",
  "Pink",
] as const;

export interface ScannedVehicleJson {
  plate_number: string | null;
  bike_model: string | null;
  bike_color: string | null;
  jacket_color: string | null;
}

export interface ScanRankedPhoto {
  photo: DriveItem;
  metadata: PhotoMetadata;
  matchPercent: number;
}

export interface GlobalScanRankedPhoto {
  photo: DriveItem;
  metadata: PhotoMetadata;
  session: Session;
  matchPercent: number;
}

export const VEHICLE_SCAN_PROMPT = `You are an expert AI vehicle analyst for the 'carifoto' motorcycle photo search portal in Indonesia.
Analyze this single photo uploaded by a motorcycle rider.
Target >=80% confidence by examining the vehicle's body shape, headlamps, fairings, wheels, brand badges, rider gear, and license plate text.

GLOBAL CONFIDENCE & RANKING RULE (applies to ALL JSON fields):
- If you are near-certain (~95-100% confident), output a single clean value.
- If confidence is around 80-94% or genuinely split between 2 (maximum 3) plausible candidates, join them with \`/\` with NO spaces around the slash, ordered STRICTLY in descending confidence (most likely first, second most likely second, e.g. "Vario/ADV", "Hitam/Abu-abu", "D 6420 ZDO/D 6420 ZDQ").
- Do NOT pad with low-probability (<80% plausible) guesses. If a field is completely absent, cropped out, or unreadable (<80% confidence even for a top candidate), return null.

Extract a single valid JSON object with these properties:
1. plate_number: Indonesian vehicle license plate text in uppercase with standard spacing (e.g., "D 6420 ZDO", "B 1234 XYZ"). If 1-2 characters are ambiguous (e.g., O vs Q vs 0, B vs 8, S vs 5), output up to 2-3 full candidate plate strings separated by \`/\`, ordered most likely first (e.g., "D 6420 ZDO/D 6420 ZDQ" — do NOT use shorthand like "D 6420 ZDO/Q"). If the plate is missing, obscured, or unreadable, return null.
2. bike_model: General parent vehicle model name without sub-trims or editions (e.g., "Beat", "Vario", "Scoopy", "PCX", "ADV", "Stylo", "Nmax", "Aerox", "Xmax", "Lexi", "Mio", "Vespa", "Ninja", "CBR", "R15", "R1", "Vixion", "MX King", "CB150R", "RX-King", "Satria", "GSX", "KLX", "CRF", "Supra", "XSR", "W175", "Xenia", "Avanza", "Harley-Davidson", "BMW R1250GS", "BMW R1200GS", "Ducati Monster", "Royal Enfield" — use "Beat" for Beat Street/Deluxe, and include brand only for big bikes/cars like "BMW R1250GS", "Ducati Monster", "Harley-Davidson"). If unsure between similar models or generations (e.g., R1200GS vs R1250GS, Vario vs ADV), output up to 2-3 plausible models separated by \`/\` in descending confidence order (e.g., "BMW R1250GS/BMW R1200GS", "Vario/ADV"). Return null only if the vehicle is unrecognizable.
3. bike_color: Dominant vehicle body color chosen strictly from: [Hitam, Putih, Abu-abu, Merah, Biru, Hijau, Kuning, Oranye, Ungu, Pink]. If ambiguous due to lighting, shadow, or two-tone bodywork, combine up to 2-3 allowed colors with \`/\` in descending confidence order (e.g., "Hitam/Abu-abu").
4. jacket_color: Dominant rider jacket/top color chosen strictly from: [Hitam, Putih, Abu-abu, Merah, Biru, Hijau, Kuning, Oranye, Ungu, Pink], or null if the rider is absent or torso is not visible. If uncertain due to lighting or multi-color apparel, combine up to 2-3 allowed colors with \`/\` in descending confidence order (e.g., "Merah/Oranye").

Return ONLY raw valid JSON (no markdown code fences, no extra explanation).`;

const COLOR_ALIASES: Record<string, (typeof ALLOWED_VEHICLE_COLORS)[number]> = {
  hitam: "Hitam",
  black: "Hitam",
  putih: "Putih",
  white: "Putih",
  "abu-abu": "Abu-abu",
  "abu abu": "Abu-abu",
  abu: "Abu-abu",
  silver: "Abu-abu",
  grey: "Abu-abu",
  gray: "Abu-abu",
  merah: "Merah",
  red: "Merah",
  biru: "Biru",
  blue: "Biru",
  hijau: "Hijau",
  green: "Hijau",
  kuning: "Kuning",
  yellow: "Kuning",
  oranye: "Oranye",
  orange: "Oranye",
  oren: "Oranye",
  ungu: "Ungu",
  purple: "Ungu",
  pink: "Pink",
  "merah muda": "Pink",
};

const EMPTY_SENTINELS = new Set([
  "",
  "null",
  "none",
  "n/a",
  "na",
  "-",
  "unknown",
  "tidak ada",
  "tidak terlihat",
]);

function isMeaningfulString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return !EMPTY_SENTINELS.has(value.trim().toLowerCase());
}

function normalizePlateCandidates(value: unknown): string | null {
  if (!isMeaningfulString(value)) return null;

  const candidates = splitCandidateValues(value)
    .filter((item) => !EMPTY_SENTINELS.has(item.toLowerCase()))
    .map((item) => item.toUpperCase().replace(/\s+/g, " ").trim())
    .slice(0, 3);

  return candidates.length > 0 ? candidates.join("/") : null;
}

function normalizeModelCandidates(value: unknown): string | null {
  if (!isMeaningfulString(value)) return null;

  const candidates = splitCandidateValues(value)
    .filter((item) => !EMPTY_SENTINELS.has(item.toLowerCase()))
    .slice(0, 3);

  return candidates.length > 0 ? candidates.join("/") : null;
}

function normalizeColorCandidates(value: unknown): string | null {
  if (!isMeaningfulString(value)) return null;

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const part of splitCandidateValues(value)) {
    const mapped = COLOR_ALIASES[part.toLowerCase()];
    if (!mapped || seen.has(mapped)) continue;
    seen.add(mapped);
    normalized.push(mapped);
    if (normalized.length >= 3) break;
  }

  return normalized.length > 0 ? normalized.join("/") : null;
}

function extractJsonObjectFromText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(withoutFences);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = withoutFences.indexOf("{");
    const lastBrace = withoutFences.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = withoutFences.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(slice);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    }
  }

  throw new Error("Respons AI tidak mengandung objek JSON yang valid.");
}

/**
 * Parses and sanitizes an AI vehicle analysis payload into the canonical 4-field JSON structure.
 */
export function parseAndNormalizeVehicleScanResponse(
  raw: unknown,
): ScannedVehicleJson {
  const obj =
    typeof raw === "string"
      ? extractJsonObjectFromText(raw)
      : raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : null;

  if (!obj) {
    throw new Error("Format hasil analisis AI tidak valid.");
  }

  return {
    plate_number: normalizePlateCandidates(obj.plate_number),
    bike_model: normalizeModelCandidates(obj.bike_model),
    bike_color: normalizeColorCandidates(obj.bike_color),
    jacket_color: normalizeColorCandidates(obj.jacket_color),
  };
}

function getCategoricalMultiplier(rank: number): number {
  if (rank <= 0) return 1.0;
  if (rank === 1) return 0.92;
  if (rank === 2) return 0.86;
  if (rank === 3) return 0.8;
  if (rank === 4) return 0.74;
  return 0.68;
}

function getPlateMultiplier(baseScore: number, uncertainty: number): number {
  if (baseScore === 0) {
    return uncertainty === 0 ? 1.0 : Math.max(0.7, 0.94 - uncertainty * 0.05);
  }
  if (baseScore === 1) {
    return Math.max(0.6, 0.85 - uncertainty * 0.05);
  }
  if (baseScore === 2) {
    return Math.max(0.5, 0.72 - uncertainty * 0.04);
  }
  if (baseScore === 3) {
    return Math.max(0.4, 0.6 - uncertainty * 0.04);
  }
  return Math.max(0.35, 0.5 - uncertainty * 0.03);
}

/**
 * Computes a 0-100 match percentage between a database photo row and a scanned vehicle JSON,
 * returning -1 when the photo is incompatible.
 */
export function scorePhotoAgainstScan(
  metadata: PhotoMetadata,
  scan: ScannedVehicleJson,
): number {
  const WEIGHTS = {
    plate: 40,
    model: 30,
    bikeColor: 18,
    jacketColor: 12,
  };

  let totalWeight = 0;
  let earnedWeight = 0;
  let plateMatched = false;
  let modelMatched = false;
  let bikeColorMatched = false;
  let jacketColorMatched = false;

  if (scan.plate_number) {
    totalWeight += WEIGHTS.plate;
    const plateDetails = resolvePlateMatch(metadata, scan.plate_number);
    if (plateDetails) {
      plateMatched = true;
      earnedWeight +=
        WEIGHTS.plate *
        getPlateMultiplier(plateDetails.baseScore, plateDetails.uncertainty);
    }
  }

  if (scan.bike_model) {
    totalWeight += WEIGHTS.model;
    const modelRank = getBikeModelMatchScore(
      metadata.bike_model,
      scan.bike_model,
    );
    if (modelRank >= 0) {
      modelMatched = true;
      earnedWeight += WEIGHTS.model * getCategoricalMultiplier(modelRank);
    }
  }

  if (scan.bike_color) {
    totalWeight += WEIGHTS.bikeColor;
    const colorRank = getCandidateMatchScore(
      metadata.bike_color,
      scan.bike_color,
    );
    if (colorRank >= 0) {
      bikeColorMatched = true;
      earnedWeight += WEIGHTS.bikeColor * getCategoricalMultiplier(colorRank);
    }
  }

  if (scan.jacket_color) {
    totalWeight += WEIGHTS.jacketColor;
    const jacketRank = getCandidateMatchScore(
      metadata.jacket_color,
      scan.jacket_color,
    );
    if (jacketRank >= 0) {
      jacketColorMatched = true;
      earnedWeight += WEIGHTS.jacketColor * getCategoricalMultiplier(jacketRank);
    }
  }

  if (totalWeight === 0) return -1;

  // Guard against irrelevant noise: require matching the plate or bike model when detected.
  if (scan.plate_number && scan.bike_model) {
    if (!plateMatched && !modelMatched) return -1;
  } else if (scan.plate_number) {
    if (!plateMatched && !(bikeColorMatched && jacketColorMatched)) return -1;
  } else if (scan.bike_model) {
    if (!modelMatched) return -1;
  } else if (!bikeColorMatched && !jacketColorMatched) {
    return -1;
  }

  return Math.round((earnedWeight / totalWeight) * 100);
}

/**
 * Ranks session photos against a scanned vehicle JSON from 100% descending.
 */
export function rankPhotosByScan(
  drivePhotos: DriveItem[],
  photoMetadata: PhotoMetadata[],
  scan: ScannedVehicleJson,
  timeRange?: { exifTimeFrom?: string; exifTimeTo?: string },
  metadataMap?: Map<string, PhotoMetadata>,
): ScanRankedPhoto[] {
  const metadataByDriveId =
    metadataMap ||
    new Map(photoMetadata.map((photo) => [photo.drive_file_id, photo]));

  const sourceList: DriveItem[] =
    drivePhotos.length > 0
      ? drivePhotos
      : photoMetadata.map((meta) => ({
          id: meta.drive_file_id,
          name: meta.file_name || `${meta.drive_file_id}.jpg`,
          mimeType: "image/jpeg",
          webViewLink: `https://drive.google.com/file/d/${meta.drive_file_id}/view`,
        }));

  const fromMinutes = parseTimeToMinutes(timeRange?.exifTimeFrom);
  const toMinutes = parseTimeToMinutes(timeRange?.exifTimeTo);

  const ranked: ScanRankedPhoto[] = [];

  for (const drivePhoto of sourceList) {
    const metadata = metadataByDriveId.get(drivePhoto.id);
    if (!metadata) continue;

    const photoMinutes = parseTimeToMinutes(metadata.exif_time);
    if (
      fromMinutes !== null &&
      (photoMinutes === null || photoMinutes < fromMinutes)
    ) {
      continue;
    }
    if (
      toMinutes !== null &&
      (photoMinutes === null || photoMinutes > toMinutes)
    ) {
      continue;
    }

    const matchPercent = scorePhotoAgainstScan(metadata, scan);
    if (matchPercent < 0) continue;

    ranked.push({
      photo: drivePhoto,
      metadata,
      matchPercent,
    });
  }

  ranked.sort((a, b) => b.matchPercent - a.matchPercent);
  return ranked;
}

/**
 * Ranks photos across multiple sessions against a scanned vehicle JSON from 100% descending,
 * attaching each photo's parent session (event location and date).
 */
export function rankGlobalPhotosByScan(
  photoMetadata: PhotoMetadata[],
  sessionsById: Map<number, Session>,
  scan: ScannedVehicleJson,
): GlobalScanRankedPhoto[] {
  const ranked: GlobalScanRankedPhoto[] = [];

  for (const meta of photoMetadata) {
    const session = sessionsById.get(meta.session_id);
    if (!session) continue;

    const matchPercent = scorePhotoAgainstScan(meta, scan);
    if (matchPercent < 0) continue;

    ranked.push({
      photo: {
        id: meta.drive_file_id,
        name: meta.file_name || `${meta.drive_file_id}.jpg`,
        mimeType: "image/jpeg",
        webViewLink: `https://drive.google.com/file/d/${meta.drive_file_id}/view`,
      },
      metadata: meta,
      session,
      matchPercent,
    });
  }

  ranked.sort((a, b) => {
    if (b.matchPercent !== a.matchPercent) {
      return b.matchPercent - a.matchPercent;
    }
    const dateA = a.session.session_date?.slice(0, 10) || "";
    const dateB = b.session.session_date?.slice(0, 10) || "";
    return dateB.localeCompare(dateA);
  });

  return ranked;
}

/**
 * Builds a PostgREST `.or(...)` filter string so full-database global scans pre-filter rows
 * server-side across 60k+ photos without missing newer sessions or model family aliases.
 */
export function buildSupabaseScanOrFilter(
  scan: ScannedVehicleJson,
  options: { includePlate?: boolean } = {},
): string | null {
  const clauses: string[] = [];
  const seen = new Set<string>();

  const addClause = (column: string, rawTerm: string) => {
    const safeTerm = rawTerm
      .replace(/[,()*%\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (safeTerm.length < 2) return;

    const clause = `${column}.ilike.*${safeTerm}*`;
    const key = clause.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    clauses.push(clause);
  };

  // Kolom plat hanya bisa dibaca server. Browser mencari tanpa plat; baris yang cocok platnya
  // datang dari /api/plate-match (server memakai filter plat yang sama).
  if (options.includePlate && scan.plate_number) {
    for (const plateCandidate of splitCandidateValues(scan.plate_number)) {
      const cleaned = sanitizePlateSearchInput(plateCandidate);
      const tokens = cleaned.split(/\s+/).filter(Boolean);
      const digitTokens = tokens.filter((t) => /\d/.test(t) && t.length >= 2);
      const fallbackTokens = tokens.filter((t) => t.length >= 2);

      for (const token of digitTokens.length > 0 ? digitTokens : fallbackTokens) {
        addClause("plate_number", token);
      }
    }
  }

  if (scan.bike_model) {
    for (const modelTerm of getModelFamilySearchTerms(scan.bike_model)) {
      addClause("bike_model", modelTerm);
    }
  }

  if (!scan.bike_model || (scan.plate_number && !scan.bike_model)) {
    if (scan.bike_color) {
      for (const color of splitCandidateValues(scan.bike_color)) {
        addClause("bike_color", color);
      }
    }
    if (!scan.plate_number && scan.jacket_color) {
      for (const color of splitCandidateValues(scan.jacket_color)) {
        addClause("jacket_color", color);
      }
    }
  }

  return clauses.length > 0 ? clauses.slice(0, 40).join(",") : null;
}

/** Filter plat saja (server): sama dengan bagian plat di buildSupabaseScanOrFilter. */
export function buildPlateOnlyOrFilter(plate: string): string | null {
  return buildSupabaseScanOrFilter(
    { plate_number: plate, bike_model: null, bike_color: null, jacket_color: null },
    { includePlate: true },
  );
}
