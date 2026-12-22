export function normalizeWhatsAppNumber(value?: string | null) {
  if (!value) return "";

  let digits = value.replace(/\D/g, "");
  if (!digits) return "";

  // International dialing prefix: 0062812... -> 62812...
  if (digits.startsWith("00")) digits = digits.slice(2);

  let local: string;
  if (digits.startsWith("62")) {
    // "+62 0812..." -> drop the trunk 0 after the country code.
    local = digits.slice(2).replace(/^0+/, "");
  } else if (digits.startsWith("0")) {
    local = digits.replace(/^0+/, "");
  } else if (digits.startsWith("8")) {
    // "812..." without 0/62. Left as-is, wa.me would read it as +81 (Japan).
    local = digits;
  } else {
    // Some other country code: keep it as written.
    return digits.length >= 8 && digits.length <= 15 ? digits : "";
  }

  // Indonesian subscriber numbers are 8-12 digits after the country code.
  if (local.length < 8 || local.length > 12) return "";
  return `62${local}`;
}

export function formatSessionDayDate(dateStr?: string | null) {
  if (!dateStr) return "";

  const value = dateStr.slice(0, 10);
  if (!value || value === "null") return "";

  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;

  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

/** Short form for compact UI: "Minggu, 29 Nov 2026". */
export function formatSessionShortDate(dateStr?: string | null) {
  if (!dateStr) return "";

  const value = dateStr.slice(0, 10);
  if (!value || value === "null") return "";

  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;

  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function buildWhatsAppMessage({
  sessionLocation,
  sessionDate,
  instagramLink,
  currentSubfolder,
  photos,
  videos = [],
}: {
  sessionLocation?: string | null;
  sessionDate?: string | null;
  instagramLink?: string | null;
  currentSubfolder?: string;
  photos: Array<{ id: string; webViewLink?: string; name?: string }>;
  /** Video yang ikut dipesan; ditulis di bawah daftar foto. */
  videos?: Array<{ id: string; name?: string }>;
}) {
  const instagramHandle = (instagramLink ?? "").trim().replace(/^@/, "");
  const dayDateFormatted = formatSessionDayDate(sessionDate);
  const fileList = photos
    .map((photo, index) => `${index + 1}. *${photo.name || `Foto ${index + 1}`}*`)
    .join("\n");

  const header = instagramHandle
    ? `Halo kak @${instagramHandle}! 💬\n\n`
    : "Halo kak! 💬\n\n";

  const locationText = `📍 Lokasi: *${sessionLocation || "Lokasi Hunting"}*\n`;
  const dateText = dayDateFormatted
    ? `📅 Hari & Tanggal: *${dayDateFormatted}*\n`
    : "";
  const folderText = currentSubfolder
    ? `⏰ Jam EXIF: *${currentSubfolder}*\n`
    : "";

  const videoList = videos
    .map((video, index) => `${index + 1}. *${video.name || `Video ${index + 1}`}*`)
    .join("\n");
  const photoSection = photos.length || !videos.length
    ? `📄 Daftar Foto (${photos.length} foto):\n${fileList}`
    : "";
  const videoSection = videos.length
    ? `🎬 Daftar Video (${videos.length} video):\n${videoList}`
    : "";
  const what = photos.length && videos.length ? "foto & video" : videos.length ? "video" : "foto jepretan";

  return `${header}Saya mau pesan/beli ${what} di:\n${locationText}${dateText}${folderText}\n${[photoSection, videoSection]
    .filter(Boolean)
    .join("\n\n")}`;
}
