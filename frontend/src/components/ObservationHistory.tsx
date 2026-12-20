import { useEffect, useState } from "react";
import { listBatches, type SavedBatch } from "../lib/batches";
import { listBatchSnapshots, saveBatchSnapshots } from "../lib/batchHistory";
import { listReports, type LocalReport } from "../lib/observationHistory";
import { peekQueue, type QueuedObservation } from "../lib/observationQueue";

type ReportPayload = {
  description?: string;
  context?: { target_name?: string; target_id?: string; batch_id?: string };
  frames?: unknown[];
};

function readableDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function downloadReport(report: LocalReport) {
  const blob = new Blob([JSON.stringify({
    receipt_id: report.submissionId,
    submitted_at: report.submittedAt,
    report: report.payload,
  }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `skyflip-report-${report.submissionId.replace(/[^a-zA-Z0-9_-]/g, "")}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  open: boolean;
  onClose: () => void;
  view: "batches" | "reports";
  onSelectBatch?: (id: string) => void;
  onRecreateBatch?: (request: SavedBatch["request"]) => void;
}

export function ObservationHistory({ open, onClose, view, onSelectBatch, onRecreateBatch }: Props) {
  const [batches, setBatches] = useState<SavedBatch[]>([]);
  const [serverBatchIds, setServerBatchIds] = useState<Set<string> | null>(null);
  const [reports, setReports] = useState<LocalReport[]>([]);
  const [queued, setQueued] = useState<QueuedObservation[]>([]);
  const [batchError, setBatchError] = useState("");
  const [reportError, setReportError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || view !== "reports") return;
    let active = true;
    const refreshReports = () => {
      void Promise.all([listReports(), peekQueue()]).then(([saved, pending]) => {
        if (active) {
          setReports(saved);
          setQueued(pending.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          setReportError("");
        }
      }).catch(() => { if (active) setReportError("This browser could not read its report history."); });
    };
    refreshReports();
    window.addEventListener("skyflip:report-history-updated", refreshReports);
    return () => {
      active = false;
      window.removeEventListener("skyflip:report-history-updated", refreshReports);
    };
  }, [open, view]);

  useEffect(() => {
    if (!open || view !== "batches") return;
    let active = true;
    setLoading(true);
    setServerBatchIds(null);
    setBatchError("");
    void listBatchSnapshots().then((saved) => {
      if (active) setBatches((current) => [...new Map(
        [...saved, ...current].map((batch) => [batch.batch_id, batch]),
      ).values()].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    }).catch(() => undefined);
    void (async () => {
      try {
        const all: SavedBatch[] = [];
        const pageSize = 100;
        for (let offset = 0; ; offset += pageSize) {
          const page = (await listBatches(pageSize, offset)).batches;
          all.push(...page);
          if (page.length < pageSize) break;
        }
        await saveBatchSnapshots(all).catch(() => undefined);
        if (active) {
          setServerBatchIds(new Set(all.map((batch) => batch.batch_id)));
          setBatches((current) => [...new Map(
            [...current, ...all].map((batch) => [batch.batch_id, batch]),
          ).values()].sort((a, b) => b.created_at.localeCompare(a.created_at)));
          setBatchError("");
        }
      } catch {
        if (active) setBatchError("Cannot reach the local batch server. Showing this browser's saved batch index; images need the backend cache.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [open, view]);

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal history-modal" role="dialog" aria-modal="true"
        aria-label={view === "reports" ? "Observation report history" : "Batch request history"} onClick={(event) => event.stopPropagation()}>
        <header className="modal-head">
          <h2>{view === "reports" ? "Observation report history" : "Batch request history"}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close history">×</button>
        </header>
        <p className="hint">{view === "reports"
          ? "Reports from this browser are stored on this device. They do not sync to an account or another device."
          : "This browser remembers which archive images were requested, but does not save the image files themselves. Those files stay in the server's temporary cache and may disappear after a restart. Request batch again starts a new download with the same target settings; the images may differ."}</p>

        {view === "batches" && <section aria-label="Requested image batches">
          <h3>Requested image batches</h3>
          {loading && <p role="status">Loading batches…</p>}
          {batchError && <p className="error" role="alert">{batchError}</p>}
          {!loading && !batchError && !batches.length && <p>No batches saved yet.</p>}
          <ul className="history-list">
          {batches.map((batch) => {
            const available = serverBatchIds?.has(batch.batch_id) ?? false;
            const missing = serverBatchIds !== null && !available;
            return (
              <li key={batch.batch_id}>
                <div><strong>{batch.request.name || batch.request.target || `${batch.request.ra.toFixed(3)}, ${batch.request.dec.toFixed(3)}`}</strong>
                  <span>{batch.request.view_mode === "full_frame" ? "Full frame" : "Target crop"} · {batch.image_count}/10 images · {batch.status}</span>
                  <small>{readableDate(batch.created_at)} · D{batch.request.detector}</small>
                  {missing && <small className="error">Images no longer available on this server. Request batch again starts a new batch for this target.</small>}
                </div>
                {available && batch.data.frames.length > 0 && <button type="button" onClick={() => {
                  onSelectBatch?.(batch.batch_id);
                  onClose();
                }}>Open batch</button>}
                {missing && <button type="button" onClick={() => {
                  onRecreateBatch?.(batch.request);
                  onClose();
                }}>Request batch again</button>}
              </li>
            );
          })}
          </ul>
        </section>}

        {view === "reports" && <section aria-label="Submitted observation reports">
          <h3>Reports from this browser</h3>
          {reportError && <p className="error" role="alert">{reportError}</p>}
          {!reportError && !reports.length && !queued.length && <p>No reports saved in this browser yet.</p>}
          <ul className="history-list">
            {queued.map((item) => {
              const payload = item.payload as ReportPayload;
              return <li key={item.id}><div><strong>{payload.context?.target_name || payload.context?.target_id || "Sky position"}</strong>
                <span>Queued offline · {payload.frames?.length ?? 0} images</span>
                <small>{readableDate(item.createdAt)}</small>
                {payload.description && <p>{payload.description}</p>}
              </div></li>;
            })}
            {reports.map((report) => {
              const payload = report.payload as ReportPayload;
              return <li key={report.id}><div><strong>{payload.context?.target_name || payload.context?.target_id || "Sky position"}</strong>
                <span>Submitted · {payload.frames?.length ?? 0} images</span>
                <small>{readableDate(report.submittedAt)} · Receipt {report.submissionId}</small>
                {payload.description && <p>{payload.description}</p>}
              </div><button type="button" onClick={() => downloadReport(report)}>Download JSON</button></li>;
            })}
          </ul>
        </section>}
      </div>
    </div>
  );
}
