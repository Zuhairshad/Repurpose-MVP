import Link from "next/link";
import { formatTimestamp } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader } from "@/components/product-ui";

export default async function TemplatesPage() {
  const result = await readProductData((client) => client.listTemplates());
  return <div className="page-frame"><PageHeader eyebrow="Validated visual documents" title="Templates" description="Layered layouts bind known content fields and cannot execute arbitrary code." actions={<button className="button button-primary" type="button">New template</button>} />{!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState description="Create a validated layered document before assigning a visual transform to a route." title="No templates yet" /> : <div className="dashboard-grid">{result.data.map((template) => <Link className="preview-card" href={`/templates/${template.id}`} key={template.id} style={{ textDecoration: "none" }}><div className="preview-media" style={{ aspectRatio: template.aspectRatio.replace(":", " / ") }}>Safe-zone preview<br />{template.aspectRatio}</div><div className="preview-copy"><strong>{template.name}</strong><p>{template.layers.length} validated layers · Updated <span className="mono">{formatTimestamp(template.updatedAt)}</span></p></div></Link>)}</div>}</div>;
}
