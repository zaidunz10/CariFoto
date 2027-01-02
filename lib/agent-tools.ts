// Alat untuk agen AI: dipakai server MCP (/api/mcp) dan WebMCP di browser (components/AgentTools).
// Hanya membaca data publik yang juga tampil di situs. Tidak ada nomor plat, nomor WhatsApp,
// link Drive, atau data pembeli. Fungsi murni (tanpa import Next), jadi bisa dites langsung.
import { AGENT_TOOLS, AGENT_TOOL_LIMITS, type AgentToolDefinition } from "./agent-tool-defs";
import { listLocations, locationSlug } from "./locations";
import { photographerSlug } from "./photographers";
import type { Session } from "./types";

const { maxResults: MAX_RESULTS, defaultResults: DEFAULT_RESULTS } = AGENT_TOOL_LIMITS;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface AgentSession {
  id: number;
  lokasi: string;
  tanggal?: string;
  fotografer?: string;
  jumlah_foto?: number;
  url: string;
}

export interface AgentLocation {
  nama: string;
  jumlah_sesi: number;
  tanggal_terbaru?: string;
  url: string;
}

export type AgentToolOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; message: string };

export class UnknownAgentToolError extends Error {
  constructor(name: string) {
    super(`Alat tidak dikenal: ${name}`);
  }
}

function sessionDay(session: Session): string {
  return (session.session_date || session.created_at || "").slice(0, 10);
}

function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function readText(args: Record<string, unknown>, key: string, maxLength: number): string | null | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return null;
  return trimmed || undefined;
}

function readDate(args: Record<string, unknown>, key: string): string | null | undefined {
  const value = readText(args, key, 10);
  if (value === undefined || value === null) return value;
  return isRealDate(value) ? value : null;
}

/** Sesi yang cocok, terbaru lebih dulu; pada tanggal yang sama akun prioritas lebih dulu (seperti di situs). */
export function searchAgentSessions(
  sessions: Session[],
  filter: { lokasi?: string; dari?: string; sampai?: string; fotografer?: string },
): Session[] {
  // "lembang satmori" tetap menemukan "Satmori Lembang": setiap kata harus ada di nama lokasi.
  const locationWords = filter.lokasi ? locationSlug(filter.lokasi).split("-").filter(Boolean) : [];
  const photographerQuery = filter.fotografer ? photographerSlug(filter.fotografer) : "";
  return sessions
    .filter((session) => {
      if (locationWords.length > 0) {
        const slug = locationSlug(session.location);
        if (!locationWords.every((word) => slug.includes(word))) return false;
      }
      if (photographerQuery && photographerSlug(session.instagram_link) !== photographerQuery) return false;
      const day = sessionDay(session);
      if (filter.dari && (!day || day < filter.dari)) return false;
      if (filter.sampai && (!day || day > filter.sampai)) return false;
      return true;
    })
    .sort((a, b) => {
      const byDay = sessionDay(b).localeCompare(sessionDay(a));
      if (byDay !== 0) return byDay;
      const topA = a.pin_top ? 0 : 1;
      const topB = b.pin_top ? 0 : 1;
      if (topA !== topB) return topA - topB;
      const rankA = a.pin_rank && a.pin_rank > 0 ? a.pin_rank : Number.MAX_SAFE_INTEGER;
      const rankB = b.pin_rank && b.pin_rank > 0 ? b.pin_rank : Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return b.id - a.id;
    });
}

function toAgentSession(session: Session, locationNames: Map<string, string>, siteUrl: string): AgentSession {
  const slug = locationSlug(session.location);
  const result: AgentSession = {
    id: session.id,
    lokasi: locationNames.get(slug) || (session.location ?? "").trim(),
    url: `${siteUrl}/session/${session.id}`,
  };
  const day = sessionDay(session);
  if (day) result.tanggal = day;
  const handle = photographerSlug(session.instagram_link);
  if (handle) result.fotografer = handle;
  if (typeof session.total_photos === "number" && session.total_photos > 0) result.jumlah_foto = session.total_photos;
  return result;
}

function runSearch(args: Record<string, unknown>, sessions: Session[], siteUrl: string): AgentToolOutcome {
  const lokasi = readText(args, "lokasi", 80);
  const fotografer = readText(args, "fotografer", 80);
  const tanggal = readDate(args, "tanggal");
  const tanggalDari = readDate(args, "tanggal_dari");
  const tanggalSampai = readDate(args, "tanggal_sampai");
  if (lokasi === null) return { ok: false, message: "lokasi harus berupa teks, paling panjang 80 karakter." };
  if (fotografer === null) return { ok: false, message: "fotografer harus berupa teks, paling panjang 80 karakter." };
  if (tanggal === null || tanggalDari === null || tanggalSampai === null) {
    return { ok: false, message: "Tanggal harus berupa tanggal asli dengan format YYYY-MM-DD, misalnya 2027-01-02." };
  }

  let batas: number = DEFAULT_RESULTS;
  if (args.batas !== undefined && args.batas !== null) {
    const value = args.batas;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_RESULTS) {
      return { ok: false, message: `batas harus bilangan bulat 1 sampai ${MAX_RESULTS}.` };
    }
    batas = value;
  }

  const dari = tanggal ?? tanggalDari;
  const sampai = tanggal ?? tanggalSampai;
  if (dari && sampai && dari > sampai) {
    return { ok: false, message: "tanggal_dari tidak boleh sesudah tanggal_sampai." };
  }

  const matches = searchAgentSessions(sessions, { lokasi, dari, sampai, fotografer });
  const locationNames = new Map(listLocations(sessions).map((location) => [location.slug, location.name]));
  return {
    ok: true,
    data: {
      jumlah_cocok: matches.length,
      sesi: matches.slice(0, batas).map((session) => toAgentSession(session, locationNames, siteUrl)),
    },
  };
}

function runLocationList(sessions: Session[], siteUrl: string): AgentToolOutcome {
  const lokasi: AgentLocation[] = listLocations(sessions).map((location) => {
    const item: AgentLocation = {
      nama: location.name,
      jumlah_sesi: location.sessionCount,
      url: `${siteUrl}/lokasi/${location.slug}`,
    };
    if (location.latestDate) item.tanggal_terbaru = location.latestDate;
    return item;
  });
  return { ok: true, data: { lokasi } };
}

export function findAgentTool(name: string): AgentToolDefinition | undefined {
  return AGENT_TOOLS.find((tool) => tool.name === name);
}

/**
 * Menjalankan satu alat. Argumen yang salah menjadi `{ ok: false }` (pesan untuk agen),
 * nama alat yang tidak ada melempar UnknownAgentToolError.
 */
export function runAgentTool(
  name: string,
  rawArgs: unknown,
  sessions: Session[],
  siteUrl: string,
): AgentToolOutcome {
  const tool = findAgentTool(name);
  if (!tool) throw new UnknownAgentToolError(name);

  if (rawArgs !== undefined && rawArgs !== null && (typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
    return { ok: false, message: "arguments harus berupa objek JSON." };
  }
  const args = (rawArgs ?? {}) as Record<string, unknown>;
  const allowed = Object.keys((tool.inputSchema.properties ?? {}) as Record<string, unknown>);
  const unknownKeys = Object.keys(args).filter((key) => !allowed.includes(key));
  if (unknownKeys.length > 0) {
    const hint = allowed.length ? ` Yang dikenal: ${allowed.join(", ")}.` : " Alat ini tidak memakai argumen.";
    return { ok: false, message: `Argumen tidak dikenal: ${unknownKeys.join(", ")}.${hint}` };
  }

  if (tool.name === "cari_sesi") return runSearch(args, sessions, siteUrl);
  return runLocationList(sessions, siteUrl);
}
