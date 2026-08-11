import Link from "next/link";
import { PageHeader } from "@/components/product-ui";

export const dynamic = "force-dynamic";

export default function NewBackupPage() {
  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Archives"
        title="Create a backup workflow"
        description="Choose a connected social source, then send private originals to a configured cloud destination."
        actions={<Link className="button" href="/backups">Back to backups</Link>}
      />
      <section className="surface">
        <div className="surface-body empty-state">
          <h2>Cloud destinations are not configured</h2>
          <p>Connect Google Drive or Dropbox before creating a backup workflow. No files are uploaded until a destination is verified.</p>
          <div className="button-row" style={{ justifyContent: "center" }}>
            <Link className="button button-primary" href="/connections">Open connections</Link>
            <Link className="button" href="/backups">Review backup requirements</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
