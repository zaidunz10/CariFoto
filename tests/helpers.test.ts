import test from "node:test";
import assert from "node:assert/strict";
import {
  collectUniqueFilterOptions,
  extractDriveFileId,
  extractFolderId,
  filterAndRankPhotos,
  formatVideoDuration,
  getBikeModelMatchScore,
  getCandidateMatchScore,
  getModelFamilySearchTerms,
  getPermanentDrivePhotoUrl,
  getPhotoImageUrl,
  getPlateMatchScore,
  isVideoFolderName,
  matchesPlateQuery,
  orderFoldersVideoFirst,
  parseTimeToMinutes,
  resolveCanonicalSelectValue,
  sanitizeDownloadFilename,
  sanitizePlateSearchInput,
  splitCandidateValues,
  splitSessionRoot,
  withActiveSelectOption,
} from "../lib/drive";
import {
  buildSupabaseScanOrFilter,
  parseAndNormalizeVehicleScanResponse,
  rankGlobalPhotosByScan,
  rankPhotosByScan,
  scorePhotoAgainstScan,
} from "../lib/vehicle-scan";
import {
  buildAndroidChromeIntentUrl,
  buildDriveDownloadUrl,
  detectInAppBrowser,
} from "../lib/client-download";
import {
  buildChatThreadSummaries,
  buildLiveChatSignalForPhotos,
  buildRiderHandoffTargetUrl,
  decodeRiderHandoff,
  encodeRiderHandoff,
  doesMessageBelongToThread,
  extractCopyablePaymentTargets,
  formatMessagePreviewText,
  generateGuestRiderId,
  getOrCreateGuestRiderId,
  getChatMessageReadState,
  isRiderChatId,
  isValidChatId,
  mergeRealtimeChatMessage,
  parseChatPhotoAttachment,
  parseWhatsAppBoldSegments,
  resetRiderIdentity,
  RIDER_ID_STORAGE_KEY,
  saveRiderChatStatus,
  shouldLoadChatOnPageOpen,
} from "../lib/chat";
import {
  buildChatStorageObjectPath,
  isSupportedChatImageFile,
  normalizeChatImageFilename,
} from "../lib/chat-upload";
import {
  buildWhatsAppMessage,
  formatSessionDayDate,
  normalizeWhatsAppNumber,
} from "../lib/whatsapp";
import {
  buildAiSourceKey,
  buildBatchPlans,
  computeExportSize,
  cpuSlots,
  computeScaledDimensions,
  driveFolderIdFromLink,
  extractOpenRouterContent,
  formatExifDisplayDate,
  generateOutputFileName,
  parseAiTags,
  parseExifHourAndTime,
  parseHuntingDate,
  resolveOutputNames,
  selectSourcePhotos,
  sessionFolderName,
  sortByFileName,
} from "../lib/wm-app/rules";
import { findEmbeddedJpegs, readRawMetadata } from "../lib/wm-app/raw";
import { GeminiKeyPool, maskApiKey, normalizeGeminiKeys, type GeminiKey } from "../lib/wm-app/gemini-keys";
import { buildGeminiScanPayload, extractGeminiContent, parseGeminiRateLimit, scanWithGemini } from "../lib/wm-app/gemini";
import { VEHICLE_SCAN_PROMPT, VEHICLE_SCAN_PROMPT_GEMINI } from "../lib/wm-app/rules";
import { rawExifDate, readExif } from "../lib/wm-app/exif";
import { DEFAULT_SETTINGS, normalizeSettings } from "../lib/wm-app/settings";

test("extractFolderId handles URLs with query params, account index, and raw IDs", () => {
  assert.equal(
    extractFolderId(
      "https://drive.google.com/drive/folders/1nF5doNHxiYblP0yo50_gXkDc3xeM-USw?hl=ID",
    ),
    "1nF5doNHxiYblP0yo50_gXkDc3xeM-USw",
  );
  assert.equal(
    extractFolderId(
      "https://drive.google.com/drive/u/1/folders/1O8FMi-IQ_6Ww3hV04F4rWZavbMFv4Kla",
    ),
    "1O8FMi-IQ_6Ww3hV04F4rWZavbMFv4Kla",
  );
  assert.equal(
    extractFolderId("1rCaJk-JHAcbjDYBF74tVqr2sTLBOiDvu"),
    "1rCaJk-JHAcbjDYBF74tVqr2sTLBOiDvu",
  );
  assert.equal(extractFolderId(""), null);
  assert.equal(extractFolderId("invalid id with spaces!"), null);
});

test("getPhotoImageUrl updates size suffix or falls back to drive thumbnail", () => {
  assert.equal(
    getPhotoImageUrl(
      {
        id: "abc123",
        thumbnailLink: "https://lh3.googleusercontent.com/xyz=s220",
      },
      1200,
    ),
    "https://lh3.googleusercontent.com/xyz=s1200",
  );
  assert.equal(
    getPhotoImageUrl({ id: "abc123" }, 800),
    "https://lh3.googleusercontent.com/d/abc123=s800",
  );
});

test("parseTimeToMinutes validates EXIF times", () => {
  assert.equal(parseTimeToMinutes("06:57:25"), 6 * 60 + 57);
  assert.equal(parseTimeToMinutes("07.15"), 7 * 60 + 15);
  assert.equal(parseTimeToMinutes("25:00"), null);
  assert.equal(parseTimeToMinutes(null), null);
});

test("plate sanitization, partial/token matching, and relevance scoring work cleanly", () => {
  assert.equal(sanitizePlateSearchInput("D 5421, (test)*"), "D 5421 test");
  assert.equal(matchesPlateQuery("D 5437 XY", "437"), true);
  assert.equal(matchesPlateQuery("D 4370 AB", "437"), true);
  assert.equal(matchesPlateQuery("D 5437 XY", "D 437"), true);
  assert.equal(matchesPlateQuery("B 4370 D", "D 437"), false);
  assert.equal(matchesPlateQuery("D 2298 LK", "d2298"), true);
  assert.equal(matchesPlateQuery("D 2298 LK", "B 1234"), false);
  assert.equal(matchesPlateQuery("D 5437 XY", "!!!"), false);

  const exactPlateScore = getPlateMatchScore("D 437 XY", "437");
  const prefixTokenScore = getPlateMatchScore("D 4370 AB", "437");
  const substringScore = getPlateMatchScore("D 5437 XY", "437");
  const orderedTokenScore = getPlateMatchScore("D 5437 XY", "D 437");
  assert.ok(exactPlateScore < prefixTokenScore);
  assert.ok(prefixTokenScore < substringScore);
  assert.ok(substringScore < orderedTokenScore);
});

test("sanitizeDownloadFilename removes unsafe characters", () => {
  assert.equal(sanitizeDownloadFilename('IMG_1473?.jpg\r\n'), "IMG_1473_.jpg");
  assert.equal(sanitizeDownloadFilename(""), "photo.jpg");
});

test("whatsapp helpers normalize Indonesian numbers and build order message", () => {
  assert.equal(normalizeWhatsAppNumber("0823-3339-6987"), "6282333396987");
  assert.equal(normalizeWhatsAppNumber("+62 857 5958 2599"), "6285759582599");
  assert.equal(normalizeWhatsAppNumber(""), "");
  // Without 0/62 prefix: must not become a +81 (Japan) number.
  assert.equal(normalizeWhatsAppNumber("82333396987"), "6282333396987");
  assert.equal(normalizeWhatsAppNumber("+62 0823 3339 6987"), "6282333396987");
  assert.equal(normalizeWhatsAppNumber("0062 823 3339 6987"), "6282333396987");
  assert.equal(normalizeWhatsAppNumber("62-62-0823"), "");
  assert.equal(normalizeWhatsAppNumber("12345"), "");

  assert.ok(formatSessionDayDate("2026-11-22").includes("2026"));

  const msg = buildWhatsAppMessage({
    sessionLocation: "Ciwidey",
    sessionDate: "2026-11-22",
    instagramLink: "@aston.pein",
    currentSubfolder: "07:00",
    photos: [{ id: "1", name: "IMG_1473.JPG" }],
  });
  assert.ok(msg.includes("@aston.pein"));
  assert.ok(msg.includes("Ciwidey"));
  assert.ok(msg.includes("07:00"));
  assert.ok(msg.includes("IMG_1473.JPG"));
});

test("video helpers: folder order, duration, and WA order message with videos", () => {
  const folders = [
    { id: "a", name: "07.00 - 08.00" },
    { id: "v", name: "Video" },
    { id: "b", name: "08.00 - 09.00" },
  ];
  assert.deepEqual(orderFoldersVideoFirst(folders).map((f) => f.id), ["v", "a", "b"]);
  assert.deepEqual(orderFoldersVideoFirst([{ id: "a", name: "07.00 - 08.00" }]).map((f) => f.id), ["a"]);
  assert.equal(isVideoFolderName(" video "), true);
  assert.equal(isVideoFolderName("Video Lama"), false);

  // Pilihan Foto / Video di halaman sesi
  const split = splitSessionRoot(folders, 0);
  assert.equal(split.mode, "both");
  assert.equal(split.videoFolder?.id, "v");
  assert.deepEqual(split.photoFolders.map((f) => f.id), ["a", "b"]);
  assert.equal(splitSessionRoot([{ id: "v", name: "Video" }], 0).mode, "videos");
  assert.equal(splitSessionRoot([{ id: "v", name: "Video" }], 12).mode, "both");
  assert.equal(splitSessionRoot([{ id: "a", name: "07.00 - 08.00" }], 0).mode, "photos");

  assert.equal(formatVideoDuration("83500"), "1:24");
  assert.equal(formatVideoDuration(5000), "0:05");
  assert.equal(formatVideoDuration("3723000"), "1:02:03");
  assert.equal(formatVideoDuration(undefined), "");
  assert.equal(formatVideoDuration("abc"), "");

  const base = {
    sessionLocation: "Ciwidey",
    sessionDate: "2026-11-22",
    instagramLink: "@aston.pein",
    currentSubfolder: "07.00 - 08.00",
  };
  const photosOnly = buildWhatsAppMessage({ ...base, photos: [{ id: "1", name: "IMG_1.JPG" }] });
  assert.equal(
    photosOnly,
    buildWhatsAppMessage({ ...base, photos: [{ id: "1", name: "IMG_1.JPG" }], videos: [] }),
  );
  assert.ok(photosOnly.includes("pesan/beli foto jepretan di"));
  assert.ok(!photosOnly.includes("🎬"));

  const videosOnly = buildWhatsAppMessage({ ...base, photos: [], videos: [{ id: "v1", name: "KLIP_1.mp4" }] });
  assert.ok(videosOnly.includes("pesan/beli video di"));
  assert.ok(videosOnly.includes("🎬 Daftar Video (1 video):\n1. *KLIP_1.mp4*"));
  assert.ok(!videosOnly.includes("Daftar Foto"));

  const both = buildWhatsAppMessage({
    ...base,
    photos: [{ id: "1", name: "IMG_1.JPG" }],
    videos: [{ id: "v1", name: "KLIP_1.mp4" }, { id: "v2", name: "KLIP_2.mp4" }],
  });
  assert.ok(both.includes("pesan/beli foto & video di"));
  assert.ok(both.indexOf("📄 Daftar Foto") < both.indexOf("🎬 Daftar Video (2 video)"));
});

test("slash-separated AI candidates split, populate dropdowns, and rank 100% matches first", () => {
  assert.deepEqual(splitCandidateValues(" ADV / Vario / adv "), [
    "ADV",
    "Vario",
  ]);
  assert.deepEqual(splitCandidateValues(null), []);

  assert.deepEqual(
    collectUniqueFilterOptions(["adv/vario", "Vario", "PCX/ADV", null]),
    ["ADV", "PCX", "Vario"],
  );

  assert.equal(getCandidateMatchScore("Vario", "vario"), 0);
  assert.equal(getCandidateMatchScore("Vario/ADV", "Vario"), 1);
  assert.equal(getCandidateMatchScore("ADV/Vario", "Vario"), 2);
  assert.equal(getCandidateMatchScore("Beat/Mio", "Vario"), -1);

  assert.equal(matchesPlateQuery("D 6420 ZDO/D 6420 ZDQ", "ZDO"), true);
  assert.equal(matchesPlateQuery("D 6420 ZDO/D 6420 ZDQ", "D 6420 ZDQ"), true);
  assert.ok(
    getPlateMatchScore("D 6420 ZDO", "D 6420 ZDO") <
      getPlateMatchScore("D 6420 ZDO/D 6420 ZDQ", "D 6420 ZDO"),
  );
  assert.ok(
    getPlateMatchScore("D 6420 ZDO/D 6420 ZDQ", "D 6420 ZDO") <
      getPlateMatchScore("D 6420 ZDQ/D 6420 ZDO", "D 6420 ZDO"),
  );

  const drivePhotos = [
    { id: "p-second", name: "IMG_01.jpg", mimeType: "image/jpeg" },
    { id: "p-first", name: "IMG_02.jpg", mimeType: "image/jpeg" },
    { id: "p-perfect", name: "IMG_03.jpg", mimeType: "image/jpeg" },
    { id: "p-other", name: "IMG_04.jpg", mimeType: "image/jpeg" },
  ];

  const metadata = [
    {
      id: 1,
      session_id: 1,
      drive_file_id: "p-second",
      plate_number: "D 6420 ZDQ/D 6420 ZDO",
      bike_model: "ADV/Vario",
      bike_color: "Hitam/Abu-abu",
      jacket_color: "Merah",
      exif_time: "07:10:00",
    },
    {
      id: 2,
      session_id: 1,
      drive_file_id: "p-first",
      plate_number: "D 6420 ZDO/D 6420 ZDQ",
      bike_model: "Vario/ADV",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:11:00",
    },
    {
      id: 3,
      session_id: 1,
      drive_file_id: "p-perfect",
      plate_number: "D 6420 ZDO",
      bike_model: "Vario",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:12:00",
    },
    {
      id: 4,
      session_id: 1,
      drive_file_id: "p-other",
      plate_number: "B 9999 XYZ",
      bike_model: "Beat",
      bike_color: "Putih",
      jacket_color: "Biru",
      exif_time: "07:13:00",
    },
  ];

  const byModel = filterAndRankPhotos(drivePhotos, metadata, {
    plateNumber: "",
    bikeModel: "Vario",
    bikeColor: "",
    jacketColor: "",
    exifTimeFrom: "",
    exifTimeTo: "",
  });
  assert.deepEqual(
    byModel.map((p) => p.id),
    ["p-perfect", "p-first", "p-second"],
  );

  const byPlateAndColor = filterAndRankPhotos(drivePhotos, metadata, {
    plateNumber: "D 6420 ZDO",
    bikeModel: "",
    bikeColor: "Hitam",
    jacketColor: "",
    exifTimeFrom: "",
    exifTimeTo: "",
  });
  assert.deepEqual(
    byPlateAndColor.map((p) => p.id),
    ["p-perfect", "p-first", "p-second"],
  );

  // Query-side slash candidates should also match and prioritize primary choice
  const bySlashQuery = filterAndRankPhotos(drivePhotos, metadata, {
    plateNumber: "",
    bikeModel: "Vario/Beat",
    bikeColor: "",
    jacketColor: "",
    exifTimeFrom: "",
    exifTimeTo: "",
  });
  assert.deepEqual(
    bySlashQuery.map((p) => p.id),
    ["p-perfect", "p-first", "p-second", "p-other"],
  );

  assert.equal(resolveCanonicalSelectValue(["ADV", "Vario"], "vario"), "Vario");
  assert.deepEqual(withActiveSelectOption(["ADV", "Vario"], "Vario/ADV"), [
    "Vario/ADV",
    "ADV",
    "Vario",
  ]);
});

test("vehicle scan parser and descending match ranking work end-to-end", () => {
  const parsed = parseAndNormalizeVehicleScanResponse(
    '```json\n{"plate_number":" d 6420 zdo / d 6420 zdq ","bike_model":"Vario/ADV","bike_color":"hitam/grey/invalidcolor","jacket_color":"tidak terlihat"}\n```',
  );
  assert.deepEqual(parsed, {
    plate_number: "D 6420 ZDO/D 6420 ZDQ",
    bike_model: "Vario/ADV",
    bike_color: "Hitam/Abu-abu",
    jacket_color: null,
  });

  const scan = {
    plate_number: "D 6420 ZDO",
    bike_model: "Vario",
    bike_color: "Hitam",
    jacket_color: "Merah",
  };

  const drivePhotos = [
    { id: "only-model", name: "IMG_1.jpg", mimeType: "image/jpeg" },
    { id: "slash-model", name: "IMG_2.jpg", mimeType: "image/jpeg" },
    { id: "perfect", name: "IMG_3.jpg", mimeType: "image/jpeg" },
    { id: "wrong-bike", name: "IMG_4.jpg", mimeType: "image/jpeg" },
  ];

  const metadata = [
    {
      id: 1,
      session_id: 1,
      drive_file_id: "only-model",
      plate_number: null,
      bike_model: "Vario",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:05:00",
    },
    {
      id: 2,
      session_id: 1,
      drive_file_id: "slash-model",
      plate_number: "D 6420 ZDO",
      bike_model: "ADV/Vario",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:06:00",
    },
    {
      id: 3,
      session_id: 1,
      drive_file_id: "perfect",
      plate_number: "D 6420 ZDO",
      bike_model: "Vario",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:07:00",
    },
    {
      id: 4,
      session_id: 1,
      drive_file_id: "wrong-bike",
      plate_number: "B 1111 AA",
      bike_model: "Beat",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:08:00",
    },
  ];

  assert.equal(scorePhotoAgainstScan(metadata[2], scan), 100);
  assert.equal(scorePhotoAgainstScan(metadata[3], scan), -1);

  const ranked = rankPhotosByScan(drivePhotos, metadata, scan);
  assert.deepEqual(
    ranked.map((item) => item.photo.id),
    ["perfect", "slash-model", "only-model"],
  );
  assert.equal(ranked[0].matchPercent, 100);
  assert.ok(ranked[0].matchPercent > ranked[1].matchPercent);
  assert.ok(ranked[1].matchPercent > ranked[2].matchPercent);
});

test("global scan ranks across scoped event/date or attaches event and date globally", () => {
  const sessions = [
    { id: 10, location: "Ciwidey", session_date: "2026-11-29" },
    { id: 11, location: "Ciwidey", session_date: "2026-11-29" },
    { id: 12, location: "Ciwidey", session_date: "2026-11-22" },
    { id: 13, location: "Pangalengan", session_date: "2026-11-28" },
  ];

  const photoMetadata = [
    {
      id: 101,
      session_id: 10,
      drive_file_id: "cw-29-a",
      file_name: "CW1.jpg",
      plate_number: "D 6420 ZDO",
      bike_model: "Aerox",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:05:00",
    },
    {
      id: 102,
      session_id: 11,
      drive_file_id: "cw-29-b",
      file_name: "CW2.jpg",
      plate_number: "D 6420 ZDO",
      bike_model: "Aerox/Vario",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:10:00",
    },
    {
      id: 103,
      session_id: 12,
      drive_file_id: "cw-22-a",
      file_name: "CW3.jpg",
      plate_number: null,
      bike_model: "Aerox",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "07:15:00",
    },
    {
      id: 104,
      session_id: 13,
      drive_file_id: "pg-28-a",
      file_name: "PG1.jpg",
      plate_number: "D 6420 ZDO",
      bike_model: "Aerox",
      bike_color: "Hitam",
      jacket_color: "Merah",
      exif_time: "08:00:00",
    },
  ];

  const scan = {
    plate_number: "D 6420 ZDO",
    bike_model: "Aerox",
    bike_color: "Hitam",
    jacket_color: "Merah",
  };

  // 1. Scoped to Ciwidey tanggal 29 (sessions 10 & 11 only)
  const ciwidey29Map = new Map(
    sessions.slice(0, 2).map((session) => [session.id, session]),
  );
  const ciwidey29Ranked = rankGlobalPhotosByScan(
    photoMetadata,
    ciwidey29Map,
    scan,
  );
  assert.deepEqual(
    ciwidey29Ranked.map((item) => item.photo.id),
    ["cw-29-a", "cw-29-b"],
  );
  assert.equal(ciwidey29Ranked[0].matchPercent, 100);
  assert.ok(ciwidey29Ranked[0].matchPercent > ciwidey29Ranked[1].matchPercent);

  // 2. Full global without event/date filter -> attaches event and date across all sessions
  const allMap = new Map(sessions.map((session) => [session.id, session]));
  const globalRanked = rankGlobalPhotosByScan(photoMetadata, allMap, scan);
  assert.deepEqual(
    globalRanked.map((item) => ({
      id: item.photo.id,
      location: item.session.location,
      date: item.session.session_date,
      percent: item.matchPercent,
    })),
    [
      { id: "cw-29-a", location: "Ciwidey", date: "2026-11-29", percent: 100 },
      {
        id: "pg-28-a",
        location: "Pangalengan",
        date: "2026-11-28",
        percent: 100,
      },
      { id: "cw-29-b", location: "Ciwidey", date: "2026-11-29", percent: 98 },
      { id: "cw-22-a", location: "Ciwidey", date: "2026-11-22", percent: 60 },
    ],
  );
});

test("bike model matching handles brand prefixes, punctuation, and model families safely", () => {
  assert.equal(getBikeModelMatchScore("V-Ixion", "Vixion"), 0);
  assert.equal(getBikeModelMatchScore("Yamaha NMAX", "Nmax"), 0);
  assert.equal(getBikeModelMatchScore("RX-King", "RX King"), 0);
  assert.equal(getBikeModelMatchScore("Royal Enfield Himalayan", "Himalayan"), 0);

  assert.ok(getBikeModelMatchScore("BMW R1250GS", "R1200") > 0);
  assert.ok(
    getBikeModelMatchScore("BMW R1250GS", "BMW R1250GS") <
      getBikeModelMatchScore("BMW R1250GS", "R1200"),
  );
  assert.equal(getBikeModelMatchScore("R15", "R1"), -1);
  assert.equal(getBikeModelMatchScore("CBR", "CB"), -1);
  assert.equal(getBikeModelMatchScore("Honda Blade", "Honda Supra"), -1);

  const bmwMatch = scorePhotoAgainstScan(
    {
      id: 106439,
      session_id: 465,
      drive_file_id: "123",
      plate_number: null,
      bike_model: "BMW R1250GS",
      bike_color: "Biru",
      jacket_color: "Hitam",
    },
    {
      plate_number: null,
      bike_model: "R1200",
      bike_color: "Biru",
      jacket_color: "Biru",
    },
  );
  assert.ok(bmwMatch > 0 && bmwMatch < 100);

  const bmwTerms = getModelFamilySearchTerms("BMW R1200GS/BMW R1250GS");
  assert.ok(bmwTerms.includes("bmw r1250gs") || bmwTerms.includes("BMW R1250GS"));
  assert.ok(bmwTerms.includes("r1200"));

  const orFilter = buildSupabaseScanOrFilter({
    plate_number: "D 6420 ZDO",
    bike_model: "BMW R1200GS/BMW R1250GS",
    bike_color: "Biru",
    jacket_color: "Biru",
  });
  // Browser tidak boleh menyaring kolom plat (hanya server yang bisa membacanya).
  assert.ok(!orFilter?.includes("plate_number"));
  assert.ok(orFilter?.toLowerCase().includes("bike_model.ilike.*bmw r1250gs*"));
  const serverFilter = buildSupabaseScanOrFilter(
    { plate_number: "D 6420 ZDO", bike_model: "BMW R1200GS/BMW R1250GS", bike_color: "Biru", jacket_color: "Biru" },
    { includePlate: true },
  );
  assert.ok(serverFilter?.includes("plate_number.ilike.*6420*"));
});

test("in-app browser detection and Chrome intent URLs handle Instagram Android/iOS", () => {
  const igAndroid = detectInAppBrowser(
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 310.0.0.35.109",
  );
  assert.equal(igAndroid.isInApp, true);
  assert.equal(igAndroid.isInstagram, true);
  assert.equal(igAndroid.isAndroid, true);
  assert.equal(igAndroid.isIOS, false);
  assert.equal(igAndroid.appName, "Instagram");

  const igIOS = detectInAppBrowser(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 Instagram 310.0.0.21.109 (iPhone15,2; iOS 17_2)",
  );
  assert.equal(igIOS.isInApp, true);
  assert.equal(igIOS.isInstagram, true);
  assert.equal(igIOS.isIOS, true);
  assert.equal(igIOS.isAndroid, false);

  const normalChrome = detectInAppBrowser(
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
  );
  assert.equal(normalChrome.isInApp, false);

  const intent = buildAndroidChromeIntentUrl("https://carifoto.id/session/465?foo=1");
  assert.ok(intent?.startsWith("intent://carifoto.id/session/465?foo=1#Intent;scheme=https;package=com.android.chrome;"));
  assert.equal(buildAndroidChromeIntentUrl("javascript:alert(1)"), null);

  assert.equal(
    buildDriveDownloadUrl("abc123", "DSC_0578.JPG", true),
    "/api/drive-download?id=abc123&name=DSC_0578.JPG&inline=1",
  );
});

test("live chat helpers filter threads and reconcile realtime messages", () => {
  assert.equal(isValidChatId("rider_abc123"), true);
  assert.equal(isValidChatId("   "), false);
  assert.equal(isValidChatId(null), false);

  const activeSession = { id: 465, photographer_id: "zdnsyh10@gmail.com" };
  const myRiderId = "rider_m1abc_xyz";

  assert.equal(
    doesMessageBelongToThread(
      {
        id: 1,
        session_id: 465,
        sender_type: "RIDER",
        sender_name: "Rider Sunmori",
        sender_id: myRiderId,
        receiver_id: "zdnsyh10@gmail.com",
        message_text: "Halo kak",
        photo_url: null,
        created_at: "2026-12-01T01:00:00.000Z",
      },
      activeSession,
      myRiderId,
    ),
    true,
  );

  assert.equal(
    doesMessageBelongToThread(
      {
        id: 2,
        session_id: 465,
        sender_type: "PHOTOGRAPHER",
        sender_name: "Fotografer",
        sender_id: "zdnsyh10@gmail.com",
        receiver_id: myRiderId,
        message_text: "Siap kak!",
        photo_url: null,
        created_at: "2026-12-01T01:00:05.000Z",
      },
      activeSession,
      myRiderId,
    ),
    true,
  );

  // Different session or different rider must be excluded
  assert.equal(
    doesMessageBelongToThread(
      {
        id: 3,
        session_id: 999,
        sender_type: "PHOTOGRAPHER",
        sender_name: "Fotografer",
        sender_id: "zdnsyh10@gmail.com",
        receiver_id: myRiderId,
        message_text: "Salah sesi",
      },
      activeSession,
      myRiderId,
    ),
    false,
  );

  assert.equal(
    doesMessageBelongToThread(
      {
        id: 4,
        session_id: 465,
        sender_type: "RIDER",
        sender_name: "Rider Lain",
        sender_id: "rider_other",
        receiver_id: "zdnsyh10@gmail.com",
        message_text: "Pesan orang lain",
      },
      activeSession,
      myRiderId,
    ),
    false,
  );

  // Optimistic reconciliation + chronological order + ID deduplication
  const optimisticMsg = {
    id: "temp_1",
    session_id: 465,
    sender_type: "RIDER" as const,
    sender_name: "Rider Sunmori",
    sender_id: myRiderId,
    receiver_id: "zdnsyh10@gmail.com",
    message_text: "Mau foto DSC_0578",
    photo_url: "https://lh3.googleusercontent.com/d/abc123=s800",
    created_at: "2026-12-01T01:00:00.000Z",
  };
  const confirmedMsg = {
    ...optimisticMsg,
    id: 101,
    created_at: "2026-12-01T01:00:01.000Z",
  };
  const replyMsg = {
    id: 102,
    session_id: 465,
    sender_type: "PHOTOGRAPHER" as const,
    sender_name: "Zaidun",
    sender_id: "zdnsyh10@gmail.com",
    receiver_id: myRiderId,
    message_text: "File ready kak",
    photo_url: null,
    created_at: "2026-12-01T01:00:04.000Z",
  };

  let merged = mergeRealtimeChatMessage([optimisticMsg], confirmedMsg);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 101);

  merged = mergeRealtimeChatMessage(merged, replyMsg);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].sender_type, "PHOTOGRAPHER");

  // Duplicate delivery of same ID should not create duplicates
  merged = mergeRealtimeChatMessage(merged, {
    ...replyMsg,
    message_text: "File ready kak (edited)",
  });
  assert.equal(merged.length, 2);
  assert.equal(merged[1].message_text, "File ready kak (edited)");
});

test("parseChatPhotoAttachment converts Google Drive viewer & doc URLs to direct CDN previews and filenames", () => {
  const driveDocUrl =
    "https://drive.google.com/file/d/1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q/view#doc=IMG_8211.JPG";
  assert.equal(
    extractDriveFileId(driveDocUrl),
    "1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q",
  );
  assert.equal(
    getPermanentDrivePhotoUrl("1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q", 800),
    "https://lh3.googleusercontent.com/d/1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q=s800",
  );

  const parsedDoc = parseChatPhotoAttachment(driveDocUrl, "📄 IMG_8211.JPG");
  assert.ok(parsedDoc);
  assert.equal(parsedDoc.driveFileId, "1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q");
  assert.equal(parsedDoc.filename, "IMG_8211.JPG");
  assert.equal(
    parsedDoc.previewUrl,
    "https://lh3.googleusercontent.com/d/1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q=s800",
  );
  assert.equal(
    parsedDoc.fullPreviewUrl,
    "https://lh3.googleusercontent.com/d/1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q=s1600",
  );
  assert.ok(
    parsedDoc.fallbackPreviewUrls.includes(
      "/api/drive-download?id=1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q&name=IMG_8211.JPG&inline=1",
    ),
  );

  const openQueryUrl = "https://drive.google.com/open?id=xyz987ABC";
  const parsedQuery = parseChatPhotoAttachment(
    openQueryUrl,
    "Ini fotonya DSC_0100.JPG",
  );
  assert.ok(parsedQuery);
  assert.equal(parsedQuery.driveFileId, "xyz987ABC");
  assert.equal(parsedQuery.filename, "DSC_0100.JPG");

  const directUrl = "https://cdn.example.com/uploads/rider-photo.jpg";
  const parsedDirect = parseChatPhotoAttachment(directUrl, "Lampiran");
  assert.ok(parsedDirect);
  assert.equal(parsedDirect.driveFileId, null);
  assert.equal(parsedDirect.previewUrl, directUrl);

  const waInApp = detectInAppBrowser(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/21C62 WhatsApp/2.24.1",
  );
  assert.equal(waInApp.isInApp, true);
  assert.equal(waInApp.appName, "WhatsApp");
});

test("buildChatThreadSummaries groups multi-session messages by photographer with unread counts", () => {
  const sessions = [
    {
      id: 700,
      location: "Ciwidey",
      instagram_link: "NTPROJECT72",
      photographer_id: "nt@example.com",
    },
    {
      id: 463,
      location: "Ciwidey",
      instagram_link: "zaidun_photo",
      photographer_id: "zdnsyh10@gmail.com",
    },
  ];

  const messages = [
    {
      id: 10,
      session_id: 700,
      sender_type: "RIDER" as const,
      sender_name: "zaidun",
      sender_id: "rider_1",
      receiver_id: "nt@example.com",
      message_text: "Halo min",
      photo_url: null,
      created_at: "2026-12-01T08:00:00.000Z",
    },
    {
      id: 11,
      session_id: 463,
      sender_type: "RIDER" as const,
      sender_name: "zaidun",
      sender_id: "rider_1",
      receiver_id: "zdnsyh10@gmail.com",
      message_text: "Halo kak",
      photo_url: null,
      created_at: "2026-12-01T08:10:00.000Z",
    },
    {
      id: 12,
      session_id: 463,
      sender_type: "PHOTOGRAPHER" as const,
      sender_name: "zdn syh",
      sender_id: "zdnsyh10@gmail.com",
      receiver_id: "rider_1",
      message_text: "📄 IMG_8211.JPG",
      photo_url:
        "https://drive.google.com/file/d/1n-l5bb_T6FiKVDDFPmJ6UNsgJiCPRB4q/view#doc=IMG_8211.JPG",
      created_at: "2026-12-01T08:29:00.000Z",
    },
    {
      id: 13,
      session_id: 999,
      sender_type: "PHOTOGRAPHER" as const,
      sender_name: "Bang Sunmori",
      sender_id: "sunmori@example.com",
      receiver_id: "rider_1",
      message_text: "Ready HD ya kak",
      photo_url: null,
      created_at: "2026-12-01T08:15:00.000Z",
    },
  ];

  // When on Global Inbox (no activeViewedSessionId), latest reply (session 463 zdn syh) sorts first
  const inbox = buildChatThreadSummaries(messages, sessions, {}, null);
  assert.equal(inbox.length, 3);
  assert.equal(inbox[0].sessionId, 463);
  assert.equal(inbox[0].photographerLabel, "zdn syh (@zaidun_photo)");
  assert.equal(inbox[0].unreadCount, 1);
  assert.equal(formatMessagePreviewText(inbox[0].lastMessage), "📷 IMG_8211.JPG");

  // Session missing from initial sessions prop still appears cleanly with photographer name
  assert.equal(inbox[1].sessionId, 999);
  assert.equal(inbox[1].photographerLabel, "Bang Sunmori");
  assert.equal(inbox[1].unreadCount, 1);

  assert.equal(inbox[2].sessionId, 700);
  assert.equal(inbox[2].unreadCount, 0);

  // Actively viewing session 463 suppresses unread count on 463 while preserving 999 unread
  const whileViewing463 = buildChatThreadSummaries(messages, sessions, {}, 463);
  assert.equal(whileViewing463[0].unreadCount, 0);
  assert.equal(whileViewing463[1].unreadCount, 1);

  assert.equal(buildLiveChatSignalForPhotos([], 463), null);

  const singleSignal = buildLiveChatSignalForPhotos(
    [{ id: "abc111", name: "IMG_0007.JPG" }],
    {
      sessionId: 463,
      sessionLocation: "Ciwidey",
      sessionDate: "2026-12-01",
      instagramLink: "zaidun_photo",
      currentSubfolder: "08.00 - 09.00",
    },
  );
  assert.ok(singleSignal);
  assert.equal(singleSignal.photoCount, 1);
  assert.equal(
    singleSignal.photoUrl,
    "https://lh3.googleusercontent.com/d/abc111=s800",
  );
  assert.equal(
    singleSignal.prefillText,
    buildWhatsAppMessage({
      sessionLocation: "Ciwidey",
      sessionDate: "2026-12-01",
      instagramLink: "zaidun_photo",
      currentSubfolder: "08.00 - 09.00",
      photos: [{ id: "abc111", name: "IMG_0007.JPG" }],
    }),
  );

  const multiSignal = buildLiveChatSignalForPhotos(
    [
      { id: "abc111", name: "IMG_0007.JPG" },
      { id: "def222", name: "IMG_0012.JPG" },
      { id: "ghi333", name: "IMG_0018.JPG" },
    ],
    {
      sessionId: 463,
      sessionLocation: "Ciwidey",
      sessionDate: "2026-12-01",
      instagramLink: "zaidun_photo",
    },
  );
  assert.ok(multiSignal);
  assert.equal(multiSignal.sessionId, 463);
  assert.equal(multiSignal.photoCount, 3);
  assert.equal(
    multiSignal.photoUrl,
    "https://lh3.googleusercontent.com/d/abc111=s800",
  );
  assert.equal(
    multiSignal.prefillText,
    buildWhatsAppMessage({
      sessionLocation: "Ciwidey",
      sessionDate: "2026-12-01",
      instagramLink: "zaidun_photo",
      photos: [
        { id: "abc111", name: "IMG_0007.JPG" },
        { id: "def222", name: "IMG_0012.JPG" },
        { id: "ghi333", name: "IMG_0018.JPG" },
      ],
    }),
  );

  const paymentReply =
    "Halo Kak! 📸\n\n💰 *Daftar Harga Foto Resmi:*\n• 1 Foto: Rp 20.000\n\n💳 *Informasi Pembayaran:*\n• Bank: BCA\n• No. Rekening: 123456789\n• Bank: BRI\n• No. Rekening: 0123.01.004567.53.2\n• DANA: 0812-3456-7890\n• Atas Nama: Zidan Syahid";
  const extractedTargets = extractCopyablePaymentTargets(paymentReply);
  assert.deepEqual(extractedTargets, [
    { label: "No. Rek (BCA)", value: "123456789" },
    { label: "No. Rek (BRI)", value: "012301004567532" },
    { label: "DANA", value: "081234567890" },
  ]);

  assert.deepEqual(
    parseWhatsAppBoldSegments("Lokasi: *Ciwidey* jam *08.00*"),
    [
      { text: "Lokasi: ", bold: false },
      { text: "Ciwidey", bold: true },
      { text: " jam ", bold: false },
      { text: "08.00", bold: true },
    ],
  );
});

test("chat image upload helpers validate files, normalize filenames, and parse inline/storage URLs", () => {
  assert.equal(
    isSupportedChatImageFile({ name: "bukti-tf.png", type: "image/png" }),
    true,
  );
  assert.equal(
    isSupportedChatImageFile({ name: "photo.HEIC", type: "" }),
    true,
  );
  assert.equal(
    isSupportedChatImageFile({ name: "notes.pdf", type: "application/pdf" }),
    false,
  );

  assert.equal(normalizeChatImageFilename("Bukti Transfer.png"), "Bukti Transfer.jpg");
  assert.equal(
    buildChatStorageObjectPath(599, "rider_abc", "Bukti BCA.png", 1700000000),
    "599/rider_abc/1700000000-Bukti_BCA.jpg",
  );

  const inlineParsed = parseChatPhotoAttachment(
    "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    "📷 bukti-bca.jpg",
  );
  assert.ok(inlineParsed);
  assert.equal(inlineParsed.driveFileId, null);
  assert.equal(inlineParsed.filename, "bukti-bca.jpg");
  assert.equal(
    formatMessagePreviewText({
      photo_url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
      message_text: "📷 bukti-bca.jpg",
    }),
    "📷 bukti-bca.jpg",
  );

  const storageParsed = parseChatPhotoAttachment(
    "https://example.supabase.co/storage/v1/object/public/chat-images/599/rider_1/1700-bukti.jpg",
    "Ini bukti transfernya kak",
  );
  assert.ok(storageParsed);
  assert.equal(storageParsed.filename, "1700-bukti.jpg");
});

test("chat read status helpers track pending/sent/read states and realtime UPDATE sync", () => {
  assert.equal(
    getChatMessageReadState({ id: "temp_123", is_read: false }),
    "pending",
  );
  assert.equal(
    getChatMessageReadState({ id: 81, is_read: false }),
    "sent",
  );
  assert.equal(
    getChatMessageReadState({ id: 81, is_read: true }),
    "read",
  );

  const initialThread = [
    {
      id: 81,
      session_id: 463,
      sender_type: "RIDER" as const,
      sender_name: "zaidun",
      sender_id: "rider_1",
      receiver_id: "fg_1",
      message_text: "Ready kak?",
      photo_url: null,
      is_read: false,
      created_at: "2026-12-02T12:00:00.000Z",
    },
    {
      id: 82,
      session_id: 463,
      sender_type: "PHOTOGRAPHER" as const,
      sender_name: "zdn syh",
      sender_id: "fg_1",
      receiver_id: "rider_1",
      message_text: "Ready kak",
      photo_url: null,
      is_read: true,
      created_at: "2026-12-02T12:01:00.000Z",
    },
  ];

  // Photographer reply with is_read=true in DB should not count as unread even with empty local timestamps
  const inbox = buildChatThreadSummaries(initialThread, [], {}, null);
  assert.equal(inbox[0].unreadCount, 0);

  // Realtime UPDATE flips rider message is_read from false to true
  const updated = mergeRealtimeChatMessage(initialThread, {
    ...initialThread[0],
    is_read: true,
  });
  assert.equal(updated.length, 2);
  assert.equal(getChatMessageReadState(updated[0]), "read");
});

test("rider handoff survives the domain move and only targets the new site", () => {
  const handoff = {
    riderId: "rider_abc123",
    riderName: "Zé Rider 🏍️",
    readTimestamps: { 749: 1765000000000 },
  };
  const encoded = encodeRiderHandoff(handoff);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeRiderHandoff(encoded), handoff);

  assert.equal(decodeRiderHandoff("not-base64!!"), null);
  assert.equal(
    decodeRiderHandoff(encodeRiderHandoff({ riderId: "bad id; drop" })),
    null,
  );

  const target = new URL(
    buildRiderHandoffTargetUrl(
      "https://carifotoku.com",
      "/session/749",
      "ref=ig",
      handoff,
    ),
  );
  assert.equal(target.origin, "https://carifotoku.com");
  assert.equal(target.pathname, "/session/749");
  assert.equal(target.search, "?ref=ig");
  const carried = new URLSearchParams(target.hash.slice(1)).get("cf_rider");
  assert.deepEqual(decodeRiderHandoff(carried), handoff);

  // Protocol-relative or absolute paths must not leave the new site.
  for (const evil of ["//evil.example/x", "https://evil.example/x", "evil"]) {
    const url = new URL(
      buildRiderHandoffTargetUrl("https://carifotoku.com", evil, "", handoff),
    );
    assert.equal(url.origin, "https://carifotoku.com");
    assert.equal(url.pathname, "/");
  }

  assert.equal(
    buildRiderHandoffTargetUrl("https://carifotoku.com", "/", "", null),
    "https://carifotoku.com/",
  );
});

test("photographerSlug normalizes hand-typed Instagram handles", async () => {
  const { photographerSlug, photographerPath } = await import("../lib/photographers");
  assert.equal(photographerSlug("@JaguarShoot"), "jaguarshoot");
  assert.equal(photographerSlug(" jaguarshoot "), "jaguarshoot");
  assert.equal(photographerSlug("https://www.instagram.com/rys.photograp/?hl=id"), "rys.photograp");
  assert.equal(photographerSlug("queen r"), "queenr");
  assert.equal(photographerSlug("@_sans.project_"), "_sans.project_");
  assert.equal(photographerSlug(""), "");
  assert.equal(photographerSlug(null), "");
  assert.equal(photographerPath("@NTPROJECT72"), "/fotografer/ntproject72");
  assert.equal(photographerPath("   "), null);
});

test("listPhotographers groups sessions by handle, newest photographer first", async () => {
  const { listPhotographers, groupSessionsByPhotographer } = await import("../lib/photographers");
  const sessions = [
    { id: 1, location: "Ciwidey", instagram_link: "@JaguarShoot", total_photos: 100, created_at: "2026-11-01T00:00:00Z", session_date: "2026-11-01" },
    { id: 2, location: "Ciwidey", instagram_link: "jaguarshoot", total_photos: 50, created_at: "2026-12-05T00:00:00Z", session_date: "2026-12-05" },
    { id: 3, location: "Lembang", instagram_link: "other", total_photos: 10, created_at: "2026-11-20T00:00:00Z", session_date: "2026-11-20" },
    { id: 4, location: "Lembang", instagram_link: null, total_photos: 10, created_at: "2026-12-06T00:00:00Z", session_date: "2026-12-06" },
  ];
  const list = listPhotographers(sessions);
  assert.deepEqual(list.map((p) => p.slug), ["jaguarshoot", "other"]);
  assert.equal(list[0].sessionCount, 2);
  assert.equal(list[0].photoCount, 150);
  assert.equal(list[0].handle, "jaguarshoot");
  assert.equal(list[0].topLocation, "Ciwidey");
  assert.deepEqual(groupSessionsByPhotographer(sessions).get("jaguarshoot")?.map((s) => s.id), [2, 1]);
});

test("pickAvatarUrl uses the newest session's account photo, resized", async () => {
  const { pickAvatarUrl } = await import("../lib/photographers");
  const avatars = { "fotografer@contoh.com": "https://lh3.googleusercontent.com/a/abc=s96-c" };
  const sessions = [
    { id: 2, location: "A", photographer_id: "tanpa-foto" },
    { id: 1, location: "A", photographer_id: "Fotografer@Contoh.com" },
  ];
  assert.equal(pickAvatarUrl(sessions, avatars), "https://lh3.googleusercontent.com/a/abc=s256-c");
  assert.equal(pickAvatarUrl([{ id: 3, location: "A", photographer_id: null }], avatars), null);
});

test("shooting hours: parse hour folder names and pick the main cluster", async () => {
  const { parseHourRangeFromName, mainHourCluster, formatHourRange, hourRangeFromTimes, hourRangesOverlap } =
    await import("../lib/shooting-hours");
  assert.deepEqual(parseHourRangeFromName("07.00 - 08.00"), { start: 420, end: 480 });
  assert.deepEqual(parseHourRangeFromName("23.00-00.00"), { start: 1380, end: 1440 });
  assert.deepEqual(parseHourRangeFromName("Jam 6-7"), { start: 360, end: 420 });
  assert.equal(parseHourRangeFromName("Video"), null);
  assert.equal(parseHourRangeFromName("edited"), null);

  const folders = ["00.00 - 01.00", "06.00 - 07.00", "07.00 - 08.00", "08.00 - 09.00", "10.00 - 11.00"].map(
    parseHourRangeFromName,
  );
  const main = mainHourCluster(folders);
  assert.ok(main);
  assert.equal(formatHourRange(main!), "06.00–11.00");
  assert.equal(mainHourCluster([]), null);

  assert.deepEqual(hourRangeFromTimes(6 * 60 + 41, 10 * 60 + 58), { start: 360, end: 660 });
  assert.equal(hourRangesOverlap({ start: 360, end: 660 }, 600, 720), true);
  assert.equal(hourRangesOverlap({ start: 360, end: 660 }, 660, 720), false);
});

test("shooting hours per photographer: most common session range wins", async () => {
  const { mainHourCluster, formatHourRange } = await import("../lib/shooting-hours");
  const sessions = [
    { start: 720, end: 1440 },
    { start: 420, end: 720 },
    { start: 360, end: 660 },
  ];
  assert.equal(formatHourRange(mainHourCluster(sessions, -1)!), "06.00–12.00");
});

test("order message hour (Jam EXIF): hour folder, part subfolder, or photo EXIF time", async () => {
  const { exifClockToMinutes, formatExifClock, resolveOrderHourLabel } = await import("../lib/shooting-hours");

  // Format waktu EXIF dari Google Drive, data AI, dan ISO
  assert.equal(exifClockToMinutes("2026:12:20 10:31:32"), 631);
  assert.equal(exifClockToMinutes("06:41"), 401);
  assert.equal(exifClockToMinutes("2026-12-20T07:05:00"), 425);
  assert.equal(exifClockToMinutes("2026:12:20"), null);
  assert.equal(exifClockToMinutes(""), null);
  assert.equal(formatExifClock("2026:12:20 10:31:32"), "10.31");
  assert.equal(formatExifClock(null), "");

  // Folder jam biasa
  assert.equal(resolveOrderHourLabel({ folderNames: ["07.00 - 08.00"] }), "07.00 - 08.00");
  // Foto di subfolder "part 1" di dalam folder jam: jamnya tetap tertulis
  assert.equal(
    resolveOrderHourLabel({ folderNames: ["07.00 - 08.00", "part 1"], photoTimes: ["2026:12:20 07:12:00"] }),
    "07.00 - 08.00 (part 1)",
  );
  // Foto langsung di folder sesi / hasil cari motor: jam dari EXIF foto
  assert.equal(resolveOrderHourLabel({ photoTimes: ["2026:12:20 09:32:56"] }), "09.00 - 10.00");
  assert.equal(
    resolveOrderHourLabel({ folderNames: [], photoTimes: ["2026:12:20 10:31:32", null, "09:32"] }),
    "09.00 - 11.00",
  );
  // Folder bukan jam dan tanpa EXIF: nama folder seperti sebelumnya; tidak ada apa pun: kosong
  assert.equal(resolveOrderHourLabel({ folderNames: ["Sesi Pagi"] }), "Sesi Pagi");
  assert.equal(resolveOrderHourLabel({ folderNames: ["Sesi Pagi"], photoTimes: ["07:10"] }), "07.00 - 08.00");
  assert.equal(resolveOrderHourLabel({}), "");
});

test("isRiderChatId: hanya id rider website, bukan id fotografer", () => {
  assert.equal(isRiderChatId(generateGuestRiderId()), true);
  assert.equal(isRiderChatId("rider_abc123"), true);
  // Id fotografer di pesan lama: email atau nomor akun Google
  assert.equal(isRiderChatId("fotografer@gmail.com"), false);
  assert.equal(isRiderChatId("123456789012345678901"), false);
  assert.equal(isRiderChatId("PHOTOGRAPHER"), false);
  assert.equal(isRiderChatId("rider_"), false);
  assert.equal(isRiderChatId("rider_a b"), false);
  assert.equal(isRiderChatId(""), false);
  assert.equal(isRiderChatId(null), false);
});

// ---- Watermark Pro web (/app): aturan yang harus sama dengan aplikasi Android ----

test("wm-app: folder jam dan waktu dari EXIF", () => {
  assert.deepEqual(parseExifHourAndTime("2026:12:30 08:48:49", 0), {
    hourFolder: "08.00 - 09.00",
    exifTime: "08:48:49",
  });
  assert.equal(parseExifHourAndTime("2026:12:30 23:10:00", 0).hourFolder, "23.00 - 00.00");
  // Tanpa EXIF: jam dari waktu file diubah (zona waktu komputer)
  const modified = new Date(2026, 11, 30, 14, 5, 9).getTime();
  assert.deepEqual(parseExifHourAndTime(null, modified), { hourFolder: "14.00 - 15.00", exifTime: "14:05:09" });
  assert.equal(parseExifHourAndTime("2026:12:30 99:00:00", modified).hourFolder, "14.00 - 15.00");
});

test("wm-app: pembagian per jam dan part", () => {
  const byHour = new Map<string, number[]>([
    ["09.00 - 10.00", [1, 2, 3, 4, 5]],
    ["08.00 - 09.00", [6, 7, 8]],
  ]);
  const plans = buildBatchPlans(byHour, 2, true, 1);
  assert.deepEqual(
    plans.map((p) => [p.batchNumber, p.totalBatches, p.hourFolder, p.partFolderName, p.items.length]),
    [
      [1, 5, "08.00 - 09.00", "part 1", 2],
      [2, 5, "08.00 - 09.00", "part 2", 1],
      [3, 5, "09.00 - 10.00", "part 1", 2],
      [4, 5, "09.00 - 10.00", "part 2", 2],
      [5, 5, "09.00 - 10.00", "part 3", 1],
    ],
  );
  assert.equal(plans[0].watermarkPartName, "08.00 - 09.00 / part 1");
  const noPart = buildBatchPlans(byHour, 200, false, 3);
  assert.equal(noPart.length, 2);
  assert.equal(noPart[0].partFolderName, null);
  assert.equal(noPart[0].watermarkPartName, "08.00 - 09.00");
  assert.equal(buildBatchPlans(byHour, 200, true, 3)[0].partFolderName, "part 3");
});

test("wm-app: nama file hasil, akhiran, dan urutan", () => {
  assert.equal(generateOutputFileName("IMG_0001.JPG", "ZLF"), "IMG_0001_ZLF.JPG");
  assert.equal(generateOutputFileName("IMG_0001.jpg", ""), "IMG_0001.jpg");
  assert.equal(generateOutputFileName("", ""), "image.jpg");
  assert.deepEqual(
    sortByFileName([{ name: "img_0010.jpg" }, { name: "IMG_0002.jpg" }, { name: "DSC_0001.jpg" }]).map((f) => f.name),
    ["DSC_0001.jpg", "IMG_0002.jpg", "img_0010.jpg"],
  );
});

test("wm-app: nama sama tapi foto beda diberi nomor", () => {
  const a = buildAiSourceKey(100, "08:00:00");
  const b = buildAiSourceKey(200, "09:00:00");
  // Sudah ada tanpa catatan sidik (diunggah dari HP): dianggap foto yang sama
  assert.deepEqual(resolveOutputNames(["IMG_1.jpg"], [a], new Set(["IMG_1.jpg"]), new Map()), ["IMG_1.jpg"]);
  // Sidik sama: foto yang sama
  assert.deepEqual(resolveOutputNames(["IMG_1.jpg"], [a], new Set(["IMG_1.jpg"]), new Map([["IMG_1.jpg", a]])), ["IMG_1.jpg"]);
  // Sidik beda: nama baru
  assert.deepEqual(resolveOutputNames(["IMG_1.jpg"], [b], new Set(["IMG_1.jpg"]), new Map([["IMG_1.jpg", a]])), ["IMG_1_2.jpg"]);
  // Dua foto bernama sama di satu ekspor
  assert.deepEqual(resolveOutputNames(["A.jpg", "A.jpg"], [a, b], new Set(), new Map()), ["A.jpg", "A_2.jpg"]);
});

test("wm-app: tanggal hunting dan nama folder sesi", () => {
  assert.equal(parseHuntingDate("2026-12-07", "2026-12-30"), "2026-12-07");
  assert.equal(parseHuntingDate("2026-12-31", "2026-12-30"), null);
  assert.equal(parseHuntingDate("2026-02-30", "2026-12-30"), null);
  assert.equal(parseHuntingDate("07-12-2026", "2026-12-30"), null);
  assert.equal(sessionFolderName("2026-12-07", " Ciwidey / Lembang "), "2026-12-07 Ciwidey Lembang");
  assert.equal(sessionFolderName("2026-12-07", "Kawah Putih..."), "2026-12-07 Kawah Putih");
  assert.equal(sessionFolderName("2026-12-07", "  "), "2026-12-07");
  assert.equal(sessionFolderName("2026-12-07", "x".repeat(120)).length, 80);
});

test("wm-app: ukuran hasil ekspor sama dengan aplikasi", () => {
  assert.deepEqual(computeExportSize(6000, 4000, 30), { width: 900, height: 600 });
  assert.deepEqual(computeExportSize(4000, 6000, 30), { width: 600, height: 900 });
  assert.deepEqual(computeExportSize(6000, 4000, 100), { width: 6000, height: 4000 });
  assert.deepEqual(computeExportSize(6000, 4000, 15), { width: 450, height: 300 });
  assert.deepEqual(computeExportSize(1200, 800, 50), { width: 600, height: 400 });
  assert.deepEqual(computeScaledDimensions(3000, 2000), { width: 1024, height: 682 });
  assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600 });
});

test("wm-app: teks tanggal EXIF di watermark", () => {
  assert.equal(formatExifDisplayDate("2026:12:30 08:48:49"), "Rabu, 30 Desember 2026  08:48");
  assert.equal(formatExifDisplayDate(" 2027:01:01 00:05:00 "), "Jumat, 1 Januari 2027  00:05");
  assert.equal(formatExifDisplayDate("2026:02:30 08:00:00"), "");
  assert.equal(formatExifDisplayDate("2026-12-30 08:48:49"), "");
  assert.equal(formatExifDisplayDate(null), "");
});

test("wm-app: membaca jawaban scan AI", () => {
  assert.deepEqual(
    parseAiTags('```json\n{"plate_number":"D 1234 ABC","bike_model":"Vario","bike_color":null,"jacket_color":"null"}\n```'),
    { plateNumber: "D 1234 ABC", bikeModel: "Vario", bikeColor: null, jacketColor: null },
  );
  assert.deepEqual(parseAiTags('Hasil: [{"bike_model":"Nmax","bike_color":"Hitam"}]'), {
    plateNumber: null,
    bikeModel: "Nmax",
    bikeColor: "Hitam",
    jacketColor: null,
  });
  assert.equal(parseAiTags('{"plate_number":null,"bike_model":""}'), null);
  assert.equal(parseAiTags("maaf, tidak ada motor"), null);
  assert.equal(extractOpenRouterContent('{"choices":[{"message":{"content":"{}"}}]}'), "{}");
  assert.equal(extractOpenRouterContent("bukan json"), null);
  assert.equal(driveFolderIdFromLink("https://drive.google.com/drive/folders/1AbC_d-9?usp=sharing"), "1AbC_d-9");
});

function buildTestJpeg(): ArrayBuffer {
  // TIFF little-endian: IFD0 (Orientation, DateTime, pointer ExifIFD) lalu ExifIFD (DateTimeOriginal).
  const date0 = "2026:12:30 07:00:00\0";
  const dateOriginal = "2026:12:30 08:48:49\0";
  const ifd0Offset = 8;
  const ifd0Size = 2 + 3 * 12 + 4;
  const exifIfdOffset = ifd0Offset + ifd0Size;
  const exifIfdSize = 2 + 1 * 12 + 4;
  const date0Offset = exifIfdOffset + exifIfdSize;
  const dateOriginalOffset = date0Offset + date0.length;
  const tiffLength = dateOriginalOffset + dateOriginal.length;
  const tiff = new DataView(new ArrayBuffer(tiffLength));
  tiff.setUint16(0, 0x4949);
  tiff.setUint16(2, 42, true);
  tiff.setUint32(4, ifd0Offset, true);
  const entry = (at: number, tag: number, type: number, count: number, value: number, short = false) => {
    tiff.setUint16(at, tag, true);
    tiff.setUint16(at + 2, type, true);
    tiff.setUint32(at + 4, count, true);
    if (short) tiff.setUint16(at + 8, value, true);
    else tiff.setUint32(at + 8, value, true);
  };
  tiff.setUint16(ifd0Offset, 3, true);
  entry(ifd0Offset + 2, 0x0112, 3, 1, 6, true);
  entry(ifd0Offset + 14, 0x0132, 2, date0.length, date0Offset);
  entry(ifd0Offset + 26, 0x8769, 4, 1, exifIfdOffset);
  tiff.setUint16(exifIfdOffset, 1, true);
  entry(exifIfdOffset + 2, 0x9003, 2, dateOriginal.length, dateOriginalOffset);
  for (let i = 0; i < date0.length; i++) tiff.setUint8(date0Offset + i, date0.charCodeAt(i));
  for (let i = 0; i < dateOriginal.length; i++) tiff.setUint8(dateOriginalOffset + i, dateOriginal.charCodeAt(i));

  const app1Length = 2 + 6 + tiffLength;
  const bytes = new Uint8Array(2 + 2 + app1Length + 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xffd8);
  view.setUint16(2, 0xffe1);
  view.setUint16(4, app1Length);
  bytes.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6);
  bytes.set(new Uint8Array(tiff.buffer), 12);
  view.setUint16(12 + tiffLength, 0xffd9);
  return bytes.buffer;
}

test("wm-app: membaca EXIF JPEG (orientasi & tanggal)", () => {
  const exif = readExif(buildTestJpeg());
  assert.equal(exif.orientation, 6);
  assert.equal(exif.dateTime, "2026:12:30 07:00:00");
  assert.equal(exif.dateTimeOriginal, "2026:12:30 08:48:49");
  assert.equal(rawExifDate(exif), "2026:12:30 08:48:49");
  const none = readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer);
  assert.equal(none.orientation, 1);
  assert.equal(rawExifDate(none), null);
  // File terpotong tidak boleh membuat error
  assert.equal(rawExifDate(readExif(buildTestJpeg().slice(0, 30))), null);
});

test("wm-app: pengaturan dari browser dibersihkan", () => {
  const s = normalizeSettings({ resizePercent: 500, logoScale: "0.3", subFolders: ["A", 5, "B"], priceDiscount: "", showPart: "ya" });
  assert.equal(s.resizePercent, 100);
  assert.equal(s.logoScale, 0.3);
  assert.deepEqual(s.subFolders, ["A", "B"]);
  assert.equal(s.priceDiscount, null);
  assert.equal(s.showPart, true);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings("rusak"), DEFAULT_SETTINGS);
});

// ---- RAW -> JPG ----

/** JPEG palsu secukupnya untuk pemindai: SOI, DQT, SOFn (ukuran), DHT, SOS, data, EOI. */
function fakeJpeg(sof: number, width: number, height: number, dataBytes: number): number[] {
  const out: number[] = [0xff, 0xd8];
  out.push(0xff, 0xdb, 0x00, 0x43, ...new Array(65).fill(1));
  out.push(0xff, sof, 0x00, 0x11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  out.push(0xff, 0xc4, 0x00, 0x14, ...new Array(18).fill(0));
  out.push(0xff, 0xda, 0x00, 0x0c, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0);
  for (let i = 0; i < dataBytes; i++) out.push((i * 7) % 250);
  out.push(0xff, 0xd9);
  return out;
}

/** TIFF little-endian: IFD0 (Orientation, DateTime, ExifIFD) + ExifIFD (DateTimeOriginal). */
function fakeTiff(orientation: number, dateTime: string, dateOriginal: string): number[] {
  const bytes = new Uint8Array(buildTestJpeg()).slice(12); // TIFF dari JPEG uji di atas
  const view = new DataView(bytes.buffer);
  view.setUint16(8 + 2 + 8, orientation, true);
  const write = (text: string, at: number) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  const ifd0Size = 2 + 3 * 12 + 4;
  const exifSize = 2 + 12 + 4;
  write(dateTime, 8 + ifd0Size + exifSize);
  write(dateOriginal, 8 + ifd0Size + exifSize + 20);
  return [...bytes.slice(0, bytes.length - 2)];
}

test("raw: JPEG bawaan terbesar dipilih, data sensor lossless dilewati", () => {
  const file = [
    ...fakeTiff(6, "2026:12:30 07:00:00", "2026:12:30 08:48:49"),
    ...new Array(300).fill(0x11),
    ...fakeJpeg(0xc0, 160, 120, 400), // thumbnail
    ...new Array(50).fill(0x22),
    ...fakeJpeg(0xc3, 6000, 4000, 200_000), // data sensor lossless (CR2/DNG): tidak bisa dibaca browser
    ...fakeJpeg(0xc0, 5184, 3456, 90_000), // JPEG bawaan ukuran penuh
    0xff, 0xd8, 0xff, 0x00, 0x12, // byte acak yang mirip awal JPEG
  ];
  const jpegs = findEmbeddedJpegs(new Uint8Array(file));
  assert.deepEqual(jpegs.map((j) => [j.width, j.height]), [[5184, 3456], [160, 120]]);
  assert.equal(file[jpegs[0].start], 0xff);
  assert.equal(file[jpegs[0].start + 1], 0xd8);
  assert.equal(file[jpegs[0].end - 1], 0xd9);
  // Data terlalu sedikit untuk ukurannya: bukan JPEG sungguhan
  assert.equal(findEmbeddedJpegs(new Uint8Array(fakeJpeg(0xc0, 8000, 6000, 500))).length, 0);
});

test("raw: tanggal & orientasi dari TIFF (CR2/NEF/ARW/DNG)", () => {
  const meta = readRawMetadata(new Uint8Array(fakeTiff(8, "2026:12:30 07:00:00", "2026:12:30 08:48:49")));
  assert.equal(meta.orientation, 8);
  assert.equal(meta.hasOrientationTag, true);
  assert.equal(meta.dateTimeOriginal, "2026:12:30 08:48:49");
});

test("raw: tanggal dari kotak CMT Canon CR3 dan dari JPEG bawaan RAF", () => {
  const box = (type: string, body: number[]) => {
    const size = 8 + body.length;
    return [size >>> 24, (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff, ...[...type].map((c) => c.charCodeAt(0)), ...body];
  };
  const tiff = fakeTiff(6, "2026:12:30 07:00:00", "2026:12:30 09:10:11");
  const cr3 = [...box("ftyp", [..."crx ".split("").map((c) => c.charCodeAt(0)), 0, 0, 0, 1]), ...box("CMT1", tiff)];
  const cr3Meta = readRawMetadata(new Uint8Array(cr3));
  assert.equal(cr3Meta.orientation, 6);
  assert.equal(cr3Meta.dateTimeOriginal, "2026:12:30 09:10:11");

  const header = [..."FUJIFILMCCD-RAW 0201"].map((c) => c.charCodeAt(0));
  const raf = [...header, ...new Array(100).fill(0), ...new Uint8Array(buildTestJpeg())];
  const rafMeta = readRawMetadata(new Uint8Array(raf));
  assert.equal(rafMeta.dateTimeOriginal, "2026:12:30 08:48:49");
  assert.equal(rafMeta.orientation, 6);
});

test("raw: nama hasil .jpg dan RAW+JPG tidak dobel", () => {
  assert.equal(generateOutputFileName("IMG_0001.CR2", ""), "IMG_0001.jpg");
  assert.equal(generateOutputFileName("DSC_0001.NEF", "ZLF"), "DSC_0001_ZLF.jpg");
  assert.equal(generateOutputFileName("IMG_0001.JPG", ""), "IMG_0001.JPG");
  const picked = selectSourcePhotos([
    { name: "IMG_0002.CR3" },
    { name: "IMG_0001.CR2" },
    { name: "IMG_0001.JPG" },
    { name: "catatan.txt" },
    { name: "DSC_0009.arw" },
  ]);
  assert.deepEqual(picked.photos.map((f) => f.name), ["DSC_0009.arw", "IMG_0001.JPG", "IMG_0002.CR3"]);
  assert.equal(picked.rawTwinsSkipped, 1);
});

// ---- Mode Gratis (API key Gemini sendiri) ----

test("gemini: key dipakai bergiliran, key kena limit 429 dilewati", () => {
  const keys: GeminiKey[] = [
    { id: "a", label: "A", apiKey: "AIzaA", isActive: true, isQuotaExceeded: false },
    { id: "b", label: "B", apiKey: "AIzaB", isActive: false, isQuotaExceeded: false },
    { id: "c", label: "C", apiKey: "AIzaC", isActive: true, isQuotaExceeded: false },
    { id: "d", label: "D", apiKey: "AIzaD", isActive: true, isQuotaExceeded: true },
  ];
  const saved: GeminiKey[][] = [];
  const pool = new GeminiKeyPool(keys, (next) => saved.push(next));
  assert.deepEqual([pool.next()?.id, pool.next()?.id, pool.next()?.id], ["a", "c", "a"]);
  pool.markQuotaExceeded("a");
  assert.equal(pool.next()?.id, "c");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].find((k) => k.id === "a")?.isQuotaExceeded, true);
  pool.markQuotaExceeded("c");
  assert.equal(pool.hasAvailable(), false);
  assert.equal(pool.next(), null);
  // Daftar asli tidak berubah (disalin)
  assert.equal(keys[0].isQuotaExceeded, false);
});

test("gemini: isi permintaan & jawaban sama dengan aplikasi", () => {
  const body = buildGeminiScanPayload("QUJD");
  assert.equal(body.contents[0].parts[0].inlineData?.data, "QUJD");
  assert.equal(body.contents[0].parts[0].inlineData?.mimeType, "image/jpeg");
  assert.equal(body.contents[0].parts[1].text, VEHICLE_SCAN_PROMPT_GEMINI);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(body.generationConfig.responseSchema.required, ["bike_model", "bike_color"]);
  assert.ok(VEHICLE_SCAN_PROMPT_GEMINI.includes("\nExtract:\n"));
  assert.ok(VEHICLE_SCAN_PROMPT.includes("\nExtract JSON object with properties:\n"));
  const reply = JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"bike_model":"Beat","bike_color":"Putih"}' }] } }] });
  assert.equal(extractGeminiContent(reply), '{"bike_model":"Beat","bike_color":"Putih"}');
  assert.equal(extractGeminiContent("rusak"), null);
});

test("gemini: daftar key dari browser dibersihkan, key disamarkan", () => {
  const keys = normalizeGeminiKeys([{ id: "x", apiKey: " AIzaSyAbcdefghijklmnop ", isActive: false }, { apiKey: "" }, "rusak", null]);
  assert.equal(keys.length, 1);
  assert.equal(keys[0].apiKey, "AIzaSyAbcdefghijklmnop");
  assert.equal(keys[0].label, "Akun 1");
  assert.equal(keys[0].isActive, false);
  assert.equal(normalizeGeminiKeys("bukan array").length, 0);
  assert.equal(maskApiKey("AIzaSyAbcdefghijklmnop"), "AIza…mnop");
  assert.equal(normalizeSettings({ aiMode: "free" }).aiMode, "free");
  assert.equal(normalizeSettings({ aiMode: "aneh" }).aiMode, "paid");
});

test("gemini: scan pindah key saat 429, tag terbaca dari key berikutnya", async () => {
  const realFetch = globalThis.fetch;
  const usedKeys: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: { headers?: Record<string, string> }) => {
    const key = init?.headers?.["x-goog-api-key"] ?? "";
    usedKeys.push(key);
    if (key === "AIzaA") return new Response("{}", { status: 429 });
    const text = '{"plate_number":"D 1234 ABC","bike_model":"Vario","bike_color":"Merah","jacket_color":null}';
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const pool = new GeminiKeyPool([
      { id: "a", label: "A", apiKey: "AIzaA", isActive: true, isQuotaExceeded: false },
      { id: "c", label: "C", apiKey: "AIzaC", isActive: true, isQuotaExceeded: false },
    ]);
    const tags = await scanWithGemini("QUJD", pool);
    assert.deepEqual(tags, { plateNumber: "D 1234 ABC", bikeModel: "Vario", bikeColor: "Merah", jacketColor: null });
    assert.deepEqual(usedKeys, ["AIzaA", "AIzaC"]);
    assert.equal(pool.snapshot().find((k) => k.id === "a")?.isQuotaExceeded, true);
    // Semua key habis: tidak ada scan, hasil kosong
    const empty = new GeminiKeyPool([{ id: "a", label: "A", apiKey: "AIzaA", isActive: true, isQuotaExceeded: false }]);
    assert.equal(await scanWithGemini("QUJD", empty), null);
    assert.equal(empty.hasAvailable(), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

function gemini429(quotaId: string | null, retryDelay: string | null): string {
  const details: unknown[] = [];
  if (quotaId) details.push({ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] });
  if (retryDelay) details.push({ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay });
  return JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", details } });
}

test("gemini: jawaban 429 dibedakan batas per menit dan kuota harian", () => {
  assert.deepEqual(parseGeminiRateLimit(gemini429("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "21s")), {
    perMinute: true,
    retryMs: 21000,
  });
  assert.deepEqual(parseGeminiRateLimit(gemini429("GenerateContentInputTokensPerModelPerMinute-FreeTier", "2.5s")), {
    perMinute: true,
    retryMs: 2500,
  });
  assert.equal(parseGeminiRateLimit(gemini429("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "30s")).perMinute, false);
  // Hanya waktu tunggu tanpa jenis kuota: ditunggu. Tidak bisa dibaca sama sekali: kuota habis (seperti aplikasi).
  assert.equal(parseGeminiRateLimit(gemini429(null, "10s")).perMinute, true);
  assert.equal(parseGeminiRateLimit("{}").perMinute, false);
  assert.equal(parseGeminiRateLimit("bukan json").perMinute, false);
});

test("gemini: batas per menit mendinginkan key, tidak menandai habis", async () => {
  let clock = 1_000;
  const pool = new GeminiKeyPool(
    [
      { id: "a", label: "A", apiKey: "AIzaA", isActive: true, isQuotaExceeded: false },
      { id: "b", label: "B", apiKey: "AIzaB", isActive: true, isQuotaExceeded: false },
    ],
    () => undefined,
    () => clock,
  );
  pool.coolDown("a", 5_000);
  assert.deepEqual([pool.next()?.id, pool.next()?.id], ["b", "b"]);
  pool.coolDown("b", 2_000);
  assert.equal(pool.next(), null);
  assert.equal(pool.msUntilReady(), 2_000);
  assert.equal(pool.hasAvailable(), true);
  clock += 2_000;
  assert.equal(pool.next()?.id, "b");
  pool.markQuotaExceeded("b");
  pool.markQuotaExceeded("a");
  assert.equal(pool.msUntilReady(), null);

  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1) return new Response(gemini429("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "0.01s"), { status: 429 });
    const text = '{"plate_number":null,"bike_model":"Nmax","bike_color":"Hitam","jacket_color":"Hitam"}';
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const single = new GeminiKeyPool([{ id: "a", label: "A", apiKey: "AIzaA", isActive: true, isQuotaExceeded: false }]);
    const tags = await scanWithGemini("QUJD", single);
    assert.equal(tags?.bikeModel, "Nmax");
    assert.equal(calls, 2);
    assert.equal(single.snapshot()[0].isQuotaExceeded, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("ekspor: jumlah foto yang diproses bersamaan", () => {
  assert.equal(cpuSlots(4), 12);
  assert.equal(cpuSlots(16), 16);
  assert.equal(cpuSlots(32), 20);
  assert.equal(cpuSlots(0), 12);
  assert.equal(cpuSlots(16, 8), 16);
  assert.equal(cpuSlots(16, 4), 6);
  assert.equal(cpuSlots(8, 2), 3);
  assert.equal(cpuSlots(8, 0.5), 2);
});

test("live chat: server hanya dipanggil bila rider pernah chat", () => {
  const store = new Map<string, string>();
  const scope = globalThis as unknown as { window?: unknown };
  const realWindow = scope.window;
  scope.window = {
    location: { hash: "", pathname: "/", search: "" },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  };
  try {
    // Pengunjung baru: tidak perlu memanggil server.
    getOrCreateGuestRiderId();
    assert.equal(shouldLoadChatOnPageOpen(), false);

    // Browser lama (punya id, belum ada status): dicek sekali, lalu berhenti bila kosong.
    store.clear();
    store.set(RIDER_ID_STORAGE_KEY, "rider_lama");
    assert.equal(getOrCreateGuestRiderId(), "rider_lama");
    assert.equal(shouldLoadChatOnPageOpen(), true);
    saveRiderChatStatus(false);
    assert.equal(shouldLoadChatOnPageOpen(), false);

    // Setelah mengirim pesan, riwayat kosong yang datang terlambat tidak mematikannya.
    saveRiderChatStatus(true);
    saveRiderChatStatus(false);
    assert.equal(shouldLoadChatOnPageOpen(), true);

    // Identitas baru berarti belum ada riwayat.
    resetRiderIdentity();
    assert.equal(shouldLoadChatOnPageOpen(), false);
  } finally {
    scope.window = realWindow;
  }
});
