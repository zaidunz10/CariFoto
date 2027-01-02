import {
  extractDriveFileId,
  getPermanentDrivePhotoUrl,
  sanitizeDownloadFilename,
} from "./drive";
import type { ChatMessage, DriveItem, Session } from "./types";
import { buildWhatsAppMessage } from "./whatsapp";

export const RIDER_ID_STORAGE_KEY = "carifoto_rider_sender_id";
export const RIDER_NAME_STORAGE_KEY = "carifoto_rider_name";
export const RIDER_READ_TIMESTAMPS_KEY = "carifoto_chat_read_at_v1";
/** Kunci rahasia yang membuktikan ke /api/chat bahwa browser ini pemilik id rider-nya. Tidak pernah dikirim ke fotografer. */
export const RIDER_SECRET_STORAGE_KEY = "carifoto_rider_secret";
/** "active" = rider ini punya pesan, "none" = belum pernah chat. Kosong = browser lama yang belum dicek. */
export const RIDER_CHAT_STATUS_KEY = "carifoto_chat_status";

const SAFE_CHAT_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;
const RIDER_SECRET_REGEX = /^[a-f0-9]{64}$/;

export function isValidChatId(value?: string | null): value is string {
  return Boolean(value && SAFE_CHAT_ID_REGEX.test(value));
}

/**
 * Id rider website selalu berawalan "rider_". Id fotografer (email atau nomor akun Google)
 * tidak pernah lolos, jadi tidak bisa didaftarkan sebagai rider untuk membaca chat fotografer.
 */
export function isRiderChatId(value?: string | null): value is string {
  return isValidChatId(value) && value.startsWith("rider_") && value.length > "rider_".length;
}

function generateRiderSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Kunci rahasia rider di browser ini, dibuat saat pertama dipakai. Kosong di server. */
export function getOrCreateRiderSecret(): string {
  if (typeof window === "undefined") return "";
  try {
    const existing = window.localStorage.getItem(RIDER_SECRET_STORAGE_KEY);
    if (existing && RIDER_SECRET_REGEX.test(existing)) return existing;
    const created = generateRiderSecret();
    window.localStorage.setItem(RIDER_SECRET_STORAGE_KEY, created);
    return created;
  } catch {
    return generateRiderSecret();
  }
}

/**
 * Identitas chat baru. Dipakai saat server menyatakan id rider ini milik browser lain
 * (kunci rahasianya tidak cocok) atau id-nya tidak sah: percakapan lama tetap di browser itu.
 */
export function resetRiderIdentity(): { riderId: string; riderSecret: string } {
  const riderId = generateGuestRiderId();
  const riderSecret = generateRiderSecret();
  try {
    window.localStorage.setItem(RIDER_ID_STORAGE_KEY, riderId);
    window.localStorage.setItem(RIDER_SECRET_STORAGE_KEY, riderSecret);
    window.localStorage.removeItem(RIDER_READ_TIMESTAMPS_KEY);
    window.localStorage.setItem(RIDER_CHAT_STATUS_KEY, "none");
  } catch {
    // WebView terbatas: identitas baru berlaku selama halaman ini terbuka.
  }
  return { riderId, riderSecret };
}

export function generateGuestRiderId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `rider_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  const ts = Date.now().toString(36);
  return `rider_${ts}_${rand}`;
}

export function getOrCreateGuestRiderId(): string {
  if (typeof window === "undefined") return "";
  // Adopt an identity carried over from the old domain before creating a new one.
  importRiderHandoffFromLocation();
  try {
    const existing = window.localStorage.getItem(RIDER_ID_STORAGE_KEY);
    if (isRiderChatId(existing)) return existing;
    const created = generateGuestRiderId();
    window.localStorage.setItem(RIDER_ID_STORAGE_KEY, created);
    window.localStorage.setItem(RIDER_CHAT_STATUS_KEY, "none");
    return created;
  } catch {
    return generateGuestRiderId();
  }
}

/**
 * Perlukah riwayat chat diambil saat halaman dibuka? Tidak untuk rider yang belum pernah chat:
 * dulu setiap halaman memanggil /api/chat dan hosting menganggapnya banjir permintaan.
 * Browser lama yang statusnya belum diketahui dicek satu kali.
 */
export function shouldLoadChatOnPageOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(RIDER_CHAT_STATUS_KEY) !== "none";
  } catch {
    // Tanpa localStorage id rider selalu baru, jadi tidak ada riwayat.
    return false;
  }
}

/** Riwayat kosong tidak menurunkan "active": pesan pertama bisa terkirim selagi riwayat dimuat. */
export function saveRiderChatStatus(hasMessages: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (!hasMessages && window.localStorage.getItem(RIDER_CHAT_STATUS_KEY) === "active") return;
    window.localStorage.setItem(RIDER_CHAT_STATUS_KEY, hasMessages ? "active" : "none");
  } catch {
    // WebView terbatas: status tidak tersimpan.
  }
}

export function getStoredRiderName(): string {
  if (typeof window === "undefined") return "Rider";
  try {
    const saved = window.localStorage.getItem(RIDER_NAME_STORAGE_KEY)?.trim();
    return saved || "Rider";
  } catch {
    return "Rider";
  }
}

export function saveStoredRiderName(name: string): void {
  if (typeof window === "undefined") return;
  try {
    const cleaned = name.trim().slice(0, 50);
    if (cleaned) {
      window.localStorage.setItem(RIDER_NAME_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(RIDER_NAME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}

export function getStoredReadTimestamps(): Record<number, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(RIDER_READ_TIMESTAMPS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const normalized: Record<number, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const id = Number(key);
      const ts = Number(value);
      if (Number.isInteger(id) && id > 0 && Number.isFinite(ts) && ts > 0) {
        normalized[id] = ts;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

export function saveSessionReadTimestamp(
  sessionId: number,
  timestampMs: number = Date.now(),
): Record<number, number> {
  const current = getStoredReadTimestamps();
  const nextValue = Math.max(current[sessionId] || 0, timestampMs);
  const next = { ...current, [sessionId]: nextValue };

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        RIDER_READ_TIMESTAMPS_KEY,
        JSON.stringify(next),
      );
    } catch {
      // Ignore storage errors
    }
  }

  return next;
}

/**
 * Domain move: localStorage is per origin, so a rider's guest chat identity would be
 * lost when the site moves to a new domain. The old domain's /pindah page packs it
 * into the URL fragment (never sent to servers) and the new domain adopts it.
 */
export const RIDER_HANDOFF_HASH_KEY = "cf_rider";

export interface RiderHandoff {
  riderId: string;
  riderName?: string;
  readTimestamps?: Record<number, number>;
}

function normalizeReadTimestamps(value: unknown): Record<number, number> {
  const normalized: Record<number, number> = {};
  if (!value || typeof value !== "object") return normalized;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const id = Number(key);
    const ts = Number(raw);
    if (Number.isInteger(id) && id > 0 && Number.isFinite(ts) && ts > 0) {
      normalized[id] = ts;
    }
  }
  return normalized;
}

export function encodeRiderHandoff(handoff: RiderHandoff): string {
  const bytes = new TextEncoder().encode(JSON.stringify(handoff));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeRiderHandoff(value?: string | null): RiderHandoff | null {
  if (!value || value.length > 8000) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Record<
      string,
      unknown
    >;
    const riderId = typeof parsed.riderId === "string" ? parsed.riderId : "";
    if (!isValidChatId(riderId)) return null;
    const riderName =
      typeof parsed.riderName === "string"
        ? parsed.riderName.trim().slice(0, 50)
        : "";
    return {
      riderId,
      ...(riderName ? { riderName } : {}),
      readTimestamps: normalizeReadTimestamps(parsed.readTimestamps),
    };
  } catch {
    return null;
  }
}

/**
 * Builds the new-domain URL for the same page, keeping path and query, with the
 * rider handoff in the fragment. Only ever targets `siteUrl`'s own origin.
 */
export function buildRiderHandoffTargetUrl(
  siteUrl: string,
  path: string | null | undefined,
  query: URLSearchParams | string,
  handoff: RiderHandoff | null,
): string {
  const base = new URL(siteUrl);
  const safePath =
    path && path.startsWith("/") && !path.startsWith("//") ? path : "/";
  let target = new URL(safePath, base.origin);
  if (target.origin !== base.origin) target = new URL("/", base.origin);

  target.search = new URLSearchParams(query).toString();
  target.hash = handoff
    ? `${RIDER_HANDOFF_HASH_KEY}=${encodeRiderHandoff(handoff)}`
    : "";
  return target.toString();
}

/** Reads this origin's guest identity without creating one. */
export function readRiderHandoffFromStorage(): RiderHandoff | null {
  if (typeof window === "undefined") return null;
  try {
    const riderId = window.localStorage.getItem(RIDER_ID_STORAGE_KEY);
    if (!isValidChatId(riderId)) return null;
    const riderName =
      window.localStorage.getItem(RIDER_NAME_STORAGE_KEY)?.trim() || "";
    return {
      riderId,
      ...(riderName ? { riderName } : {}),
      readTimestamps: getStoredReadTimestamps(),
    };
  } catch {
    return null;
  }
}

/**
 * Adopts a rider handoff found in the URL fragment, then removes it from the URL.
 * Never overwrites an identity this origin already has. Returns true if adopted.
 */
export function importRiderHandoffFromLocation(): boolean {
  if (typeof window === "undefined") return false;
  const rawHash = window.location.hash.replace(/^#/, "");
  if (!rawHash.includes(`${RIDER_HANDOFF_HASH_KEY}=`)) return false;

  const hashParams = new URLSearchParams(rawHash);
  const handoff = decodeRiderHandoff(hashParams.get(RIDER_HANDOFF_HASH_KEY));
  hashParams.delete(RIDER_HANDOFF_HASH_KEY);
  const remainingHash = hashParams.toString();
  try {
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}${remainingHash ? `#${remainingHash}` : ""}`,
    );
  } catch {
    // Ignore: some WebViews restrict history APIs.
  }

  if (!handoff) return false;
  try {
    const existing = window.localStorage.getItem(RIDER_ID_STORAGE_KEY);
    if (isValidChatId(existing)) return false;

    window.localStorage.setItem(RIDER_ID_STORAGE_KEY, handoff.riderId);
    if (
      handoff.riderName &&
      !window.localStorage.getItem(RIDER_NAME_STORAGE_KEY)?.trim()
    ) {
      window.localStorage.setItem(RIDER_NAME_STORAGE_KEY, handoff.riderName);
    }
    const reads = getStoredReadTimestamps();
    for (const [key, ts] of Object.entries(handoff.readTimestamps || {})) {
      const id = Number(key);
      reads[id] = Math.max(reads[id] || 0, ts);
    }
    window.localStorage.setItem(
      RIDER_READ_TIMESTAMPS_KEY,
      JSON.stringify(reads),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether an incoming Realtime message belongs to the active rider <-> session thread.
 */
export function doesMessageBelongToThread(
  msg: ChatMessage,
  activeSession: Pick<Session, "id" | "photographer_id"> | null,
  riderId: string,
): boolean {
  if (!activeSession || !riderId) return false;
  if (Number(msg.session_id) !== Number(activeSession.id)) return false;
  return msg.sender_id === riderId || msg.receiver_id === riderId;
}

/**
 * Merges an incoming or confirmed message into the thread chronologically,
 * deduplicating by database ID and reconciling optimistic temp messages.
 */
export function mergeRealtimeChatMessage(
  existing: ChatMessage[],
  incoming: ChatMessage,
): ChatMessage[] {
  const next = [...existing];

  if (incoming.id !== undefined && incoming.id !== null) {
    const existingByIdIdx = next.findIndex(
      (item) => String(item.id) === String(incoming.id),
    );
    if (existingByIdIdx !== -1) {
      next[existingByIdIdx] = { ...next[existingByIdIdx], ...incoming };
      return sortMessagesChronologically(next);
    }
  }

  const optimisticIdx = next.findIndex(
    (item) =>
      typeof item.id === "string" &&
      item.id.startsWith("temp_") &&
      item.sender_id === incoming.sender_id &&
      item.sender_type === incoming.sender_type &&
      Number(item.session_id) === Number(incoming.session_id) &&
      item.message_text === incoming.message_text &&
      (item.photo_url || null) === (incoming.photo_url || null),
  );

  if (optimisticIdx !== -1) {
    next[optimisticIdx] = incoming;
  } else {
    next.push(incoming);
  }

  return sortMessagesChronologically(next);
}

function sortMessagesChronologically(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => {
    const timeA = a.created_at ? Date.parse(a.created_at) : 0;
    const timeB = b.created_at ? Date.parse(b.created_at) : 0;
    if (timeA !== timeB) return timeA - timeB;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });
}

export interface ChatPhotoAttachment {
  originalUrl: string;
  driveFileId: string | null;
  filename: string;
  previewUrl: string;
  fallbackPreviewUrls: string[];
  fullPreviewUrl: string;
  fullFallbackUrls: string[];
  isEphemeralDriveStorageUrl: boolean;
}

function extractFilenameFromHashOrQuery(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, "https://carifoto.local");
    const hash = parsed.hash?.replace(/^#/, "") || "";
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      const docName = hashParams.get("doc") || hashParams.get("name");
      if (docName?.trim()) return docName.trim();
    }

    const queryName =
      parsed.searchParams.get("name") ||
      parsed.searchParams.get("fileName") ||
      parsed.searchParams.get("filename");
    if (queryName?.trim()) return queryName.trim();
  } catch {
    const hashMatch = rawUrl.match(/#doc=([^&]+)/i);
    if (hashMatch?.[1]) {
      try {
        return decodeURIComponent(hashMatch[1]).trim();
      } catch {
        return hashMatch[1].trim();
      }
    }
  }
  return null;
}

function extractFilenameFromMessageText(messageText?: string | null): string | null {
  if (!messageText) return null;
  const match = messageText.match(
    /([^\s/\\]+\.(?:jpe?g|png|webp|heic|dng|cr2|cr3|nef|arw))/i,
  );
  return match?.[1]?.trim() || null;
}

/**
 * Normalizes any chat photo_url (including Drive viewer URLs like
 * `https://drive.google.com/file/d/{id}/view#doc=IMG_8211.JPG`) into direct image
 * preview URLs, fallbacks, and a clean filename for direct in-chat HD downloads.
 */
export function parseChatPhotoAttachment(
  photoUrl?: string | null,
  messageText?: string | null,
): ChatPhotoAttachment | null {
  const trimmedUrl = photoUrl?.trim();
  if (!trimmedUrl) return null;

  if (trimmedUrl.startsWith("data:image/")) {
    const textName = extractFilenameFromMessageText(messageText);
    const filename = sanitizeDownloadFilename(textName || "CariFoto-gambar.jpg");
    return {
      originalUrl: trimmedUrl,
      driveFileId: null,
      filename,
      previewUrl: trimmedUrl,
      fallbackPreviewUrls: [],
      fullPreviewUrl: trimmedUrl,
      fullFallbackUrls: [],
      isEphemeralDriveStorageUrl: false,
    };
  }

  const driveFileId = extractDriveFileId(trimmedUrl);
  let pathFilename: string | null = null;
  if (!driveFileId) {
    try {
      const parsedPath = new URL(trimmedUrl, "https://carifoto.local").pathname;
      const lastSeg = decodeURIComponent(parsedPath.split("/").pop() || "");
      if (/\.(?:jpe?g|png|webp|heic)$/i.test(lastSeg)) {
        pathFilename = lastSeg;
      }
    } catch {
      pathFilename = null;
    }
  }

  const rawFilename =
    extractFilenameFromHashOrQuery(trimmedUrl) ||
    extractFilenameFromMessageText(messageText) ||
    pathFilename;
  const filename = sanitizeDownloadFilename(
    rawFilename ||
      (driveFileId ? `CariFoto-${driveFileId.slice(0, 8)}.jpg` : "CariFoto.jpg"),
  );

  if (driveFileId) {
    const directOriginalUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`;
    const inlineDownloadUrl = `/api/drive-download?id=${encodeURIComponent(driveFileId)}&name=${encodeURIComponent(filename)}&inline=1`;
    return {
      originalUrl: trimmedUrl,
      driveFileId,
      filename,
      previewUrl: getPermanentDrivePhotoUrl(driveFileId, 800),
      // Google-hosted fallbacks first; our proxy (Vercel bandwidth) only as a last resort.
      fallbackPreviewUrls: [
        `https://drive.google.com/thumbnail?id=${driveFileId}&sz=w800`,
        directOriginalUrl,
        inlineDownloadUrl,
      ],
      fullPreviewUrl: getPermanentDrivePhotoUrl(driveFileId, 1600),
      fullFallbackUrls: [
        `https://drive.google.com/thumbnail?id=${driveFileId}&sz=w1600`,
        directOriginalUrl,
        inlineDownloadUrl,
      ],
      isEphemeralDriveStorageUrl: false,
    };
  }

  return {
    originalUrl: trimmedUrl,
    driveFileId: null,
    filename,
    previewUrl: trimmedUrl,
    fallbackPreviewUrls: [],
    fullPreviewUrl: trimmedUrl,
    fullFallbackUrls: [],
    isEphemeralDriveStorageUrl: trimmedUrl.includes(
      "googleusercontent.com/drive-storage/",
    ),
  };
}

export interface ChatThreadSummary {
  sessionId: number;
  session: Session | null;
  photographerLabel: string;
  sessionSubtitle: string;
  lastMessage: ChatMessage;
  lastMessageTimestampMs: number;
  unreadCount: number;
  totalMessages: number;
}

export function getMessageTimestampMs(msg: Pick<ChatMessage, "created_at">): number {
  if (!msg.created_at) return 0;
  const parsed = Date.parse(msg.created_at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatMessagePreviewText(
  msg: Pick<ChatMessage, "message_text" | "photo_url">,
): string {
  const trimmed = msg.message_text?.trim() || "";
  if (msg.photo_url) {
    const attachment = parseChatPhotoAttachment(msg.photo_url, trimmed);
    if (
      !trimmed ||
      trimmed === "(Mengirim lampiran foto)" ||
      trimmed === attachment?.filename ||
      trimmed === `📄 ${attachment?.filename}` ||
      trimmed === `📷 ${attachment?.filename}`
    ) {
      return `📷 ${attachment?.filename || "Foto"}`;
    }
    return `📷 ${trimmed}`;
  }
  return trimmed || "Pesan baru";
}

/**
 * Groups all rider messages across sessions into sorted inbox summaries so the
 * global Live Chat view always shows which photographer sent a reply and unread counts.
 */
export function buildChatThreadSummaries(
  messages: ChatMessage[],
  sessions: Session[],
  readTimestamps: Record<number, number>,
  activeViewedSessionId?: number | null,
): ChatThreadSummary[] {
  const sessionsById = new Map<number, Session>(
    sessions.map((s) => [Number(s.id), s]),
  );
  const grouped = new Map<number, ChatMessage[]>();

  for (const msg of messages) {
    const sid = Number(msg.session_id);
    if (!Number.isFinite(sid) || sid <= 0) continue;
    const list = grouped.get(sid);
    if (list) {
      list.push(msg);
    } else {
      grouped.set(sid, [msg]);
    }
  }

  const summaries: ChatThreadSummary[] = [];

  for (const [sessionId, rawThread] of grouped.entries()) {
    const thread = sortMessagesChronologically(rawThread);
    const lastMessage = thread[thread.length - 1];
    if (!lastMessage) continue;

    const session = sessionsById.get(sessionId) || null;
    const lastPhotographerMsg = [...thread]
      .reverse()
      .find(
        (m) => m.sender_type === "PHOTOGRAPHER" && Boolean(m.sender_name?.trim()),
      );

    const igHandle = session?.instagram_link?.replace(/^@/, "").trim();
    const photographerName = lastPhotographerMsg?.sender_name?.trim();
    const photographerLabel = photographerName
      ? igHandle &&
        photographerName.toLowerCase() !== igHandle.toLowerCase()
        ? `${photographerName} (@${igHandle})`
        : photographerName
      : igHandle
        ? `@${igHandle}`
        : session?.location || `Fotografer Sesi #${sessionId}`;

    const sessionSubtitle = session
      ? `${session.location}${igHandle && !photographerLabel.includes(`@${igHandle}`) ? ` • @${igHandle}` : ""}`
      : `Sesi #${sessionId}`;

    const lastReadMs = readTimestamps[sessionId] || 0;
    const isCurrentlyViewing =
      activeViewedSessionId !== null &&
      activeViewedSessionId !== undefined &&
      Number(activeViewedSessionId) === sessionId;

    let unreadCount = 0;
    if (!isCurrentlyViewing) {
      for (const msg of thread) {
        if (msg.sender_type !== "PHOTOGRAPHER") continue;
        if (msg.is_read === true) continue;
        const ts = getMessageTimestampMs(msg);
        if (ts === 0 ? lastReadMs === 0 : ts > lastReadMs) {
          unreadCount += 1;
        }
      }
    }

    summaries.push({
      sessionId,
      session,
      photographerLabel,
      sessionSubtitle,
      lastMessage,
      lastMessageTimestampMs: getMessageTimestampMs(lastMessage),
      unreadCount,
      totalMessages: thread.length,
    });
  }

  return summaries.sort(
    (a, b) => b.lastMessageTimestampMs - a.lastMessageTimestampMs,
  );
}

export interface LiveChatOpenSignal {
  nonce: number;
  sessionId?: number;
  photoUrl?: string | null;
  photoCount?: number;
  prefillText?: string;
}

export interface LiveChatSessionContext {
  sessionId?: number;
  sessionLocation?: string | null;
  sessionDate?: string | null;
  instagramLink?: string | null;
  currentSubfolder?: string;
}

export function buildLiveChatSignalForPhotos(
  photos: Array<Pick<DriveItem, "id" | "name" | "webViewLink">>,
  context?: number | LiveChatSessionContext,
): LiveChatOpenSignal | null {
  if (!photos.length) return null;

  const resolvedContext: LiveChatSessionContext =
    typeof context === "number" ? { sessionId: context } : context || {};

  const first = photos[0];
  const prefillText = buildWhatsAppMessage({
    sessionLocation: resolvedContext.sessionLocation,
    sessionDate: resolvedContext.sessionDate,
    instagramLink: resolvedContext.instagramLink,
    currentSubfolder: resolvedContext.currentSubfolder,
    photos: photos.map((photo) => ({
      id: photo.id,
      webViewLink: photo.webViewLink,
      name: photo.name,
    })),
  });

  return {
    nonce: Date.now(),
    sessionId: resolvedContext.sessionId,
    photoUrl: getPermanentDrivePhotoUrl(first.id, 800),
    photoCount: photos.length,
    prefillText,
  };
}

export interface CopyablePaymentTarget {
  label: string;
  value: string;
}

/**
 * Extracts bank account / e-wallet numbers from payment messages so riders
 * can copy the account number in one tap.
 */
export function extractCopyablePaymentTargets(
  text?: string | null,
): CopyablePaymentTarget[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const seenValues = new Set<string>();
  const targets: CopyablePaymentTarget[] = [];

  let detectedBankName = "";

  for (const rawLine of lines) {
    const cleanLine = rawLine
      .replace(/^[•\-*\s]+/, "")
      .replace(/\*/g, "")
      .trim();
    if (!cleanLine) continue;

    const bankLineMatch = cleanLine.match(
      /^(?:bank|e-?wallet|metode)\s*[:=\-]\s*([a-zA-Z0-9\s]{2,25})$/i,
    );
    if (bankLineMatch?.[1]) {
      detectedBankName = bankLineMatch[1].trim();
      continue;
    }

    const explicitRekMatch = cleanLine.match(
      /(?:no\.?\s*rek(?:ening)?|rekening|no\.?\s*va|virtual\s*account)\s*[:=\-]?\s*([0-9][0-9\s.-]{4,24}[0-9])/i,
    );
    if (explicitRekMatch?.[1]) {
      const digits = explicitRekMatch[1].replace(/[\s.-]/g, "");
      if (digits.length >= 6 && !seenValues.has(digits)) {
        seenValues.add(digits);
        targets.push({
          label: detectedBankName
            ? `No. Rek (${detectedBankName})`
            : "No. Rekening",
          value: digits,
        });
      }
      continue;
    }

    const bankWithNumMatch = cleanLine.match(
      /\b(bca|bri|bni|mandiri|bsi|cimb|danamon|permata|seabank|jago|jenius|dana|ovo|gopay|shopeepay|linkaja)\b(?:\s*(?:no\.?\s*rek(?:ening)?|rekening|syariah|va))?\s*[:=\-]?\s*([0-9][0-9\s-]{4,24}[0-9])/i,
    );
    if (bankWithNumMatch?.[1] && bankWithNumMatch?.[2]) {
      const digits = bankWithNumMatch[2].replace(/[\s-]/g, "");
      if (digits.length >= 6 && !seenValues.has(digits)) {
        seenValues.add(digits);
        targets.push({
          label: bankWithNumMatch[1].toUpperCase(),
          value: digits,
        });
      }
    }
  }

  return targets;
}

export interface FormattedTextSegment {
  text: string;
  bold: boolean;
}

/**
 * Parses simple WhatsApp-style `*bold*` markers into text segments.
 */
export function parseWhatsAppBoldSegments(
  text: string,
): FormattedTextSegment[] {
  if (!text) return [];
  const segments: FormattedTextSegment[] = [];
  const regex = /\*([^*\n]+)\*/g;
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      segments.push({ text: text.slice(lastIndex, matchIndex), bold: false });
    }
    segments.push({ text: match[1], bold: true });
    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), bold: false });
  }

  return segments.length > 0 ? segments : [{ text, bold: false }];
}

export type ChatMessageReadState = "pending" | "sent" | "read";

export function getChatMessageReadState(
  msg: Pick<ChatMessage, "id" | "is_read">,
): ChatMessageReadState {
  if (typeof msg.id === "string" && msg.id.startsWith("temp_")) {
    return "pending";
  }
  return msg.is_read === true ? "read" : "sent";
}

export function formatChatTime(isoString?: string): string {
  if (!isoString) return "";
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}
