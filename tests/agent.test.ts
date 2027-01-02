import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_SERVER_DESCRIPTION, AGENT_TOOLS } from "../lib/agent-tool-defs";
import { runAgentTool, UnknownAgentToolError } from "../lib/agent-tools";
import { buildServerCard, SERVER_CARD_SCHEMA, serverCardResponse } from "../lib/mcp-card";
import {
  handleMcpRequest,
  LEGACY_PROTOCOL_VERSIONS,
  MODERN_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  type McpHttpInput,
} from "../lib/mcp-protocol";
import { packSessions, unpackSessions } from "../lib/session-pack";
import type { Session } from "../lib/types";

const SITE = "https://carifotoku.com";

const SESSIONS: Session[] = [
  {
    id: 10,
    photographer_id: "owner-a",
    location: "Ciwidey",
    session_date: "2027-01-01",
    whatsapp_number: "080000000001",
    instagram_link: "@Studio_A",
    price_single: 15000,
    min_qty_discount: 3,
    price_discount: 10000,
    drive_folder_id: "https://drive.google.com/drive/folders/folder-a",
    total_photos: 120,
    created_at: "2027-01-01T08:00:00",
    pin_rank: 0,
    pin_top: false,
  },
  {
    id: 11,
    location: "ciwidey ",
    session_date: "2027-01-01",
    instagram_link: "studio_b",
    total_photos: 0,
    created_at: "2027-01-01T09:00:00",
    pin_rank: 1,
    pin_top: true,
  },
  {
    id: 12,
    location: "Satmori Lembang",
    session_date: "2026-12-28",
    instagram_link: "studio_a",
    total_photos: 80,
    created_at: "2026-12-28T07:00:00",
  },
  {
    id: 13,
    location: "Cijapati",
    session_date: null,
    instagram_link: null,
    total_photos: 40,
    created_at: "2026-12-20T10:00:00",
  },
];

function search(args: unknown) {
  const outcome = runAgentTool("cari_sesi", args, SESSIONS, SITE);
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  return (outcome as { ok: true; data: { jumlah_cocok: number; sesi: Array<Record<string, unknown>> } }).data;
}

test("cari_sesi: per lokasi, ejaan berbeda dianggap satu, akun prioritas lebih dulu pada tanggal sama", () => {
  const data = search({ lokasi: "CIWIDEY" });
  assert.equal(data.jumlah_cocok, 2);
  assert.deepEqual(data.sesi.map((s) => s.id), [11, 10]);
  assert.equal(data.sesi[0].lokasi, "Ciwidey");
  assert.equal(data.sesi[0].url, `${SITE}/session/11`);
  // Jumlah foto 0 tidak ditulis; fotografer tanpa @ dan huruf kecil.
  assert.equal("jumlah_foto" in data.sesi[0], false);
  assert.equal(data.sesi[1].fotografer, "studio_a");
  assert.equal(data.sesi[1].jumlah_foto, 120);
});

test("cari_sesi: urutan kata lokasi bebas, tanggal persis dan rentang, fotografer", () => {
  assert.deepEqual(search({ lokasi: "lembang satmori" }).sesi.map((s) => s.id), [12]);
  assert.deepEqual(search({ tanggal: "2026-12-28" }).sesi.map((s) => s.id), [12]);
  assert.deepEqual(
    search({ tanggal_dari: "2026-12-20", tanggal_sampai: "2026-12-31" }).sesi.map((s) => s.id),
    [12, 13],
  );
  assert.deepEqual(search({ fotografer: "@STUDIO_A" }).sesi.map((s) => s.id), [10, 12]);
  assert.deepEqual(search({}).sesi.map((s) => s.id), [11, 10, 12, 13]);
  // Sesi tanpa session_date memakai tanggal unggah.
  assert.equal(search({ lokasi: "cijapati" }).sesi[0].tanggal, "2026-12-20");
});

test("cari_sesi: batas membatasi daftar, jumlah_cocok tetap semua", () => {
  const data = search({ batas: 1 });
  assert.equal(data.jumlah_cocok, 4);
  assert.equal(data.sesi.length, 1);
});

test("cari_sesi: tidak pernah membuka nomor WhatsApp, link Drive, harga, atau pemilik akun", () => {
  const text = JSON.stringify(search({}));
  for (const secret of ["080000000001", "folder-a", "owner-a", "15000", "whatsapp", "drive", "price"]) {
    assert.equal(text.includes(secret), false, secret);
  }
});

test("cari_sesi: argumen salah menjadi pesan untuk agen", () => {
  const bad = [
    { tanggal: "2027-02-30" },
    { tanggal: "02-01-2027" },
    { tanggal_dari: "2027-01-05", tanggal_sampai: "2027-01-01" },
    { batas: 0 },
    { batas: 51 },
    { batas: "5" },
    { lokasi: 5 },
    { plat: "D 1234 AB" },
    "ciwidey",
    [1, 2],
  ];
  for (const args of bad) {
    const outcome = runAgentTool("cari_sesi", args, SESSIONS, SITE);
    assert.equal(outcome.ok, false, JSON.stringify(args));
  }
  assert.throws(() => runAgentTool("hapus_foto", {}, SESSIONS, SITE), UnknownAgentToolError);
});

test("daftar_lokasi: lokasi paling ramai lebih dulu, dengan url halaman lokasi", () => {
  const outcome = runAgentTool("daftar_lokasi", undefined, SESSIONS, SITE);
  assert.equal(outcome.ok, true);
  const lokasi = (outcome as { ok: true; data: { lokasi: Array<Record<string, unknown>> } }).data.lokasi;
  assert.deepEqual(lokasi[0], {
    nama: "Ciwidey",
    jumlah_sesi: 2,
    tanggal_terbaru: "2027-01-01",
    url: `${SITE}/lokasi/ciwidey`,
  });
  assert.equal(lokasi.length, 3);
  assert.equal(runAgentTool("daftar_lokasi", { x: 1 }, SESSIONS, SITE).ok, false);
});

const deps = { loadSessions: async () => SESSIONS, siteUrl: SITE };

function legacy(body: unknown, protocolHeader: string | null = "2025-11-25"): McpHttpInput {
  return { body, protocolHeader, methodHeader: null, nameHeader: null };
}

function modern(method: string, params: Record<string, unknown> = {}, headers: Partial<McpHttpInput> = {}): McpHttpInput {
  return {
    body: {
      jsonrpc: "2.0",
      id: 7,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    protocolHeader: MODERN_PROTOCOL_VERSION,
    methodHeader: method,
    nameHeader: typeof params.name === "string" ? params.name : null,
    ...headers,
  };
}

type RpcBody = { id: unknown; result?: Record<string, unknown>; error?: { code: number; data?: unknown } };

test("MCP lama: initialize menawar versi, lalu tools/list dan tools/call", async () => {
  for (const [requested, expected] of [
    ["2025-06-18", "2025-06-18"],
    ["2025-03-26", "2025-03-26"],
    [MODERN_PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSIONS[0]],
    ["1999-01-01", LEGACY_PROTOCOL_VERSIONS[0]],
  ]) {
    const out = await handleMcpRequest(
      legacy({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: requested, capabilities: {} } }, null),
      deps,
    );
    assert.equal(out.status, 200);
    const result = (out.body as RpcBody).result!;
    assert.equal(result.protocolVersion, expected);
    assert.deepEqual(result.capabilities, { tools: { listChanged: false } });
    assert.equal((result.serverInfo as { name: string }).name, "com.carifotoku/cari-foto");
  }

  const initialized = await handleMcpRequest(legacy({ jsonrpc: "2.0", method: "notifications/initialized" }), deps);
  assert.deepEqual(initialized, { status: 202, body: null });

  const list = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: "a", method: "tools/list" }, null), deps);
  const tools = (list.body as RpcBody).result!.tools as Array<{ name: string; annotations: { readOnlyHint: boolean } }>;
  assert.deepEqual(tools.map((t) => t.name), ["cari_sesi", "daftar_lokasi"]);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint === true));
  assert.equal("resultType" in (list.body as RpcBody).result!, false);

  const call = await handleMcpRequest(
    legacy({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "cari_sesi", arguments: { lokasi: "ciwidey" } } }),
    deps,
  );
  const result = (call.body as RpcBody).result as {
    content: { type: string; text: string }[];
    structuredContent: { jumlah_cocok: number };
    isError: boolean;
  };
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent.jumlah_cocok, 2);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);

  const badArgs = await handleMcpRequest(
    legacy({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "cari_sesi", arguments: { tanggal: "besok" } } }),
    deps,
  );
  assert.equal(((badArgs.body as RpcBody).result as { isError: boolean }).isError, true);

  const unknownTool = await handleMcpRequest(
    legacy({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "hapus_foto" } }),
    deps,
  );
  assert.equal((unknownTool.body as RpcBody).error!.code, -32602);

  const unknownMethod = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: 5, method: "resources/list" }), deps);
  assert.equal(unknownMethod.status, 200);
  assert.equal((unknownMethod.body as RpcBody).error!.code, -32601);

  const ping = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: 6, method: "ping" }), deps);
  assert.deepEqual((ping.body as RpcBody).result, {});
});

test("MCP 2026-07-28: server/discover, tools/list, tools/call dengan header yang cocok", async () => {
  const discover = await handleMcpRequest(modern("server/discover"), deps);
  assert.equal(discover.status, 200);
  const info = (discover.body as RpcBody).result!;
  assert.equal(info.resultType, "complete");
  assert.deepEqual(info.supportedVersions, SUPPORTED_PROTOCOL_VERSIONS);
  assert.equal(info.cacheScope, "public");
  assert.equal(typeof info.ttlMs, "number");
  assert.ok(info._meta);

  const list = await handleMcpRequest(modern("tools/list"), deps);
  const listResult = (list.body as RpcBody).result!;
  assert.equal(listResult.resultType, "complete");
  assert.equal((listResult.tools as unknown[]).length, AGENT_TOOLS.length);

  const call = await handleMcpRequest(modern("tools/call", { name: "daftar_lokasi", arguments: {} }), deps);
  const callResult = (call.body as RpcBody).result!;
  assert.equal(callResult.resultType, "complete");
  assert.equal(callResult.isError, false);

  const note = await handleMcpRequest(
    { ...modern("notifications/cancelled"), body: { jsonrpc: "2.0", method: "notifications/cancelled", params: {} } },
    deps,
  );
  assert.equal(note.status, 202);
});

test("MCP 2026-07-28: header tidak cocok dan versi asing ditolak dengan kode yang benar", async () => {
  const noHeader = await handleMcpRequest(modern("tools/list", {}, { protocolHeader: null }), deps);
  assert.equal(noHeader.status, 400);
  assert.equal((noHeader.body as RpcBody).error!.code, -32020);

  const wrongMethod = await handleMcpRequest(modern("tools/list", {}, { methodHeader: "tools/call" }), deps);
  assert.equal((wrongMethod.body as RpcBody).error!.code, -32020);

  const noName = await handleMcpRequest(modern("tools/call", { name: "cari_sesi" }, { nameHeader: null }), deps);
  assert.equal(noName.status, 400);
  assert.equal((noName.body as RpcBody).error!.code, -32020);

  const future = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: 9, method: "tools/list" }, "2099-01-01"), deps);
  assert.equal(future.status, 400);
  const error = (future.body as RpcBody).error!;
  assert.equal(error.code, -32022);
  assert.deepEqual(error.data, { supported: SUPPORTED_PROTOCOL_VERSIONS, requested: "2099-01-01" });

  const removed = await handleMcpRequest(modern("ping"), deps);
  assert.equal(removed.status, 404);
  assert.equal((removed.body as RpcBody).error!.code, -32601);
});

test("MCP: pesan rusak ditolak", async () => {
  const batch = await handleMcpRequest(legacy([{ jsonrpc: "2.0", id: 1, method: "ping" }]), deps);
  assert.equal(batch.status, 400);
  const notRpc = await handleMcpRequest(legacy({ id: 1, method: "ping" }), deps);
  assert.equal(notRpc.status, 400);
  const response = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: 1, result: {} }), deps);
  assert.equal(response.status, 400);
  const badParams = await handleMcpRequest(legacy({ jsonrpc: "2.0", id: 1, method: "tools/list", params: [] }), deps);
  assert.equal((badParams.body as RpcBody).error!.code, -32602);
  const failing = await handleMcpRequest(
    legacy({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "cari_sesi" } }),
    { siteUrl: SITE, loadSessions: async () => Promise.reject(new Error("db down")) },
  );
  assert.equal(((failing.body as RpcBody).result as { isError: boolean }).isError, true);
});

test("Server Card mengikuti skema v1 dan tidak mendaftar alat", async () => {
  const card = buildServerCard(SITE);
  assert.equal(card.$schema, SERVER_CARD_SCHEMA);
  assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.ok(AGENT_SERVER_DESCRIPTION.length >= 1 && AGENT_SERVER_DESCRIPTION.length <= 100);
  assert.ok(card.title.length <= 100);
  assert.match(card.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(card.remotes, [
    { type: "streamable-http", url: `${SITE}/api/mcp`, supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS },
  ]);
  assert.equal("tools" in card, false);

  const first = serverCardResponse(new Request(`${SITE}/.well-known/mcp/server-card.json`), SITE);
  assert.equal(first.status, 200);
  assert.match(first.headers.get("content-type") ?? "", /^application\/mcp-server-card\+json/);
  assert.equal(first.headers.get("access-control-allow-origin"), "*");
  const etag = first.headers.get("etag")!;
  assert.deepEqual(JSON.parse(await first.text()), card);
  const again = serverCardResponse(
    new Request(`${SITE}/api/mcp/server-card`, { headers: { "If-None-Match": `W/${etag}` } }),
    SITE,
  );
  assert.equal(again.status, 304);
});

test("Daftar sesi ringkas: kolom yang tidak dipakai daftar dibuang, sisanya utuh", () => {
  const packed = packSessions(SESSIONS);
  for (const dropped of ["price_single", "min_qty_discount", "price_discount", "drive_folder_id", "photographer_id"]) {
    assert.equal(packed.k.includes(dropped), false, dropped);
  }
  const restored = unpackSessions(JSON.parse(JSON.stringify(packed)));
  assert.equal(restored.length, SESSIONS.length);
  assert.equal(restored[0].whatsapp_number, "080000000001");
  assert.equal(restored[1].pin_top, true);
  assert.equal(restored[3].session_date, null);
  // Kolom yang tidak ada di sebuah baris menjadi null, seperti dari database.
  assert.equal(restored[1].whatsapp_number, null);
  assert.deepEqual(unpackSessions(packSessions([])), []);
});

test("Daftar sesi ringkas: teks berulang dirujuk lewat kamus dan kembali utuh", () => {
  const many: Session[] = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    location: i % 2 ? "Ciwidey" : "Lembang",
    session_date: `2027-01-0${(i % 3) + 1}`,
    instagram_link: i % 2 ? "studio_a" : null,
    whatsapp_number: "0800",
    total_photos: i * 10,
    created_at: `2027-01-01T0${i}:00:00`,
    pin_top: i === 0,
  }));
  const packed = packSessions(many);
  assert.deepEqual(packed.d?.location, ["Lembang", "Ciwidey"]);
  assert.deepEqual(packed.d?.session_date, ["2027-01-01", "2027-01-02", "2027-01-03"]);
  // Teks yang semuanya berbeda dan kolom angka tidak memakai kamus.
  assert.equal(packed.d?.created_at, undefined);
  assert.equal(packed.d?.total_photos, undefined);
  const restored = unpackSessions(JSON.parse(JSON.stringify(packed)));
  assert.deepEqual(restored, many);
});
