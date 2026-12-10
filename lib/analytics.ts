// Google Analytics 4. The measurement ID is public (it is in every page's HTML), so it lives
// here; NEXT_PUBLIC_GA_ID overrides it. Empty ID = analytics off, nothing is loaded.
export const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_ID?.trim() || "G-19G3QX75QW";

type EventParams = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Sends one custom event to Google Analytics. Safe to call anywhere: does nothing on the
 * server, when analytics is off, or when the tag was blocked (ad blocker).
 * Names used: scan_motor, scan_motor_gagal, scan_motor_ubah, cari_foto, unduh_foto,
 * chat_whatsapp, live_chat_kirim, unduh_app_fotografer, cari_foto_langsung.
 */
export function trackEvent(name: string, params: EventParams = {}): void {
  if (typeof window === "undefined" || !GA_MEASUREMENT_ID) return;
  try {
    window.gtag?.("event", name, params);
  } catch {
    // Analytics must never break the page.
  }
}
