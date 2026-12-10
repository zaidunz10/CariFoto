import { trackEvent } from "./analytics";
import { sanitizeDownloadFilename } from "./drive";
import type { DriveItem } from "./types";

export interface InAppBrowserInfo {
  isInApp: boolean;
  isInstagram: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  appName: string | null;
}

export interface DownloadPhotoResult {
  status: "downloaded" | "shared" | "cancelled" | "inapp-fallback";
  downloadUrl: string;
  inlineUrl: string;
}

/**
 * Detects restricted mobile in-app browsers (Instagram, Facebook, TikTok, LINE, WeChat)
 * where blob: downloads and multi-file downloads are commonly blocked or ignored.
 */
export function detectInAppBrowser(userAgent: string): InAppBrowserInfo {
  const ua = userAgent || "";

  let appName: string | null = null;
  const isInstagram = /\bInstagram\b/i.test(ua);

  if (isInstagram) {
    appName = "Instagram";
  } else if (/\b(FBAN|FBAV|FB_IAB)\b/i.test(ua)) {
    appName = "Facebook";
  } else if (/\b(BytedanceWebview|Musical_ly|TikTok)\b/i.test(ua)) {
    appName = "TikTok";
  } else if (/\bLine\//i.test(ua)) {
    appName = "LINE";
  } else if (/\bWhatsApp\b/i.test(ua)) {
    appName = "WhatsApp";
  } else if (/\bMicroMessenger\b/i.test(ua)) {
    appName = "WeChat";
  }

  const isAndroid = /\bAndroid\b/i.test(ua);
  const isIOS = /\b(iPhone|iPad|iPod)\b/i.test(ua);

  return {
    isInApp: Boolean(appName),
    isInstagram,
    isIOS,
    isAndroid,
    appName,
  };
}

/**
 * Builds an Android intent:// URL to hand off the current page from an in-app WebView to Chrome.
 */
export function buildAndroidChromeIntentUrl(currentUrl: string): string | null {
  try {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const scheme = parsed.protocol.replace(":", "");
    const pathAndQuery = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallback = encodeURIComponent(parsed.toString());
    return `intent://${pathAndQuery}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return null;
  }
}

/**
 * Google-hosted, CORS-enabled URLs for the full-size file, so the browser can fetch
 * the photo straight from Google instead of through our
 * /api/drive-download proxy, whose traffic counts against Vercel's Fast Origin Transfer.
 */
export function buildDirectDrivePhotoUrls(fileId: string): string[] {
  const id = encodeURIComponent(fileId);
  const urls: string[] = [];
  // Drive API with the public (browser) key: original file, CORS-enabled, and not
  // throttled like lh3, which returns 429 after a page of thumbnails. Restrict this
  // key to the site's HTTP referrers and the Drive API in Google Cloud.
  const publicKey = process.env.NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY?.trim();
  if (publicKey) {
    urls.push(
      `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(publicKey)}`,
    );
  }
  // Full-size copy from Google's image CDN (CORS-enabled, may be rate limited).
  urls.push(`https://lh3.googleusercontent.com/d/${id}=s0`);
  return urls;
}

async function fetchImageBlob(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url, { mode: "cors", credentials: "omit" });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (!type.startsWith("image/")) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

export function buildDriveDownloadUrl(
  fileId: string,
  fileName?: string | null,
  inline: boolean = false,
): string {
  const safeName = sanitizeDownloadFilename(fileName);
  const base = `/api/drive-download?id=${encodeURIComponent(fileId)}&name=${encodeURIComponent(safeName)}`;
  return inline ? `${base}&inline=1` : base;
}

function triggerAnchorDownload(href: string, filename: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function finishBlobDownload(
  blob: Blob,
  filename: string,
  downloadUrl: string,
  inlineUrl: string,
  inApp: InAppBrowserInfo,
  options?: { allowShareSheet?: boolean },
): Promise<DownloadPhotoResult> {
  if (!inApp.isInApp) {
    const blobUrl = URL.createObjectURL(blob);
    triggerAnchorDownload(blobUrl, filename);
    window.setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 10000);
    return { status: "downloaded", downloadUrl, inlineUrl };
  }

  if (
    options?.allowShareSheet !== false &&
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    typeof navigator.share === "function"
  ) {
    try {
      const file = new File([blob], filename, {
        type: blob.type || "image/jpeg",
      });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return { status: "shared", downloadUrl, inlineUrl };
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return { status: "cancelled", downloadUrl, inlineUrl };
      }
    }
  }

  if (inApp.isAndroid) {
    triggerAnchorDownload(downloadUrl, filename);
  }

  return { status: "inapp-fallback", downloadUrl, inlineUrl };
}

/**
 * Downloads a photo across desktop, mobile browsers, and restricted in-app browsers like Instagram.
 * Inside in-app WebViews (where blob: downloads fail), attempts Web Share API with files first,
 * then falls back to direct HTTP download (Android) and returns inline URLs for manual save/browser escape.
 */
export async function downloadPhotoCrossPlatform(
  photo: Pick<DriveItem, "id" | "name">,
  options?: { allowShareSheet?: boolean },
): Promise<DownloadPhotoResult> {
  const filename = sanitizeDownloadFilename(photo.name);
  trackEvent("unduh_foto", { sumber: "drive" });
  const downloadUrl = buildDriveDownloadUrl(photo.id, filename, false);
  const inlineUrl = buildDriveDownloadUrl(photo.id, filename, true);
  const inApp = detectInAppBrowser(
    typeof navigator !== "undefined" ? navigator.userAgent : "",
  );

  for (const directUrl of buildDirectDrivePhotoUrls(photo.id)) {
    const directBlob = await fetchImageBlob(directUrl);
    if (directBlob) {
      return finishBlobDownload(
        directBlob,
        filename,
        downloadUrl,
        inlineUrl,
        inApp,
        options,
      );
    }
  }

  // Last resort: our own proxy (uses Vercel bandwidth).
  const response = await fetch(downloadUrl);
  if (!response.ok) {
    const errorData = (await response.json().catch(() => null)) as {
      detail?: string;
      error?: string;
    } | null;
    throw new Error(
      `${filename}: ${errorData?.detail || errorData?.error || response.statusText}`,
    );
  }

  const blob = await response.blob();
  return finishBlobDownload(blob, filename, downloadUrl, inlineUrl, inApp, options);
}

/**
 * Downloads a direct non-Drive image URL without leaving the current page.
 */
export async function downloadDirectImageUrlCrossPlatform(
  imageUrl: string,
  fileName?: string | null,
  options?: { allowShareSheet?: boolean },
): Promise<DownloadPhotoResult> {
  const filename = sanitizeDownloadFilename(fileName);
  trackEvent("unduh_foto", { sumber: "chat" });
  const inApp = detectInAppBrowser(
    typeof navigator !== "undefined" ? navigator.userAgent : "",
  );

  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    return finishBlobDownload(blob, filename, imageUrl, imageUrl, inApp, options);
  } catch {
    return {
      status: "inapp-fallback",
      downloadUrl: imageUrl,
      inlineUrl: imageUrl,
    };
  }
}

/**
 * Copies text to clipboard using Clipboard API with a textarea execCommand fallback
 * so copying still works in restricted mobile WebViews or non-HTTPS dev origins.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text || typeof window === "undefined") return false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}
