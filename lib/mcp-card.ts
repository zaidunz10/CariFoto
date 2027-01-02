// MCP Server Card (skema v1 dari modelcontextprotocol/experimental-ext-server-card): kartu nama
// server MCP CariFotoku untuk klien dan agen AI. Disajikan di /api/mcp/server-card (lokasi
// bawaan menurut spesifikasinya) dan /.well-known/mcp/server-card.json.
// Kartu ini sengaja tidak mendaftar alat: daftar alat diambil klien lewat tools/list.
import { createHash } from "node:crypto";
import {
  AGENT_SERVER_DESCRIPTION,
  AGENT_SERVER_NAME,
  AGENT_SERVER_TITLE,
  AGENT_SERVER_VERSION,
} from "./agent-tool-defs";
import { SUPPORTED_PROTOCOL_VERSIONS } from "./mcp-protocol";

export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_MEDIA_TYPE = "application/mcp-server-card+json";

export function buildServerCard(siteUrl: string) {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: AGENT_SERVER_NAME,
    version: AGENT_SERVER_VERSION,
    title: AGENT_SERVER_TITLE,
    description: AGENT_SERVER_DESCRIPTION,
    websiteUrl: siteUrl,
    // app/icon.png, 192 x 192.
    icons: [{ src: `${siteUrl}/icon.png`, mimeType: "image/png", sizes: ["192x192"] }],
    remotes: [
      {
        type: "streamable-http",
        url: `${siteUrl}/api/mcp`,
        supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      },
    ],
  };
}

const CARD_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET",
  "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
  "Access-Control-Expose-Headers": "ETag",
  "Cache-Control": "public, max-age=3600",
};

/** Jawaban HTTP kartu, dengan ETag supaya klien yang sudah punya salinannya dapat 304. */
export function serverCardResponse(request: Request, siteUrl: string): Response {
  const body = JSON.stringify(buildServerCard(siteUrl), null, 2);
  const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`;
  const sent = request.headers.get("if-none-match") ?? "";
  const matches = sent
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .some((value) => value === etag || value === "*");
  if (matches) return new Response(null, { status: 304, headers: { ...CARD_HEADERS, ETag: etag } });
  return new Response(body, {
    status: 200,
    headers: { ...CARD_HEADERS, ETag: etag, "Content-Type": `${SERVER_CARD_MEDIA_TYPE}; charset=utf-8` },
  });
}

export function serverCardPreflight(): Response {
  return new Response(null, { status: 204, headers: { ...CARD_HEADERS, "Access-Control-Max-Age": "86400" } });
}
