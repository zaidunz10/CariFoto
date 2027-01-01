// Membaca foto, memperkecil, menggambar watermark, dan menyimpan JPEG di browser.
// Cara menggambar disalin dari WatermarkDrawer & BitmapProcessor di aplikasi Android.
import { computeScaledDimensions, fileBaseName } from "./rules";
import type { WmSettings } from "./settings";

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type AnyContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Jarak antar baris teks info dan bayangan teks, dalam piksel (sama dengan aplikasi). */
const TEXT_GAP = 12;
const SHADOW_OFFSET = 2;
// Android setShadowLayer(8f) memakai radius blur 8 (sigma ~5); shadowBlur kanvas = 2 x sigma.
const SHADOW_BLUR = 10;

export function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: AnyCanvas): AnyContext {
  const ctx = canvas.getContext("2d") as AnyContext | null;
  if (!ctx) throw new Error("Browser tidak bisa menggambar foto (canvas 2D tidak tersedia).");
  return ctx;
}

export function copyCanvas(source: AnyCanvas): AnyCanvas {
  const canvas = createCanvas(source.width, source.height);
  context2d(canvas).drawImage(source, 0, 0);
  return canvas;
}

export interface WatermarkText {
  fileName: string;
  partName: string;
  /** Tanggal EXIF yang sudah diformat, kosong kalau tidak ditampilkan. */
  exifDate: string;
}

/** Sama dengan BitmapProcessor.applyWatermark: logo + teks info, atau teks saja kalau belum ada logo. */
export function drawWatermark(
  canvas: AnyCanvas,
  settings: WmSettings,
  logo: ImageBitmap | null,
  text: WatermarkText,
  fontFamily: string,
) {
  const ctx = context2d(canvas);
  if (logo) drawLogoWatermark(ctx, canvas.width, canvas.height, settings, logo, text, fontFamily);
  else drawTextWatermark(ctx, canvas.width, canvas.height, settings, text.fileName, fontFamily);
}

function applyTextStyle(ctx: AnyContext, opacity: number, sizePx: number, fontFamily: string) {
  ctx.globalAlpha = opacity;
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${sizePx}px ${fontFamily}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.shadowColor = "#000000";
  ctx.shadowBlur = SHADOW_BLUR;
  ctx.shadowOffsetX = SHADOW_OFFSET;
  ctx.shadowOffsetY = SHADOW_OFFSET;
}

function drawLogoWatermark(
  ctx: AnyContext,
  width: number,
  height: number,
  settings: WmSettings,
  logo: ImageBitmap,
  text: WatermarkText,
  fontFamily: string,
) {
  ctx.save();
  const opacity = settings.logoOpacity;
  const targetW = Math.floor(Math.fround(width * settings.logoScale));
  const targetH = Math.floor(Math.fround(Math.fround(logo.height / logo.width) * targetW));
  if (targetW > 0 && targetH > 0) {
    ctx.globalAlpha = opacity;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const x = (width - targetW) * settings.logoX;
    const y = (height - targetH) * settings.logoY;
    ctx.drawImage(logo, x, y, targetW, targetH);
  }

  const textSize = width * settings.infoSize;
  applyTextStyle(ctx, opacity, textSize, fontFamily);
  let line1 = "";
  if (settings.showFilename) line1 += fileBaseName(text.fileName);
  if (settings.showFilename && settings.showPart) line1 += "  •  ";
  if (settings.showPart) line1 += text.partName;
  const line2 = text.exifDate;

  let currentY = (height - textSize) * settings.infoY + textSize;
  if (line2.trim()) {
    const tx2 = (width - ctx.measureText(line2).width) * settings.infoX;
    ctx.fillText(line2, tx2, currentY);
    currentY -= textSize + TEXT_GAP;
  }
  if (line1.trim()) {
    const tx1 = (width - ctx.measureText(line1).width) * settings.infoX;
    ctx.fillText(line1, tx1, currentY);
  }
  ctx.restore();
}

/** Tanpa logo: teks watermark + nama file di kiri bawah (BitmapProcessor.applyTextWatermark). */
function drawTextWatermark(
  ctx: AnyContext,
  width: number,
  height: number,
  settings: WmSettings,
  fileName: string,
  fontFamily: string,
) {
  ctx.save();
  const textSize = width * settings.logoScale * 0.4;
  applyTextStyle(ctx, settings.logoOpacity, textSize, fontFamily);
  const lines = [settings.watermarkText];
  if (settings.showFilename) lines.push(fileBaseName(fileName));
  let y = height * 0.95;
  for (let i = lines.length - 1; i >= 0; i--) {
    ctx.fillText(lines[i], width * 0.05, y);
    y -= textSize + 10;
  }
  ctx.restore();
}

export async function canvasToJpeg(canvas: AnyCanvas, quality: number): Promise<Blob> {
  const q = Math.min(1, Math.max(0.1, quality / 100));
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality: q });
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Gagal menyimpan foto sebagai JPEG."))),
      "image/jpeg",
      q,
    );
  });
}

/** Foto untuk scan AI: sisi terpanjang 1024 px, JPEG kualitas 85, dalam base64 (tanpa awalan data:). */
export async function canvasToAiBase64(source: AnyCanvas): Promise<string> {
  const size = computeScaledDimensions(source.width, source.height, 1024);
  let target = source;
  if (size.width !== source.width || size.height !== source.height) {
    target = createCanvas(size.width, size.height);
    const ctx = context2d(target);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, size.width, size.height);
  }
  const blob = await canvasToJpeg(target, 85);
  return blobToBase64(blob);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Memastikan font watermark (Roboto tebal, sama dengan aplikasi) sudah siap sebelum menggambar. */
export async function ensureWatermarkFont(fontFamily: string): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await document.fonts.load(`700 48px ${fontFamily}`);
  } catch {
    // Font gagal dimuat: kanvas memakai font cadangan, ekspor tetap jalan.
  }
}
