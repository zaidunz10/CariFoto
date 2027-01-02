"use client";

import { useEffect } from "react";
import { AGENT_TOOLS } from "@/lib/agent-tool-defs";

// WebMCP: mendaftarkan alat baca-saja CariFotoku ke agen AI di browser (Chrome memakai
// document.modelContext, versi lama dan polyfill memakai navigator.modelContext). Browser tanpa
// WebMCP tidak menjalankan apa pun. Alatnya memanggil server MCP situs ini (/api/mcp).

interface ModelContextLike {
  registerTool: (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => unknown;
}

interface ToolCallResult {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

let nextRequestId = 1;

async function callServerTool(name: string, args: unknown, signal?: AbortSignal): Promise<ToolCallResult> {
  const response = await fetch("/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextRequestId++,
      method: "tools/call",
      params: { name, arguments: args ?? {} },
    }),
    signal,
  });
  const payload = (await response.json().catch(() => null)) as {
    result?: ToolCallResult;
    error?: { message?: string };
  } | null;
  if (!payload) throw new Error(`Server CariFotoku menjawab ${response.status}.`);
  if (payload.error || !payload.result) {
    throw new Error(payload.error?.message || `Server CariFotoku menjawab ${response.status}.`);
  }
  return payload.result;
}

function resultText(result: ToolCallResult): string {
  return (result.content ?? []).map((part) => part.text ?? "").join("\n");
}

function hasUnregister(value: unknown): value is { unregister: () => void } {
  return typeof value === "object" && value !== null && typeof (value as { unregister?: unknown }).unregister === "function";
}

export default function AgentTools() {
  useEffect(() => {
    const native = (document as unknown as { modelContext?: ModelContextLike }).modelContext;
    const legacy = (navigator as unknown as { modelContext?: ModelContextLike }).modelContext;
    const context = native ?? legacy;
    if (!context || typeof context.registerTool !== "function") return;

    const controller = new AbortController();
    const unregisters: Array<() => void> = [];
    const keep = (registration: unknown) => {
      if (hasUnregister(registration)) unregisters.push(() => registration.unregister());
    };

    for (const tool of AGENT_TOOLS) {
      const definition: Record<string, unknown> = {
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { readOnlyHint: true },
        execute: async (input: unknown, options?: { signal?: AbortSignal }) => {
          const result = await callServerTool(tool.name, input, options?.signal);
          // Versi lama (navigator.modelContext) mengharapkan hasil berbentuk MCP.
          if (!native) return result;
          if (result.isError) throw new Error(resultText(result) || "Alat CariFotoku gagal.");
          return result.structuredContent ?? resultText(result);
        },
      };
      // Bentuk hasil hanya dijanjikan pada versi yang mengembalikan data terstruktur.
      if (native) definition.outputSchema = tool.outputSchema;
      try {
        const registration = context.registerTool(definition, { signal: controller.signal });
        if (typeof (registration as PromiseLike<unknown> | null)?.then === "function") {
          (registration as PromiseLike<unknown>).then(keep, () => undefined);
        } else {
          keep(registration);
        }
      } catch {
        // Nama sudah terdaftar atau bentuk API berubah: situs tetap jalan tanpa alat ini.
      }
    }

    return () => {
      controller.abort();
      for (const unregister of unregisters) {
        try {
          unregister();
        } catch {
          // Sudah dilepas.
        }
      }
    };
  }, []);

  return null;
}
