import { sanitizeDownloadFilename } from "./drive";
import { supabase } from "./supabase";

export const CHAT_IMAGE_BUCKET =
  process.env.NEXT_PUBLIC_SUPABASE_CHAT_BUCKET?.trim() || "chat-images";

const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
const INLINE_TARGET_BYTES = 160 * 1024;
const INLINE_MAX_BYTES = 450 * 1024;

export interface UploadedChatImageResult {
  url: string;
  filename: string;
  storageMode: "storage" | "inline";
}

export function isSupportedChatImageFile(
  file: Pick<File, "type" | "name">,
): boolean {
  if (file.type?.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name || "");
}

export function normalizeChatImageFilename(name?: string | null): string {
  const safe = sanitizeDownloadFilename(name);
  const withoutExt = safe.replace(/\.[^.]+$/, "").trim() || "gambar";
  return `${withoutExt}.jpg`;
}

export function buildChatStorageObjectPath(
  sessionId: number,
  riderId: string,
  filename: string,
  timestampMs: number = Date.now(),
): string {
  const safeRider = riderId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "rider";
  const safeName = normalizeChatImageFilename(filename).replace(/\s+/g, "_");
  return `${Number(sessionId)}/${safeRider}/${timestampMs}-${safeName}`;
}

async function compressChatImageToJpeg(
  file: File,
  maxDimension: number,
  quality: number,
): Promise<Blob> {
  if (typeof window === "undefined") {
    throw new Error("Upload gambar hanya dapat dijalankan di browser.");
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("File gambar tidak dapat dibaca."));
      el.src = objectUrl;
    });

    const maxSide = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    // White canvas background avoids black artifacts on transparent PNG screenshots
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/jpeg", quality);
    });

    return blob || file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Gagal mengonversi gambar."));
      }
    };
    reader.onerror = () => reject(new Error("Gagal membaca data gambar."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Compresses and uploads a rider chat image (e.g. payment proof or bike reference)
 * to Supabase Storage when configured, with automatic compact Base64 data URL fallback
 * so image sending always works out of the box even before a Storage bucket exists.
 */
export async function uploadChatImageAttachment(
  file: File,
  sessionId: number,
  riderId: string,
): Promise<UploadedChatImageResult> {
  if (!isSupportedChatImageFile(file)) {
    throw new Error("Pilih file gambar (JPG, PNG, atau WEBP).");
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error("Ukuran gambar maksimal 20 MB.");
  }

  const filename = normalizeChatImageFilename(file.name);
  const standardBlob = await compressChatImageToJpeg(file, 1280, 0.84);

  if (supabase) {
    try {
      const objectPath = buildChatStorageObjectPath(sessionId, riderId, filename);
      const { error: uploadError } = await supabase.storage
        .from(CHAT_IMAGE_BUCKET)
        .upload(objectPath, standardBlob, {
          contentType: "image/jpeg",
          cacheControl: "31536000",
          upsert: false,
        });

      if (!uploadError) {
        const { data: publicData } = supabase.storage
          .from(CHAT_IMAGE_BUCKET)
          .getPublicUrl(objectPath);

        if (publicData?.publicUrl) {
          return {
            url: publicData.publicUrl,
            filename,
            storageMode: "storage",
          };
        }
      }
    } catch {
      // Fall through cleanly to compact inline image fallback
    }
  }

  let compactBlob = standardBlob;
  if (compactBlob.size > INLINE_TARGET_BYTES) {
    const presets: Array<[number, number]> = [
      [960, 0.76],
      [820, 0.62],
      [680, 0.48],
      [560, 0.38],
    ];
    for (const [maxDim, q] of presets) {
      compactBlob = await compressChatImageToJpeg(file, maxDim, q);
      if (compactBlob.size <= INLINE_TARGET_BYTES) break;
    }
  }

  if (compactBlob.size > INLINE_MAX_BYTES) {
    throw new Error(
      "Gambar masih terlalu besar untuk dikirim tanpa bucket Storage. Pilih gambar yang lebih kecil.",
    );
  }

  const dataUrl = await blobToDataUrl(compactBlob);
  return {
    url: dataUrl,
    filename,
    storageMode: "inline",
  };
}
