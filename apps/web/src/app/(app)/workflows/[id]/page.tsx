import Link from "next/link";
import { notFound } from "next/navigation";
import { formatStatus, formatTimestamp, workflowTone } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, Notice, PageHeader, RouteDiagram, Status } from "@/components/product-ui";

export default async function WorkflowDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readProductData((client) => client.getWorkflow(id));
  if (result.ok && !result.data) notFound();
  const workflow = result.ok ? result.data : null;
  return <div className="page-frame"><PageHeader eyebrow="Workflow detail" title={workflow?.name ?? "Workflow"} description={workflow?.detail ?? "Inspect route health, exact identities, schedule, and recent source activity."} actions={<><Link className="button" href={`/workflows/${id}/content`}>View content</Link><Link className="button button-primary" href={`/workflows/${id}/edit`}>Edit workflow</Link></>} />{!result.ok || !workflow ? <DataUnavailable /> : <div className="stack"><RouteDiagram source={workflow.source} destinations={workflow.destinations} /><section className="surface"><div className="metric-strip"><div className="metric"><strong><Status tone={workflowTone(workflow.health)}>{formatStatus(workflow.health)}</Status></strong><span>Route health</span></div><div className="metric"><strong className="mono">{formatTimestamp(workflow.lastSyncAt)}</strong><span>Last source sync</span></div><div className="metric"><strong className="mono">{workflow.nextPublishAt ? formatTimestamp(workflow.nextPublishAt) : "Manual"}</strong><span>Next publish</span></div></div><div className="surface-body"><dl className="review-list"><div><dt>Action</dt><dd>{formatStatus(workflow.action)}</dd></div><div><dt>Schedule</dt><dd>{workflow.schedule}</dd></div><div><dt>Permissions</dt><dd>Account and media capabilities revalidate before each outbound attempt.</dd></div></dl></div></section>{workflow.health === "degraded" ? <Notice tone="warning" title="Authorization expires before the final scheduled clip">Reconnect @kestrel.team or remove it from later destinations. Existing successful destinations are not rolled back.</Notice> : null}</div>}</div>;
}
