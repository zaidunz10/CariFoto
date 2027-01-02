import { getPublicSessions } from "@/lib/location-data";
import { handleMcpRequest, mcpParseError } from "@/lib/mcp-protocol";
import { clientIp, takeRateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";

// Server MCP baca-saja (Streamable HTTP, tanpa sesi, jawaban JSON). Logika protokol ada di
// lib/mcp-protocol.ts; di sini hanya Origin, batas permintaan per IP, ukuran isi, dan CORS.
// Datanya publik dan tanpa cookie atau login, jadi permintaan dari situs lain (klien MCP di
// browser) boleh. Data sesi dibaca dari cache halaman lokasi, bukan langsung dari Supabase.

const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60_000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID",
};

function jsonResponse(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

function errorBody(code: number, message: string) {
  return { jsonrpc: "2.0", id: null, error: { code, message } };
}

/** Membaca isi permintaan, berhenti begitu melewati batas (null = terlalu besar). */
async function readBodyLimited(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** https dari mana saja; http hanya dari komputer sendiri (alat uji MCP lokal). */
function isAllowedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !isAllowedOrigin(origin)) {
    return jsonResponse(403, errorBody(-32600, "Origin tidak diizinkan."));
  }
  if (!takeRateLimit(`mcp:${clientIp(request.headers)}`, RATE_LIMIT, RATE_WINDOW_MS)) {
    return jsonResponse(429, errorBody(-32000, "Terlalu banyak permintaan. Coba lagi sebentar lagi."), {
      "Retry-After": "60",
    });
  }

  const text = await readBodyLimited(request, MAX_BODY_BYTES).catch(() => "");
  if (text === null) {
    return jsonResponse(413, errorBody(-32600, "Isi permintaan terlalu besar."));
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    const parseError = mcpParseError();
    return jsonResponse(parseError.status, parseError.body);
  }

  const output = await handleMcpRequest(
    {
      body,
      protocolHeader: request.headers.get("mcp-protocol-version"),
      methodHeader: request.headers.get("mcp-method"),
      nameHeader: request.headers.get("mcp-name"),
    },
    { loadSessions: getPublicSessions, siteUrl: SITE_URL },
  );
  if (output.body === null) {
    return new Response(null, { status: output.status, headers: CORS_HEADERS });
  }
  return jsonResponse(output.status, output.body);
}

// Server ini tidak membuka aliran SSE, jadi GET dan DELETE dijawab 405 (diizinkan protokolnya).
function methodNotAllowed() {
  return new Response(
    "Server MCP CariFotoku. Kirim pesan JSON-RPC lewat POST. Kartu server: /api/mcp/server-card\n",
    {
      status: 405,
      headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS", "Content-Type": "text/plain; charset=utf-8" },
    },
  );
}

export function GET() {
  return methodNotAllowed();
}

export function DELETE() {
  return methodNotAllowed();
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400" } });
}
