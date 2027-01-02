// Tautan "Tandai teman". Halaman /f/<sesi>/<foto> memberi pratinjau foto di WhatsApp lalu
// meneruskan ke halaman sesi dengan foto itu langsung terbuka (?foto=).
import { isDriveFileId } from "./photo-reports";

export function buildPhotoShareUrl(origin: string, sessionId: number, driveFileId: string): string {
  return `${origin.replace(/\/+$/, "")}/f/${sessionId}/${encodeURIComponent(driveFileId)}`;
}

export function buildPhotoShareText(location: string | null | undefined, url: string): string {
  const place = location?.trim() ? ` Difoto di ${location.trim()}.` : "";
  return `Eh, ini foto kamu bukan?${place} Lihat di CariFotoku: ${url}`.trim();
}

export function sessionPhotoPath(sessionId: number, driveFileId: string): string {
  return `/session/${sessionId}?foto=${encodeURIComponent(driveFileId)}`;
}

/** ?foto= dari alamat halaman sesi, kalau isinya ID foto Drive yang valid. */
export function photoIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("foto");
  return isDriveFileId(value) ? value : null;
}
