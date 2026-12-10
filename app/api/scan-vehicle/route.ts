import { NextRequest, NextResponse } from "next/server";
import {
  parseAndNormalizeVehicleScanResponse,
  VEHICLE_SCAN_PROMPT,
} from "@/lib/vehicle-scan";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
// Tried in order: a strong, low-cost vision model first, then a second vision model from another vendor.
// Override with OPENROUTER_MODEL (one id, or several separated by commas).
const DEFAULT_OPENROUTER_MODELS = ["google/gemini-4-hydrogen", "openai/gpt-6.2-sol"];

interface OpenRouterChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }> | null;
    };
    finish_reason?: string;
  }>;
  error?: {
    code?: number | string;
    message?: string;
  };
}

function getConfiguredOpenRouterApiKey(): string | null {
  return process.env.OPENROUTER_API_KEY?.trim() || null;
}

function getConfiguredModels(): string[] {
  const configured = (process.env.OPENROUTER_MODEL || "")
    .split(/[\s,]+/)
    .map((model) => model.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_OPENROUTER_MODELS;
}

/** Errors worth retrying with the next model (model unavailable, overloaded, provider down). */
function shouldTryNextModel(status: number): boolean {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

function readMessageText(payload: OpenRouterChatResponse): string {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("\n")
      .trim();
  }
  return "";
}

async function extractImagePayload(request: NextRequest): Promise<{
  base64: string;
  mimeType: string;
}> {
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const imageFile = formData.get("image");

    if (!(imageFile instanceof File) || imageFile.size === 0) {
      throw new Error("File foto motor wajib diunggah.");
    }

    if (imageFile.size > MAX_IMAGE_BYTES) {
      throw new Error("Ukuran foto maksimal 10 MB.");
    }

    const mimeType = imageFile.type || "image/jpeg";
    if (!mimeType.startsWith("image/")) {
      throw new Error("Format file harus berupa gambar (JPG/PNG/WEBP).");
    }

    const buffer = Buffer.from(await imageFile.arrayBuffer());
    return {
      base64: buffer.toString("base64"),
      mimeType,
    };
  }

  const body = (await request.json().catch(() => null)) as {
    imageBase64?: string;
    mimeType?: string;
  } | null;

  if (!body?.imageBase64 || typeof body.imageBase64 !== "string") {
    throw new Error("Data gambar tidak ditemukan.");
  }

  const cleanBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES) {
    throw new Error("Ukuran foto maksimal 10 MB.");
  }

  const mimeType =
    typeof body.mimeType === "string" && body.mimeType.startsWith("image/")
      ? body.mimeType
      : "image/jpeg";

  return {
    base64: cleanBase64,
    mimeType,
  };
}

function getReadableAiError(status: number, rawMessage?: string): string {
  if (status === 400) {
    return "Foto tidak dapat diproses oleh AI. Coba gunakan foto JPG/PNG yang lebih jelas.";
  }
  if (status === 401 || status === 403) {
    return "OPENROUTER_API_KEY tidak valid atau tidak punya akses ke model AI.";
  }
  if (status === 402) {
    return "Saldo kredit OpenRouter habis. Isi ulang kredit untuk mengaktifkan scan motor AI.";
  }
  if (status === 429) {
    return "Batas permintaan AI sedang penuh. Silakan tunggu beberapa detik dan coba lagi.";
  }
  if (rawMessage?.toLowerCase().includes("safety") || rawMessage?.toLowerCase().includes("moderation")) {
    return "Foto ditolak oleh filter keamanan AI. Silakan unggah foto kendaraan lain.";
  }
  return "Gagal memindai foto motor dengan AI. Silakan coba lagi.";
}

export async function POST(request: NextRequest) {
  const apiKey = getConfiguredOpenRouterApiKey();

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "OPENROUTER_API_KEY belum dikonfigurasi di .env.local / server. Tambahkan OPENROUTER_API_KEY untuk mengaktifkan fitur scan motor AI.",
      },
      { status: 500 },
    );
  }

  let imagePayload: { base64: string; mimeType: string };
  try {
    imagePayload = await extractImagePayload(request);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Foto yang diunggah tidak valid.",
      },
      { status: 400 },
    );
  }

  const models = getConfiguredModels();
  const imageDataUrl = `data:${imagePayload.mimeType};base64,${imagePayload.base64}`;

  try {
    let lastStatus = 502;
    let lastMessage = "";

    for (const model of models) {
      const aiResponse = await fetch(OPENROUTER_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://carifotoku.com",
          "X-Title": "CariFoto",
        },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: VEHICLE_SCAN_PROMPT },
                { type: "image_url", image_url: { url: imageDataUrl } },
              ],
            },
          ],
          temperature: 0.1,
          // The answer is a 4-field JSON. Without a cap OpenRouter reserves credit for the
          // model's longest possible reply and refuses (402) when the balance is low.
          max_tokens: 600,
          response_format: { type: "json_object" },
        }),
      });

      const payload = (await aiResponse
        .json()
        .catch(() => ({}))) as OpenRouterChatResponse;

      if (!aiResponse.ok || payload.error) {
        lastStatus = aiResponse.ok
          ? Number(payload.error?.code) || 502
          : aiResponse.status;
        lastMessage = payload.error?.message || "";
        console.error("OpenRouter scan error:", {
          model,
          status: lastStatus,
          detail: lastMessage,
        });

        if (shouldTryNextModel(lastStatus)) continue;

        return NextResponse.json(
          { error: getReadableAiError(lastStatus, lastMessage) },
          { status: lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502 },
        );
      }

      const rawText = readMessageText(payload);
      if (!rawText) {
        lastStatus = 502;
        lastMessage = "empty response";
        continue;
      }

      try {
        const result = parseAndNormalizeVehicleScanResponse(rawText);
        return NextResponse.json({ result, model }, { status: 200 });
      } catch (parseError) {
        console.error("OpenRouter scan parse error:", { model, parseError });
        lastStatus = 502;
        lastMessage = "invalid json";
      }
    }

    if (lastMessage === "empty response" || lastMessage === "invalid json") {
      return NextResponse.json(
        {
          error:
            "AI tidak mengembalikan hasil analisis untuk foto ini. Coba unggah foto yang lebih terang.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json(
      { error: getReadableAiError(lastStatus, lastMessage) },
      { status: lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502 },
    );
  } catch (error) {
    console.error("Scan vehicle unexpected error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.name === "TimeoutError"
            ? "Proses scan AI melebihi batas waktu. Coba lagi dengan foto yang lebih kecil."
            : "Terjadi gangguan saat menghubungi layanan AI.",
      },
      { status: 502 },
    );
  }
}
