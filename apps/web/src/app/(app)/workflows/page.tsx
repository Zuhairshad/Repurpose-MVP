import Link from "next/link";
import { Icon } from "@/components/icons";
import { formatStatus, formatTimestamp, workflowTone } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader, Status } from "@/components/product-ui";

export default async function WorkflowsPage() {
  const result = await readProductData((client) => client.listWorkflows());
  return (
    <div className="page-frame">
      <PageHeader eyebrow="Routing rules" title="Workflows" description="Sources, exact destinations, actions, schedules, and permission health in one operational list." actions={<Link className="button button-primary" href="/workflows/new"><Icon name="plus" width="16" />New workflow</Link>} />
      {!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState action="Build first workflow" description="Choose a source identity, destination, action, and safe publishing schedule." href="/workflows/new" title="No workflows yet" /> : <section className="surface" aria-label="Workflows">
        <div className="surface-body flush">{result.data.map((item) => (
          <div className="data-row" key={item.id}>
            <div className="row-title"><Link href={`/workflows/${item.id}`}><strong>{item.name}</strong></Link><span>{item.source} → {item.destinations.join(", ")}</span></div>
            <div><Status tone={workflowTone(item.health)}>{formatStatus(item.health)}</Status><div className="row-meta">{item.detail}</div></div>
            <div className="row-meta"><strong className="muted">{item.schedule}</strong><br />Last sync <span className="mono">{formatTimestamp(item.lastSyncAt)}</span></div>
            <Link className="button" href={`/workflows/${item.id}/edit`}>Edit</Link>
          </div>
        ))}</div>
      </section>}
    </div>
  );
}
