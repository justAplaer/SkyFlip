
import type { CutoutsResponse } from "../types";
import { apiUrl } from "./api";

export type SavedBatch = {
  batch_id: string;
  status: string;
  created_at: string;
  next_offset: number;
  image_count: number;
  available_observations?: number;
  warnings: string[];
  error?: { message: string };
  data: CutoutsResponse;
  request: {
    ra: number;
    dec: number;
    fov: number;
    detector: number;
    view_mode: "full_frame" | "target_crop";
    name: string;
    target: string;
  };
};

export type BatchChoice = {
  id: string;
  data: CutoutsResponse;
  ra: number;
  dec: number;
  fov: number;
  name: string;
  target: string;
  mode: "full_frame" | "target_crop";
  detector: number;
  offset: number;
};

export function batchChoice(batch: SavedBatch): BatchChoice {
  const { view_mode, ...field } = batch.request;
  return { ...field, id: batch.batch_id, data: batch.data, mode: view_mode, offset: batch.next_offset };
}

class BatchHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, body?: unknown, timeoutMs = 15_000, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(apiUrl(path), {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const detail = data?.detail;
    const message = typeof detail === "string" ? detail : detail?.message;
    throw new BatchHttpError(
      message || (response.ok || response.status === 404
        ? "The batch API is unavailable at the configured server address."
        : `Batch server returned HTTP ${response.status}.`),
      response.status,
    );
  }
  return data as T;
}

export const listBatches = (limit = 100, offset = 0) =>
  request<{ batches: SavedBatch[] }>(limit === 100 && offset === 0
    ? "/api/batches"
    : `/api/batches?limit=${limit}&offset=${offset}`);
export const getBatch = (id: string, signal?: AbortSignal) =>
  request<SavedBatch>(`/api/batches/${encodeURIComponent(id)}`, undefined, 15_000, signal);

function canRetry(error: unknown, signal?: AbortSignal) {
  return !signal?.aborted && (!(error instanceof BatchHttpError) || error.status >= 500);
}

async function pause(ms: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const stop = () => {
      window.clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

export async function newBatch(
  params: SavedBatch["request"],
  progress: (message: string) => void,
  preview: (batch: SavedBatch) => void,
  signal?: AbortSignal,
): Promise<SavedBatch> {
  const payload = { ...params, idempotency_key: crypto.randomUUID() };
  let batch: SavedBatch;
  try {
    batch = await request("/api/batches", payload, 60_000, signal);
  } catch (error) {
    if (!canRetry(error, signal)) throw error;
    progress("Reconnecting to the batch server…");
    await pause(2_000, signal);
    batch = await request("/api/batches", payload, 60_000, signal);
  }

  const end = Date.now() + 20 * 60 * 1000;
  let missedPolls = 0;
  let previewShown = false;
  while (batch.status === "queued" || batch.status === "running") {
    if (Date.now() >= end) {
      throw new Error("The batch is still processing. Check Saved batches or request the same field again to reconnect.");
    }
    if (!previewShown && batch.image_count > 0) {
      preview(batch);
      previewShown = true;
    }
    if (!missedPolls) {
      const step = batch.status === "queued"
        ? "Queued"
        : batch.available_observations === undefined ? "Searching the archive" : "Processing";
      progress(`${step} · ${batch.image_count}/10 images`);
    }
    await pause(Math.min(2_000 * 2 ** missedPolls, 10_000), signal);
    try {
      batch = await getBatch(batch.batch_id, signal);
      missedPolls = 0;
    } catch (error) {
      if (!canRetry(error, signal)) throw error;
      missedPolls++;
      progress(`Reconnecting · ${batch.image_count}/10 images saved so far`);
    }
  }
  if (!batch.data.frames.length) {
    throw new Error(batch.error?.message || batch.warnings.join(" ") || "No images available.");
  }
  return batch;
}
