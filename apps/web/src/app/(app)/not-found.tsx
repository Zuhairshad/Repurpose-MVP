import Link from "next/link";

export default function ProductNotFound() {
  return (
    <div className="page-frame">
      <div className="empty-state">
        <div className="eyebrow">Not found</div>
        <h2>That workspace record is not available</h2>
        <p>It may have been removed, or your current workspace may not have access.</p>
        <Link className="button" href="/overview">Return to overview</Link>
      </div>
    </div>
  );
}
