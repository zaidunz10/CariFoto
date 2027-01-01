// Logo watermark disimpan di IndexedDB browser (bisa beberapa MB, terlalu besar untuk localStorage).
const DB_NAME = "wmpro-web";
const STORE = "files";
const LOGO_KEY = "logo";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB tidak bisa dibuka"));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Gagal membaca penyimpanan browser"));
    });
  } finally {
    db.close();
  }
}

export async function loadLogoBlob(): Promise<Blob | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const value = await withStore<unknown>("readonly", (store) => store.get(LOGO_KEY));
    return value instanceof Blob ? value : null;
  } catch {
    return null;
  }
}

export async function saveLogoBlob(blob: Blob): Promise<void> {
  await withStore("readwrite", (store) => store.put(blob, LOGO_KEY));
}

export async function deleteLogoBlob(): Promise<void> {
  await withStore("readwrite", (store) => store.delete(LOGO_KEY));
}
