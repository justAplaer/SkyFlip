/** Reports saved in this browser. No account or cross-device sync is implied. */
const DB_NAME = "skyflip-observation-history";
const STORE = "reports";

export interface LocalReport {
  id: string;
  submittedAt: string;
  submissionId: string;
  payload: unknown;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveReport(payload: { idempotency_key: string }, submissionId: string, submittedAt: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({
        id: payload.idempotency_key,
        submittedAt,
        submissionId,
        payload,
      } satisfies LocalReport);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
  window.dispatchEvent(new Event("skyflip:report-history-updated"));
}

export async function listReports(): Promise<LocalReport[]> {
  const db = await openDb();
  try {
    return await new Promise<LocalReport[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as LocalReport[])
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
