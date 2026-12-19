export function Banner({
  cached,
  synthetic,
  loadingBatch,
}: {
  cached?: boolean;
  synthetic?: boolean;
  loadingBatch?: boolean;
}) {
  if (!cached && !synthetic) return null;
  return (
    <div className="banner" role="status">
      {cached && <span>{loadingBatch
        ? "Showing a cached preview while the requested batch loads"
        : "Using cached demo data"}</span>}
      {synthetic && <span className="badge synth">SIMULATED / TEST DATA</span>}
      <span>SkyFlip does not claim to discover Planet X.</span>
    </div>
  );
}
