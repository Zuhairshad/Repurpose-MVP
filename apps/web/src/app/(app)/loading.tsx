export default function ProductLoading() {
  return (
    <div className="page-frame" aria-busy="true" aria-live="polite">
      <div className="eyebrow">Loading workspace</div>
      <div className="surface" style={{ height: 120, marginTop: 16 }} />
      <div className="dashboard-grid" style={{ marginTop: 20 }}>
        <div className="surface" style={{ height: 320 }} />
        <div className="surface" style={{ height: 240 }} />
      </div>
    </div>
  );
}
