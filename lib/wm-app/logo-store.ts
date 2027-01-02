// Logo watermark disimpan di IndexedDB browser (bisa beberapa MB, terlalu besar untuk localStorage).
import { idbDelete, idbGet, idbPut } from "./idb";

const LOGO_KEY = "logo";

export async function loadLogoBlob(): Promise<Blob | null> {
  const value = await idbGet<unknown>(LOGO_KEY);
  return value instanceof Blob ? value : null;
}

export async function saveLogoBlob(blob: Blob): Promise<void> {
  await idbPut(LOGO_KEY, blob);
}

export async function deleteLogoBlob(): Promise<void> {
  await idbDelete(LOGO_KEY);
}
