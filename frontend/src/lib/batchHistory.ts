import type { SavedBatch } from "./batches";

/** Browser-side batch index. Image bytes remain in the local backend cache. */
const DB_NAME = "skyflip-batch-history";
const STORE = "batches";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "batch_id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveBatchSnapshots(batches: SavedBatch[]): Promise<void> {
  if (!batches.length) return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      for (const batch of batches) tx.objectStore(STORE).put(batch);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function listBatchSnapshots(): Promise<SavedBatch[]> {
  const db = await openDb();
  try {
    return await new Promise<SavedBatch[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as SavedBatch[])
        .sort((a, b) => b.created_at.localeCompare(a.created_at)));
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
