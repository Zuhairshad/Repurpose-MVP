import Link from "next/link";
import { formatStatus, formatTimestamp, publicationTone } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader, Status } from "@/components/product-ui";

export default async function ContentPage() {
  const result = await readProductData((client) => client.listContent());
  return (
    <div className="page-frame">
      <PageHeader eyebrow="Source and publication history" title="Content" description="Track each source item without collapsing destination-specific processing, failures, or skips." actions={<button className="button button-primary" type="button">Upload content</button>} />
      {!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState description="Connect a source or upload a file. Completed setup is never fabricated." title="No source content yet" /> : <section className="surface" aria-label="Content history"><div className="surface-body flush">{result.data.map((item) => (
        <div className="data-row" key={item.id}>
          <div className="row-title"><Link href={`/content/${item.id}`}><strong>{item.title}</strong></Link><span>{formatStatus(item.mediaKind)} · {item.origin}</span></div>
          <div><Status tone={publicationTone(item.status)}>{formatStatus(item.status)}</Status><div className="row-meta">{item.outcomes.length} destination{item.outcomes.length === 1 ? "" : "s"}</div></div>
          <div className="row-meta">Received<br /><span className="mono">{formatTimestamp(item.receivedAt)}</span></div>
          <Link className="button" href={`/content/${item.id}`}>Open</Link>
        </div>
      ))}</div></section>}
    </div>
  );
}
