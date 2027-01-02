import type { DriveItem, PhotoFilters, PhotoMetadata } from "./types";

const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Extracts and validates a Google Drive folder ID from either a full Drive URL
 * (including /u/1/folders/... and ?hl=ID variants) or a raw folder ID string.
 */
export function extractFolderId(urlOrId?: string | null): string | null {
  if (!urlOrId) return null;

  const trimmed = urlOrId.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (trimmed.includes("/folders/")) {
    candidate = trimmed.split("/folders/")[1]?.split("?")[0]?.split("/")[0] || "";
  }

  return DRIVE_ID_REGEX.test(candidate) ? candidate : null;
}

/**
 * Extracts a Google Drive file ID from Drive viewer/share/CDN/download URLs.
 */
export function extractDriveFileId(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const filePathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (filePathMatch?.[1] && DRIVE_ID_REGEX.test(filePathMatch[1])) {
    return filePathMatch[1];
  }

  const lh3Match = trimmed.match(
    /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i,
  );
  if (lh3Match?.[1] && DRIVE_ID_REGEX.test(lh3Match[1])) {
    return lh3Match[1];
  }

  try {
    const parsed = new URL(trimmed, "https://carifoto.local");
    const host = parsed.hostname.toLowerCase();
    if (
      host === "drive.google.com" ||
      host === "docs.google.com" ||
      host === "drive.usercontent.google.com" ||
      parsed.pathname === "/api/drive-download"
    ) {
      const idParam = parsed.searchParams.get("id");
      if (idParam && DRIVE_ID_REGEX.test(idParam)) {
        return idParam;
      }
    }
  } catch {
    // Ignore malformed URLs
  }

  return null;
}

/**
 * Builds a non-expiring Google Drive CDN image URL from a Drive file ID.
 */
export function getPermanentDrivePhotoUrl(
  fileId: string,
  size: number = 800,
): string {
  return `https://lh3.googleusercontent.com/d/${fileId}=s${size}`;
}

/**
 * Resolves a thumbnail URL for a Google Drive image item at the requested size.
 */
export function getPhotoImageUrl(
  photo: Pick<DriveItem, "id" | "thumbnailLink">,
  size: number = 800,
): string {
  if (photo.thumbnailLink) {
    return photo.thumbnailLink.replace(/=s\d+.*$/, `=s${size}`);
  }
  return getPermanentDrivePhotoUrl(photo.id, size);
}

/**
 * Parses an EXIF time string ("HH:MM:SS", "HH:MM", or "HH.MM") into minutes since midnight.
 */
export function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;

  const match = timeStr.trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }

  return hours * 60 + minutes;
}

function normalizeWhitespace(value?: string | null): string {
  return value?.trim().replace(/\s+/g, " ") || "";
}

/**
 * Splits slash-separated AI candidates (e.g. "ADV/Vario") in descending confidence order,
 * trimming whitespace and removing case-insensitive duplicates.
 */
export function splitCandidateValues(value?: string | null): string[] {
  if (!value) return [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of value.split("/")) {
    const cleaned = normalizeWhitespace(part);
    if (!cleaned) continue;

    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

/**
 * Collects unique dropdown filter options from potentially slash-separated metadata values.
 */
export function collectUniqueFilterOptions(
  values: (string | null | undefined)[],
): string[] {
  const map = new Map<string, string>();

  for (const raw of values) {
    for (const candidate of splitCandidateValues(raw)) {
      const key = candidate.toLowerCase();
      const existing = map.get(key);

      if (
        !existing ||
        (existing === existing.toLowerCase() && candidate !== key)
      ) {
        map.set(key, candidate);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "id"));
}

/**
 * Matches a scanned/filter value to an existing dropdown option case-insensitively,
 * or keeps the raw value when it represents multi-candidate slash values.
 */
export function resolveCanonicalSelectValue(
  options: string[],
  rawValue: string | null | undefined,
): string {
  const trimmed = normalizeWhitespace(rawValue);
  if (!trimmed) return "";

  const matched = options.find(
    (option) => option.toLowerCase() === trimmed.toLowerCase(),
  );
  return matched || trimmed;
}

/**
 * Ensures an active filter value (such as "Vario/ADV" from AI scan) stays selectable in `<select>`.
 */
export function withActiveSelectOption(
  options: string[],
  currentValue: string,
): string[] {
  const trimmed = normalizeWhitespace(currentValue);
  if (!trimmed) return options;
  return options.includes(trimmed) ? options : [trimmed, ...options];
}

const BRAND_PREFIX_REGEX =
  /^(?:honda|yamaha|suzuki|kawasaki|bmw|ducati|ktm|vespa|piaggio|aprilia|triumph|royal\s+enfield|harley-davidson|harley\s+davidson|harley|benelli|cfmoto|tvs|bajaj|alva)\s+/i;

const MODEL_FAMILY_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  [
    "bmw",
    "bmw gs",
    "bmw r1200",
    "bmw r1200gs",
    "bmw r1250",
    "bmw r1250gs",
    "r1200",
    "r1200gs",
    "r1250",
    "r1250gs",
    "r 1200",
    "r 1250",
    "r 1200 gs",
    "r 1250 gs",
  ],
  ["vario", "vario 110", "vario 125", "vario 150", "vario 160"],
  ["beat", "beat street", "beat deluxe", "beat pop", "beat fi"],
  ["scoopy"],
  ["pcx", "pcx 150", "pcx 160"],
  ["adv", "adv 150", "adv 160"],
  ["stylo", "stylo 160"],
  ["nmax", "nmax 155", "nmax turbo"],
  ["aerox", "aerox 155"],
  ["xmax", "xmax 250"],
  ["lexi", "lexi lx"],
  ["mio", "mio m3", "mio s", "mio z", "mio j", "mio sporty", "mio soul", "soul gt"],
  ["fazzio"],
  ["filano", "grand filano"],
  ["vespa", "vespa sprint", "vespa primavera", "vespa lx", "vespa s", "vespa gts"],
  ["vixion", "v-ixion", "vixion r"],
  ["mx king", "mx-king", "jupiter mx", "jupiter mx king"],
  ["jupiter", "jupiter z", "jupiter z1"],
  ["rx king", "rx-king", "rxk"],
  ["cb150r", "cb 150r", "cb150", "cb150x", "cb 150x"],
  ["cbr", "cbr150r", "cbr 150r", "cbr250rr", "cbr 250rr", "cbr150", "cbr250"],
  ["ninja", "ninja 250", "ninja rr", "zx25r", "zx-25r", "zx6r", "zx-6r", "zx10r"],
  ["r15", "yzf r15", "yzf-r15"],
  ["r25", "yzf r25", "yzf-r25"],
  ["mt15", "mt-15", "mt 15"],
  ["mt25", "mt-25", "mt 25"],
  ["satria", "satria fu", "satria f150"],
  ["gsx", "gsx r150", "gsx-r150", "gsx s150", "gsx-s150"],
  ["klx", "klx 150", "klx 230", "d-tracker", "dtracker"],
  ["crf", "crf 150", "crf150l", "crf 250", "crf250"],
  ["supra", "supra x", "supra x 125", "supra gtr"],
  ["revo", "revo fit", "revo x"],
  ["sonic", "sonic 150r"],
  [
    "ducati",
    "ducati monster",
    "monster",
    "ducati panigale",
    "ducati multistrada",
    "ducati scrambler",
  ],
  ["harley-davidson", "harley davidson", "harley", "sportster"],
  [
    "royal enfield",
    "royal enfield himalayan",
    "himalayan",
    "classic 350",
    "meteor 350",
    "hunter 350",
  ],
  ["ktm adventure", "ktm 250 adventure", "ktm 390 adventure"],
  ["w175", "kawasaki w175"],
  ["xsr", "xsr 155"],
  ["thunder", "thunder 125", "thunder 250"],
];

function compactModelAlnum(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const MODEL_FAMILY_MAP = (() => {
  const map = new Map<string, number>();
  MODEL_FAMILY_GROUPS.forEach((group, familyIndex) => {
    for (const alias of group) {
      const key = compactModelAlnum(alias);
      if (key) map.set(key, familyIndex);
    }
  });
  return map;
})();

function getModelFamilyId(rawModel: string): number | null {
  const full = compactModelAlnum(rawModel);
  if (MODEL_FAMILY_MAP.has(full)) return MODEL_FAMILY_MAP.get(full)!;

  const stripped = compactModelAlnum(
    rawModel.toLowerCase().replace(BRAND_PREFIX_REGEX, ""),
  );
  if (stripped && MODEL_FAMILY_MAP.has(stripped)) {
    return MODEL_FAMILY_MAP.get(stripped)!;
  }

  return null;
}

/**
 * Expands a scanned/queried bike model into safe search terms (including family aliases and brand-stripped terms)
 * for server-side SQL pre-filtering without dropping variant rows like "BMW R1250GS" vs "R1200".
 */
export function getModelFamilySearchTerms(
  rawValue?: string | null,
): string[] {
  const candidates = splitCandidateValues(rawValue);
  if (candidates.length === 0) return [];

  const seen = new Set<string>();
  const terms: string[] = [];

  const pushTerm = (term: string) => {
    const cleaned = term.replace(/[,()*%\\]/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(cleaned);
  };

  for (const candidate of candidates) {
    pushTerm(candidate);

    const stripped = candidate
      .toLowerCase()
      .replace(BRAND_PREFIX_REGEX, "")
      .trim();
    if (stripped) pushTerm(stripped);

    const familyId = getModelFamilyId(candidate);
    if (familyId !== null) {
      for (const alias of MODEL_FAMILY_GROUPS[familyId]) {
        pushTerm(alias);
      }
    }

    for (const token of candidate.split(/[^a-zA-Z0-9]+/)) {
      if (token.length >= 3 && /[a-zA-Z]/.test(token)) {
        pushTerm(token);
      }
    }
  }

  return terms;
}

function scoreSingleModelPair(dbVal: string, queryVal: string): number {
  const dbCompact = compactModelAlnum(dbVal);
  const queryCompact = compactModelAlnum(queryVal);
  if (!dbCompact || !queryCompact) return -1;
  if (dbCompact === queryCompact) return 0;

  const dbStripped = compactModelAlnum(
    dbVal.toLowerCase().replace(BRAND_PREFIX_REGEX, ""),
  );
  const queryStripped = compactModelAlnum(
    queryVal.toLowerCase().replace(BRAND_PREFIX_REGEX, ""),
  );
  if (dbStripped && queryStripped && dbStripped === queryStripped) return 0;

  const dbFamily = getModelFamilyId(dbVal);
  const queryFamily = getModelFamilyId(queryVal);
  if (dbFamily !== null && queryFamily !== null && dbFamily === queryFamily) {
    return 1;
  }

  const tokenize = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);

  const dbTokens = tokenize(dbVal);
  const queryTokens = tokenize(queryVal);
  if (dbTokens.length > 0 && queryTokens.length > 0) {
    const [shorter, longer] =
      dbTokens.length <= queryTokens.length
        ? [dbTokens, queryTokens]
        : [queryTokens, dbTokens];
    const hasAlphaToken = shorter.some((t) => /[a-z]/.test(t) && t.length >= 3);
    if (hasAlphaToken && shorter.every((t) => longer.includes(t))) {
      return 2;
    }
  }

  return -1;
}

/**
 * Scores a bike model match (-1 = no match, 0 = exact/brand-normalized, 1+ = slash/family rank).
 */
export function getBikeModelMatchScore(
  rawValue: string | null | undefined,
  selectedFilter: string,
): number {
  const queryCandidates = splitCandidateValues(selectedFilter);
  if (queryCandidates.length === 0) return 0;

  const dbCandidates = splitCandidateValues(rawValue);
  if (dbCandidates.length === 0) return -1;

  let bestScore = -1;

  for (let queryIdx = 0; queryIdx < queryCandidates.length; queryIdx += 1) {
    const queryPenalty = queryCandidates.length === 1 ? 0 : (queryIdx + 1) * 2;

    for (let dbIdx = 0; dbIdx < dbCandidates.length; dbIdx += 1) {
      const pairTier = scoreSingleModelPair(
        dbCandidates[dbIdx],
        queryCandidates[queryIdx],
      );
      if (pairTier < 0) continue;

      const dbPenalty = dbCandidates.length === 1 ? 0 : dbIdx + 1;
      const tierPenalty = pairTier * 2;
      const score = queryPenalty + dbPenalty + tierPenalty;

      if (bestScore === -1 || score < bestScore) {
        bestScore = score;
      }
    }
  }

  return bestScore;
}

/**
 * Scores a categorical attribute match (-1 = no match, 0 = 100% single match, 1+ = slash candidate rank).
 * Supports slash-separated candidates on both the stored metadata and query sides.
 */
export function getCandidateMatchScore(
  rawValue: string | null | undefined,
  selectedFilter: string,
): number {
  const queryCandidates = splitCandidateValues(selectedFilter).map((item) =>
    item.toLowerCase(),
  );
  if (queryCandidates.length === 0) return 0;

  const dbCandidates = splitCandidateValues(rawValue).map((item) =>
    item.toLowerCase(),
  );
  if (dbCandidates.length === 0) return -1;

  let bestScore = -1;

  for (let queryIdx = 0; queryIdx < queryCandidates.length; queryIdx += 1) {
    const dbIdx = dbCandidates.indexOf(queryCandidates[queryIdx]);
    if (dbIdx === -1) continue;

    const queryPenalty = queryCandidates.length === 1 ? 0 : (queryIdx + 1) * 2;
    const dbPenalty = dbCandidates.length === 1 ? 0 : dbIdx + 1;
    const score = queryPenalty + dbPenalty;

    if (bestScore === -1 || score < bestScore) {
      bestScore = score;
    }
  }

  return bestScore;
}

/**
 * Strips special characters while keeping alphanumeric characters and spaces.
 */
export function sanitizePlateSearchInput(value: string): string {
  return value.replace(/[^a-zA-Z0-9\s]/g, "").trim();
}

function scoreSinglePlate(
  singlePlate: string,
  queryTokens: string[],
  compactNeedle: string,
): number {
  const rawPlate = sanitizePlateSearchInput(singlePlate).toLowerCase();
  const plateTokens = rawPlate.split(/\s+/).filter(Boolean);
  const normalizedPlate = plateTokens.join("");
  if (!normalizedPlate) return -1;

  if (normalizedPlate === compactNeedle) return 0;
  if (plateTokens.some((token) => token === compactNeedle)) return 1;
  if (
    plateTokens.some((token) => token.startsWith(compactNeedle)) ||
    normalizedPlate.startsWith(compactNeedle)
  ) {
    return 2;
  }
  if (normalizedPlate.includes(compactNeedle)) return 3;

  if (queryTokens.length > 1) {
    let cursor = 0;
    const allInOrder = queryTokens.every((token) => {
      const idx = normalizedPlate.indexOf(token, cursor);
      if (idx === -1) return false;
      cursor = idx + token.length;
      return true;
    });
    if (allInOrder) return 4;
  }

  return -1;
}

export interface PlateMatchDetails {
  baseScore: number;
  uncertainty: number;
}

export function getPlateMatchDetails(
  plateNumber: string | null | undefined,
  query: string,
): PlateMatchDetails | null {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return { baseScore: 0, uncertainty: 0 };

  const queryCandidates = splitCandidateValues(trimmedQuery);
  if (queryCandidates.length === 0) return null;

  const dbCandidates = splitCandidateValues(plateNumber);
  if (dbCandidates.length === 0) return null;

  let best: PlateMatchDetails | null = null;

  for (let queryIdx = 0; queryIdx < queryCandidates.length; queryIdx += 1) {
    const cleanedQuery = sanitizePlateSearchInput(
      queryCandidates[queryIdx],
    ).toLowerCase();
    const queryTokens = cleanedQuery.split(/\s+/).filter(Boolean);
    const compactNeedle = queryTokens.join("");
    if (!compactNeedle) continue;

    const queryUncertainty =
      queryCandidates.length === 1 ? 0 : (queryIdx + 1) * 2;

    for (let dbIdx = 0; dbIdx < dbCandidates.length; dbIdx += 1) {
      const baseScore = scoreSinglePlate(
        dbCandidates[dbIdx],
        queryTokens,
        compactNeedle,
      );
      if (baseScore < 0) continue;

      const dbUncertainty = dbCandidates.length === 1 ? 0 : dbIdx + 1;
      const uncertainty = queryUncertainty + dbUncertainty;
      if (
        !best ||
        baseScore < best.baseScore ||
        (baseScore === best.baseScore && uncertainty < best.uncertainty)
      ) {
        best = { baseScore, uncertainty };
      }
    }
  }

  return best;
}

/** Kunci satu pencarian plat ("d  5421 " -> "D 5421"), sama di browser dan server. */
export function plateQueryKey(query: string): string {
  return query.trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * Cocok plat untuk satu foto. Di browser teks plat tidak pernah ada; yang ada hasil cocok dari
 * server (plate_match) untuk pencarian plate_match_query. Di server teks plat dipakai langsung.
 */
export function resolvePlateMatch(
  metadata: Pick<PhotoMetadata, "plate_number" | "plate_match" | "plate_match_query">,
  query: string,
): PlateMatchDetails | null {
  if (!query.trim()) return { baseScore: 0, uncertainty: 0 };
  if (metadata.plate_match_query !== undefined && metadata.plate_match_query === plateQueryKey(query)) {
    return metadata.plate_match ?? null;
  }
  return getPlateMatchDetails(metadata.plate_number, query);
}

/**
 * Scores how closely a plate number matches a user query (-1 = no match, 0 = 100% exact).
 * Supports slash-separated candidates (ranking single matches before uncertain variants),
 * partial digits (e.g. "437" matches "D 5437"), and ordered tokens (e.g. "D 437" matches "D 5437").
 */
export function getPlateMatchScore(
  plateNumber: string | null | undefined,
  query: string,
): number {
  const details = getPlateMatchDetails(plateNumber, query);
  if (!details) return -1;
  return details.baseScore * 100 + details.uncertainty;
}

/**
 * Checks whether a plate number matches a user query regardless of whitespace or casing.
 */
export function matchesPlateQuery(
  plateNumber: string | null | undefined,
  query: string,
): boolean {
  return getPlateMatchScore(plateNumber, query) >= 0;
}

/**
 * Filters Drive photos by metadata and sorts matches by descending certainty
 * (100% single-value matches first, followed by slash candidates in order).
 */
export function filterAndRankPhotos(
  drivePhotos: DriveItem[],
  photoMetadata: PhotoMetadata[],
  appliedFilters: PhotoFilters,
  metadataMap?: Map<string, PhotoMetadata>,
): DriveItem[] {
  const hasActiveFilter = Object.values(appliedFilters).some((value) =>
    value.trim(),
  );
  if (!hasActiveFilter) return drivePhotos;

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

  const plateQuery = appliedFilters.plateNumber.trim();
  const fromMinutes = parseTimeToMinutes(appliedFilters.exifTimeFrom);
  const toMinutes = parseTimeToMinutes(appliedFilters.exifTimeTo);

  const matched: {
    photo: DriveItem;
    plateBase: number;
    plateUncertainty: number;
    attributePenalty: number;
  }[] = [];

  for (const drivePhoto of sourceList) {
    const metadata = metadataByDriveId.get(drivePhoto.id);
    if (!metadata) continue;

    const plateDetails = resolvePlateMatch(metadata, plateQuery);
    if (!plateDetails) continue;

    const modelScore = getBikeModelMatchScore(
      metadata.bike_model,
      appliedFilters.bikeModel,
    );
    if (modelScore < 0) continue;

    const colorScore = getCandidateMatchScore(
      metadata.bike_color,
      appliedFilters.bikeColor,
    );
    if (colorScore < 0) continue;

    const jacketScore = getCandidateMatchScore(
      metadata.jacket_color,
      appliedFilters.jacketColor,
    );
    if (jacketScore < 0) continue;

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

    matched.push({
      photo: drivePhoto,
      plateBase: plateDetails.baseScore,
      plateUncertainty: plateDetails.uncertainty,
      attributePenalty: modelScore + colorScore + jacketScore,
    });
  }

  matched.sort((a, b) => {
    if (a.plateBase !== b.plateBase) return a.plateBase - b.plateBase;
    if (a.plateUncertainty !== b.plateUncertainty) {
      return a.plateUncertainty - b.plateUncertainty;
    }
    return a.attributePenalty - b.attributePenalty;
  });

  return matched.map((entry) => entry.photo);
}

/**
 * Sanitizes a filename for HTTP Content-Disposition attachment headers.
 */
export function sanitizeDownloadFilename(name?: string | null): string {
  const base = (name || "")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/[\r\n]/g, "")
    .trim();

  return base || "photo.jpg";
}

/** Folder "Video" yang dibuat aplikasi di dalam folder sesi (isinya folder jam berisi video). */
export function isVideoFolderName(name?: string | null): boolean {
  return (name ?? "").trim().toLowerCase() === "video";
}

/**
 * Isi folder utama sesi dibagi untuk pilihan Foto / Video:
 * - "both": ada folder Video dan ada foto (folder jam / foto lepas) → tampilkan pilihan.
 * - "videos": hanya folder Video → langsung buka video.
 * - "photos": tidak ada folder Video → tampil seperti biasa.
 */
export function splitSessionRoot<T extends { name: string }>(
  folders: T[],
  rootPhotoCount: number,
): { videoFolder: T | null; photoFolders: T[]; mode: "photos" | "videos" | "both" } {
  const videoFolder = folders.find((folder) => isVideoFolderName(folder.name)) ?? null;
  const photoFolders = folders.filter((folder) => !isVideoFolderName(folder.name));
  if (!videoFolder) return { videoFolder: null, photoFolders, mode: "photos" };
  const hasPhotos = photoFolders.length > 0 || rootPhotoCount > 0;
  return { videoFolder, photoFolders, mode: hasPhotos ? "both" : "videos" };
}

/** Folder "Video" ditaruh paling depan; urutan folder lain tidak berubah. */
export function orderFoldersVideoFirst<T extends { name: string }>(folders: T[]): T[] {
  const videoFolders = folders.filter((folder) => isVideoFolderName(folder.name));
  if (videoFolders.length === 0) return folders;
  return [...videoFolders, ...folders.filter((folder) => !isVideoFolderName(folder.name))];
}

/** Durasi video Drive ("83500" milidetik) menjadi "1:23"; kosong jika tidak ada. */
export function formatVideoDuration(durationMillis?: string | number | null): string {
  const ms = Number(durationMillis);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

/**
 * Rasio lebar/tinggi foto Drive (rotasi 90/270 ditukar). Tanpa metadata dianggap lanskap 3:2,
 * bentuk paling umum foto motoran. Dibatasi supaya panorama/potret ekstrem tidak merusak baris.
 */
export function getPhotoAspectRatio(item: {
  imageMediaMetadata?: { width?: number; height?: number; rotation?: number };
}): number {
  const meta = item.imageMediaMetadata;
  const width = Number(meta?.width);
  const height = Number(meta?.height);
  if (!width || !height) return 1.5;
  const rotated = meta?.rotation === 1 || meta?.rotation === 3;
  const ratio = rotated ? height / width : width / height;
  return Math.min(2.2, Math.max(0.55, ratio));
}

/**
 * Rasio lebar/tinggi video Drive. Video hasil aplikasi umumnya potret (9:16), jadi itu
 * bawaannya bila Drive belum punya ukuran videonya.
 */
export function getVideoAspectRatio(item: {
  videoMediaMetadata?: { width?: number; height?: number };
}): number {
  const width = Number(item.videoMediaMetadata?.width);
  const height = Number(item.videoMediaMetadata?.height);
  if (!width || !height) return 9 / 16;
  return Math.min(16 / 9, Math.max(9 / 16, width / height));
}
