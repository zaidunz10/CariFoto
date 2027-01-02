// Server MCP (Model Context Protocol) CariFotoku lewat Streamable HTTP: tanpa sesi, jawaban
// selalu JSON, hanya alat baca-saja dari lib/agent-tools. Melayani dua generasi protokol:
// - 2026-07-28: tanpa initialize; versi ada di _meta setiap permintaan dan di header
//   MCP-Protocol-Version, ditambah header Mcp-Method (dan Mcp-Name untuk tools/call).
// - 2025-11-25 dan sebelumnya: diawali initialize; header versi boleh kosong.
// Pure function: route app/api/mcp hanya mengurus HTTP, batas permintaan, dan CORS.
import {
  AGENT_INSTRUCTIONS,
  AGENT_SERVER_NAME,
  AGENT_SERVER_TITLE,
  AGENT_SERVER_VERSION,
  AGENT_TOOLS,
} from "./agent-tool-defs";
import { runAgentTool, UnknownAgentToolError, type AgentToolOutcome } from "./agent-tools";
import type { Session } from "./types";

export const MODERN_PROTOCOL_VERSION = "2026-07-28";
export const LEGACY_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const SUPPORTED_PROTOCOL_VERSIONS: string[] = [MODERN_PROTOCOL_VERSION, ...LEGACY_PROTOCOL_VERSIONS];

const META_VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
/** Daftar alat dan info server jarang berubah; klien boleh menyimpannya satu jam. */
const CACHE_TTL_MS = 60 * 60 * 1000;

const ERROR_PARSE = -32700;
const ERROR_INVALID_REQUEST = -32600;
const ERROR_METHOD_NOT_FOUND = -32601;
const ERROR_INVALID_PARAMS = -32602;
const ERROR_INTERNAL = -32603;
const ERROR_HEADER_MISMATCH = -32020;
const ERROR_UNSUPPORTED_VERSION = -32022;

const SERVER_INFO = { name: AGENT_SERVER_NAME, title: AGENT_SERVER_TITLE, version: AGENT_SERVER_VERSION };

export interface McpHttpInput {
  /** Isi permintaan yang sudah di-parse dari JSON. */
  body: unknown;
  protocolHeader: string | null;
  methodHeader: string | null;
  nameHeader: string | null;
}

export interface McpHttpOutput {
  status: number;
  /** null = tanpa isi (202 untuk notifikasi). */
  body: unknown | null;
}

export interface McpDeps {
  loadSessions: () => Promise<Session[]>;
  siteUrl: string;
}

type JsonRpcId = string | number | null;

function rpcError(status: number, id: JsonRpcId, code: number, message: string, data?: unknown): McpHttpOutput {
  const error: Record<string, unknown> = { code, message };
  if (data !== undefined) error.data = data;
  return { status, body: { jsonrpc: "2.0", id, error } };
}

function rpcResult(id: JsonRpcId, result: unknown): McpHttpOutput {
  return { status: 200, body: { jsonrpc: "2.0", id, result } };
}

/** Jawaban untuk JSON yang tidak bisa dibaca sama sekali. */
export function mcpParseError(): McpHttpOutput {
  return rpcError(400, null, ERROR_PARSE, "Isi permintaan bukan JSON yang valid.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolList() {
  return AGENT_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
  }));
}

async function callTool(params: Record<string, unknown>, deps: McpDeps) {
  const name = params.name;
  if (typeof name !== "string" || !name) return { error: "params.name wajib diisi nama alat." };
  try {
    const sessions = await deps.loadSessions();
    const outcome = runAgentTool(name, params.arguments, sessions, deps.siteUrl);
    if (!outcome.ok) {
      const { message } = outcome as Extract<AgentToolOutcome, { ok: false }>;
      return { result: { content: [{ type: "text", text: message }], isError: true } };
    }
    return {
      result: {
        content: [{ type: "text", text: JSON.stringify(outcome.data) }],
        structuredContent: outcome.data,
        isError: false,
      },
    };
  } catch (err) {
    if (err instanceof UnknownAgentToolError) return { error: err.message };
    return {
      result: {
        content: [{ type: "text", text: "Data CariFotoku sedang tidak bisa dibaca. Coba lagi sebentar lagi." }],
        isError: true,
      },
    };
  }
}

function negotiateLegacyVersion(requested: unknown): string {
  return typeof requested === "string" && (LEGACY_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LEGACY_PROTOCOL_VERSIONS[0];
}

async function handleLegacy(
  id: JsonRpcId,
  method: string,
  params: Record<string, unknown>,
  deps: McpDeps,
): Promise<McpHttpOutput> {
  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: negotiateLegacyVersion(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: AGENT_INSTRUCTIONS,
      });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: toolList() });
    case "tools/call": {
      const outcome = await callTool(params, deps);
      if ("error" in outcome) return rpcError(200, id, ERROR_INVALID_PARAMS, outcome.error ?? "Alat tidak dikenal.");
      return rpcResult(id, outcome.result);
    }
    default:
      return rpcError(200, id, ERROR_METHOD_NOT_FOUND, `Metode tidak didukung: ${method}`);
  }
}

async function handleModern(
  id: JsonRpcId,
  method: string,
  params: Record<string, unknown>,
  deps: McpDeps,
): Promise<McpHttpOutput> {
  const meta = { [META_SERVER_INFO_KEY]: SERVER_INFO };
  switch (method) {
    case "server/discover":
      return rpcResult(id, {
        resultType: "complete",
        supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
        capabilities: { tools: {} },
        instructions: AGENT_INSTRUCTIONS,
        ttlMs: CACHE_TTL_MS,
        cacheScope: "public",
        _meta: meta,
      });
    case "tools/list":
      return rpcResult(id, {
        resultType: "complete",
        tools: toolList(),
        ttlMs: CACHE_TTL_MS,
        cacheScope: "public",
        _meta: meta,
      });
    case "tools/call": {
      const outcome = await callTool(params, deps);
      if ("error" in outcome) return rpcError(200, id, ERROR_INVALID_PARAMS, outcome.error ?? "Alat tidak dikenal.");
      return rpcResult(id, { resultType: "complete", ...outcome.result, _meta: meta });
    }
    default:
      return rpcError(404, id, ERROR_METHOD_NOT_FOUND, `Metode tidak didukung: ${method}`);
  }
}

export async function handleMcpRequest(input: McpHttpInput, deps: McpDeps): Promise<McpHttpOutput> {
  const { body } = input;
  if (Array.isArray(body)) {
    return rpcError(400, null, ERROR_INVALID_REQUEST, "Kirim satu pesan JSON-RPC per permintaan (batch tidak didukung).");
  }
  if (!isRecord(body) || body.jsonrpc !== "2.0") {
    return rpcError(400, null, ERROR_INVALID_REQUEST, "Pesan harus JSON-RPC 2.0.");
  }

  const rawId = body.id;
  const hasValidId = typeof rawId === "string" || (typeof rawId === "number" && Number.isFinite(rawId));
  if (rawId !== undefined && !hasValidId) {
    return rpcError(400, null, ERROR_INVALID_REQUEST, "id harus berupa teks atau angka.");
  }
  const id = rawId as string | number | undefined;
  const method = body.method;
  if (typeof method !== "string" || !method) {
    // Server ini tidak pernah mengirim permintaan ke klien, jadi tidak menunggu jawaban apa pun.
    return rpcError(400, id ?? null, ERROR_INVALID_REQUEST, "Pesan tanpa method tidak diterima.");
  }
  if (body.params !== undefined && !isRecord(body.params)) {
    return rpcError(id === undefined ? 400 : 200, id ?? null, ERROR_INVALID_PARAMS, "params harus berupa objek.");
  }
  const params = (body.params ?? {}) as Record<string, unknown>;
  // Notifikasi (tanpa id) tidak dijawab dan tidak mengubah apa pun di server ini: selalu diterima.
  if (id === undefined) return { status: 202, body: null };

  // Generasi lama selalu diawali initialize (juga bila klien meminta versi yang lebih baru).
  if (method === "initialize") {
    try {
      return await handleLegacy(id, method, params, deps);
    } catch {
      return rpcError(500, id, ERROR_INTERNAL, "Server sedang bermasalah.");
    }
  }

  const meta = isRecord(params._meta) ? params._meta : {};
  const metaVersion = typeof meta[META_VERSION_KEY] === "string" ? (meta[META_VERSION_KEY] as string) : null;
  const header = input.protocolHeader?.trim() || null;
  const requested = metaVersion ?? header;

  if (requested !== null && !SUPPORTED_PROTOCOL_VERSIONS.includes(requested)) {
    return rpcError(400, id, ERROR_UNSUPPORTED_VERSION, `Versi protokol tidak didukung: ${requested}`, {
      supported: SUPPORTED_PROTOCOL_VERSIONS,
      requested,
    });
  }

  try {
    if (requested === MODERN_PROTOCOL_VERSION) {
      if (header !== metaVersion) {
        return rpcError(400, id, ERROR_HEADER_MISMATCH, "Header MCP-Protocol-Version harus sama dengan versi di _meta.");
      }
      if (input.methodHeader?.trim() !== method) {
        return rpcError(400, id, ERROR_HEADER_MISMATCH, "Header Mcp-Method harus sama dengan method.");
      }
      if (method === "tools/call" && input.nameHeader?.trim() !== params.name) {
        return rpcError(400, id, ERROR_HEADER_MISMATCH, "Header Mcp-Name harus sama dengan params.name.");
      }
      return await handleModern(id, method, params, deps);
    }
    // Tanpa header versi, klien lama dianggap memakai 2025-03-26 (aturan protokolnya).
    return await handleLegacy(id, method, params, deps);
  } catch {
    return rpcError(500, id, ERROR_INTERNAL, "Server sedang bermasalah.");
  }
}
