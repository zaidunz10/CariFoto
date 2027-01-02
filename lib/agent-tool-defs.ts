// Identitas dan skema alat untuk agen AI, tanpa logika pencarian, supaya browser (WebMCP)
// cukup memuat bagian kecil ini. Dipakai juga oleh server MCP dan Server Card.

export const AGENT_SERVER_NAME = "com.carifotoku/cari-foto";
export const AGENT_SERVER_TITLE = "CariFotoku";
export const AGENT_SERVER_VERSION = "1.0.0";
/** Maksimal 100 karakter (aturan Server Card). */
export const AGENT_SERVER_DESCRIPTION =
  "Cari sesi foto motor dari fotografer jalanan per lokasi, tanggal, dan fotografer.";

export const AGENT_INSTRUCTIONS = [
  "CariFotoku (carifotoku.com) mengumpulkan sesi foto motor dari fotografer jalanan, misalnya sunmori dan satmori di Ciwidey, Lembang, dan Cijapati.",
  "Pakai daftar_lokasi untuk melihat spot yang ada, lalu cari_sesi dengan lokasi dan tanggal riding.",
  "Setiap sesi punya url. Buka url itu di browser untuk melihat foto, mencari foto lewat Scan Motor AI atau ciri motor, lalu mengunduh versi HD dari fotografernya.",
  "Server ini hanya membaca data publik. Tidak ada nomor plat, nomor WhatsApp, atau data pembeli.",
].join(" ");

export const AGENT_TOOL_LIMITS = { maxResults: 50, defaultResults: 20 } as const;
const MAX_RESULTS = AGENT_TOOL_LIMITS.maxResults;
const DEFAULT_RESULTS = AGENT_TOOL_LIMITS.defaultResults;
const DATE_PATTERN = "^\\d{4}-\\d{2}-\\d{2}$";

export interface AgentToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: true;
    openWorldHint: false;
  };
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const dateField = (description: string) => ({ type: "string", pattern: DATE_PATTERN, description });

export const AGENT_TOOLS: AgentToolDefinition[] = [
  {
    name: "cari_sesi",
    title: "Cari sesi foto",
    description:
      "Cari sesi foto (album) yang diunggah fotografer jalanan di CariFotoku, menurut lokasi, tanggal riding, atau fotografer. Hasilnya sesi terbaru lebih dulu, masing-masing dengan url halaman sesinya. Foto rider dicari di halaman sesi itu.",
    inputSchema: {
      type: "object",
      properties: {
        lokasi: {
          type: "string",
          description: "Nama lokasi atau spot, misalnya Ciwidey atau Lembang. Kosongkan untuk semua lokasi.",
        },
        tanggal: dateField("Tanggal riding persis (YYYY-MM-DD, waktu Indonesia barat)."),
        tanggal_dari: dateField("Awal rentang tanggal, ikut dihitung (YYYY-MM-DD)."),
        tanggal_sampai: dateField("Akhir rentang tanggal, ikut dihitung (YYYY-MM-DD)."),
        fotografer: {
          type: "string",
          description: "Username Instagram fotografer, boleh dengan atau tanpa @.",
        },
        batas: {
          type: "integer",
          minimum: 1,
          maximum: MAX_RESULTS,
          default: DEFAULT_RESULTS,
          description: `Jumlah sesi paling banyak yang dikembalikan (1 sampai ${MAX_RESULTS}).`,
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        jumlah_cocok: { type: "integer", description: "Jumlah semua sesi yang cocok, sebelum dibatasi." },
        sesi: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "integer" },
              lokasi: { type: "string" },
              tanggal: { type: "string", description: "YYYY-MM-DD" },
              fotografer: { type: "string", description: "Username Instagram, tanpa @." },
              jumlah_foto: { type: "integer" },
              url: { type: "string" },
            },
            required: ["id", "lokasi", "url"],
          },
        },
      },
      required: ["jumlah_cocok", "sesi"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "daftar_lokasi",
    title: "Daftar lokasi",
    description:
      "Daftar lokasi atau spot yang punya sesi foto di CariFotoku, dengan jumlah sesi dan tanggal sesi terbaru. Lokasi paling ramai lebih dulu.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: {
        lokasi: {
          type: "array",
          items: {
            type: "object",
            properties: {
              nama: { type: "string" },
              jumlah_sesi: { type: "integer" },
              tanggal_terbaru: { type: "string", description: "YYYY-MM-DD" },
              url: { type: "string" },
            },
            required: ["nama", "jumlah_sesi", "url"],
          },
        },
      },
      required: ["lokasi"],
    },
    annotations: READ_ONLY,
  },
];
