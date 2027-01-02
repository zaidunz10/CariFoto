// Browser: minta foto yang cocok platnya ke server (/api/plate-match). Teks plat tidak pernah
// dikirim balik, hanya foto yang cocok beserta nilai cocoknya.
import type { PhotoMetadata } from "./types";

export type PlateScope = { sessionIds: number[] } | { global: true };

export async function fetchPlateMatches(
  plate: string,
  scope: PlateScope,
  signal?: AbortSignal,
): Promise<PhotoMetadata[]> {
  const body =
    "global" in scope ? { plate, scope: "global" } : { plate, sessionIds: scope.sessionIds };
  let response: Response;
  try {
    response = await fetch("/api/plate-match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Tidak tersambung ke server. Cek koneksi internet, lalu coba lagi.");
  }
  const json = (await response.json().catch(() => ({}))) as { matches?: PhotoMetadata[]; error?: string };
  if (!response.ok) throw new Error(json.error || "Pencarian plat sedang bermasalah. Coba lagi sebentar.");
  return Array.isArray(json.matches) ? json.matches : [];
}
