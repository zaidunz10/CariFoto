import { NextRequest, NextResponse } from "next/server";
import {
  parseAndNormalizeVehicleScanResponse,
  VEHICLE_SCAN_PROMPT,
} from "@/lib/vehicle-scan";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// Best model first. When one is overloaded (503), out of quota on every key (429) or retired (404),
// the next one is tried. Override with GEMINI_MODELS (comma-separated, same order rule).
// The old single GEMINI_MODEL variable is ignored on purpose: it pinned a "lite" model.
const DEFAULT_GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
];

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
      }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function getConfiguredGeminiApiKeys(): string[] {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_1,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    ...(process.env.GEMINI_API_KEYS?.split(/[\s,]+/) || []),
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.GOOGLE_AI_API_KEY,
  ];

  const seen = new Set<string>();
  const keys: string[] = [];

  for (const raw of candidates) {
    const cleaned = raw?.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    keys.push(cleaned);
  }

  return keys;
}

function isRetryableKeyStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429 || status >= 500;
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

  const cleanBase64 = body.imageBase64.replace(
    /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
    "",
  );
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

function getReadableGeminiError(status: number, rawMessage?: string): string {
  if (status === 400) {
    return "Foto tidak dapat diproses oleh AI. Coba gunakan foto JPG/PNG yang lebih jelas.";
  }
  if (status === 401 || status === 403) {
    return "GEMINI_API_KEY tidak valid atau belum memiliki akses Gemini API.";
  }
  if (status === 429) {
    return "Batas permintaan AI sedang penuh. Silakan tunggu beberapa detik dan coba lagi.";
  }
  if (rawMessage?.toLowerCase().includes("safety")) {
    return "Foto ditolak oleh filter keamanan AI. Silakan unggah foto kendaraan lain.";
  }
  return "Gagal memindai foto motor dengan AI. Silakan coba lagi.";
}

export async function POST(request: NextRequest) {
  const apiKeys = getConfiguredGeminiApiKeys();

  if (apiKeys.length === 0) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY belum dikonfigurasi di .env.local / server. Tambahkan GEMINI_API_KEY untuk mengaktifkan fitur scan motor AI.",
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

  const configuredModels = (process.env.GEMINI_MODELS || "")
    .split(/[\s,]+/)
    .map((model) => model.trim())
    .filter(Boolean);
  const modelsToTry =
    configuredModels.length > 0 ? configuredModels : DEFAULT_GEMINI_MODELS;

  try {
    let lastStatus = 502;
    let lastMessage = "";

    for (const model of modelsToTry) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      let shouldTryNextModel = false;

      for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex += 1) {
        const apiKey = apiKeys[keyIndex];

        let geminiResponse: Response;
        try {
          geminiResponse = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: VEHICLE_SCAN_PROMPT },
                    {
                      inline_data: {
                        mime_type: imagePayload.mimeType,
                        data: imagePayload.base64,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json",
              },
            }),
          });
        } catch (fetchError) {
          // A slow or unreachable model should not end the scan: move on to the next model.
          console.error("Gemini scan request failed:", { model, fetchError });
          lastStatus = 504;
          lastMessage = "timeout";
          shouldTryNextModel = true;
          break;
        }

        const payload = (await geminiResponse
          .json()
          .catch(() => ({}))) as GeminiGenerateContentResponse;

        if (!geminiResponse.ok) {
          lastStatus = geminiResponse.status;
          lastMessage = payload.error?.message || "";
          console.error("Gemini scan error:", {
            model,
            keySlot: keyIndex + 1,
            status: geminiResponse.status,
            detail: lastMessage,
          });

          // The model itself is busy or gone: another key will not help, move to the next model.
          if (
            geminiResponse.status === 404 ||
            geminiResponse.status === 503 ||
            geminiResponse.status === 500
          ) {
            shouldTryNextModel = true;
            break;
          }

          // This key is out of quota or rejected: try the next key, then the next model.
          if (isRetryableKeyStatus(geminiResponse.status)) {
            if (keyIndex < apiKeys.length - 1) continue;
            shouldTryNextModel = true;
            break;
          }

          return NextResponse.json(
            {
              error: getReadableGeminiError(geminiResponse.status, lastMessage),
            },
            {
              status:
                geminiResponse.status >= 400 ? geminiResponse.status : 502,
            },
          );
        }

        const rawText = (payload.candidates?.[0]?.content?.parts || [])
          .filter((part) => !part.thought && typeof part.text === "string")
          .map((part) => part.text || "")
          .join("\n")
          .trim();

        if (!rawText) {
          return NextResponse.json(
            {
              error:
                "AI tidak mengembalikan hasil analisis untuk foto ini. Coba unggah foto yang lebih terang.",
            },
            { status: 502 },
          );
        }

        const result = parseAndNormalizeVehicleScanResponse(rawText);
        return NextResponse.json({ result, model }, { status: 200 });
      }

      if (!shouldTryNextModel) {
        break;
      }
    }

    return NextResponse.json(
      { error: getReadableGeminiError(lastStatus, lastMessage) },
      { status: lastStatus >= 400 ? lastStatus : 502 },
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
