import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ObservationHistory } from "./ObservationHistory";

vi.mock("../lib/batches", () => ({
  listBatches: vi.fn(async () => ({ batches: [{
    batch_id: "batch-1", created_at: "2026-12-19T15:00:00Z", status: "partial",
    image_count: 5, request: { name: "WISE 0855", view_mode: "full_frame", detector: 5 },
    data: { frames: [{ epoch_id: "frame-1" }] },
  }] })),
}));
vi.mock("../lib/batchHistory", () => ({
  listBatchSnapshots: vi.fn(async () => []),
  saveBatchSnapshots: vi.fn(async () => undefined),
}));
vi.mock("../lib/observationHistory", () => ({
  listReports: vi.fn(async () => [{
    id: "report-1", submissionId: "receipt-1", submittedAt: "2026-12-19T16:00:00Z",
    payload: { description: "A point moved.", context: { target_name: "Barnard's Star" }, frames: [{}, {}] },
  }]),
}));
vi.mock("../lib/observationQueue", () => ({
  peekQueue: vi.fn(async () => [{
    id: "queue-1", createdAt: "2026-12-19T17:00:00Z",
    payload: { description: "A new candidate.", context: { target_name: "R Draconis" }, frames: [{}, {}] },
  }]),
}));

describe("history views", () => {
  it("shows saved batches separately from reports", async () => {
    const selectBatch = vi.fn();
    const close = vi.fn();
    const { unmount } = render(<ObservationHistory open view="batches" onClose={close} onSelectBatch={selectBatch} />);
    expect(await screen.findByText("WISE 0855")).toBeTruthy();
    expect(screen.queryByText("Barnard's Star")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open batch" }));
    await waitFor(() => expect(selectBatch).toHaveBeenCalledWith("batch-1"));
    expect(close).toHaveBeenCalled();
    unmount();
  });

  it("shows submitted and offline queued reports without batches", async () => {
    const { unmount } = render(<ObservationHistory open view="reports" onClose={vi.fn()} />);
    expect(await screen.findByText("Barnard's Star")).toBeTruthy();
    expect(await screen.findByText("R Draconis")).toBeTruthy();
    expect(screen.getByText("A point moved.")).toBeTruthy();
    expect(screen.queryByText("WISE 0855")).toBeNull();
    unmount();
  });
});
