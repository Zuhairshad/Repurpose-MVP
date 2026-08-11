import Link from "next/link";
import { formatStatus, publicationTone } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, PageHeader, Status } from "@/components/product-ui";

export default async function WorkflowContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readProductData(async (client) => ({ workflow: await client.getWorkflow(id), content: await client.listContent() }));
  return <div className="page-frame"><PageHeader eyebrow="Workflow content" title={result.ok && result.data.workflow ? result.data.workflow.name : "Workflow content"} description="Source items and their destination-specific publication results." actions={<Link className="button" href={`/workflows/${id}`}>Back to workflow</Link>} />{!result.ok ? <DataUnavailable /> : <section className="surface"><div className="surface-body flush">{result.data.content.map((item) => <div className="data-row" key={item.id}><div className="row-title"><Link href={`/content/${item.id}`}><strong>{item.title}</strong></Link><span>{item.origin} · {formatStatus(item.mediaKind)}</span></div><Status tone={publicationTone(item.status)}>{formatStatus(item.status)}</Status><div className="row-meta">{item.outcomes.length} destination outcome{item.outcomes.length === 1 ? "" : "s"}</div><Link className="button" href={`/content/${item.id}`}>Inspect</Link></div>)}</div></section>}</div>;
}
