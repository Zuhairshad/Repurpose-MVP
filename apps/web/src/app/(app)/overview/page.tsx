import { getProductDataSource } from "@repurpose/config";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { formatStatus, formatTimestamp, connectionTone, publicationTone, workflowTone } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, OperationalState, type OperationalStateName, PageHeader, RouteDiagram, Status } from "@/components/product-ui";

const operationalStates = new Set<OperationalStateName>(["empty", "no-source", "stale", "outage", "rate-limit", "retryable", "terminal"]);

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const mockState = getProductDataSource() === "mock" && state && operationalStates.has(state as OperationalStateName) ? state as OperationalStateName : null;
  const result = await readProductData(async (client) => {
    const [connections, workflows, content, schedule, activity] = await Promise.all([
      client.listConnections(),
      client.listWorkflows(),
      client.listContent(),
      client.listSchedule(),
      client.listActivity(),
    ]);
    return { connections, workflows, content, schedule, activity };
  });
  const workspaceEmpty = result.ok && result.data.connections.length === 0 && result.data.workflows.length === 0 && result.data.content.length === 0;

  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Tuesday, 11 August"
        title="Overview"
        description="Resolve routing issues before the next scheduled publication leaves the workspace."
        actions={<Link className="button button-primary" href="/workflows/new"><Icon name="plus" width="16" />New workflow</Link>}
      />
      {mockState ? <OperationalState state={mockState} /> : !result.ok ? <DataUnavailable /> : workspaceEmpty ? <EmptyState action="Start setup" description="Connect one exact source identity and define a draft route, or keep exploring this empty workspace." href="/onboarding" title="Your workspace is ready" /> : (
        <div className="stack">
          <RouteDiagram source={result.data.workflows[0]?.source ?? "No source selected"} destinations={result.data.workflows[0]?.destinations ?? []} />
          <div className="dashboard-grid">
            <section className="surface" aria-labelledby="attention-heading">
              <div className="surface-header"><div><h2 id="attention-heading">Needs attention</h2><p>Issues that can block or weaken a route.</p></div></div>
              <div className="surface-body flush">
                <ul className="attention-list">
                  {result.data.connections.filter((item) => item.health !== "healthy").map((item) => (
                    <li className="attention-row" key={item.id}>
                      <Icon name="warning" width="18" />
                      <div className="row-title"><strong>{item.displayName}</strong><span>{item.detail}</span></div>
                      <Link className="button" href="/connections">{item.action}</Link>
                    </li>
                  ))}
                  {result.data.workflows.filter((item) => item.health === "degraded").map((item) => (
                    <li className="attention-row" key={item.id}>
                      <Icon name="workflows" width="18" />
                      <div className="row-title"><strong>{item.name}</strong><span>{item.detail}</span></div>
                      <Link className="button" href={`/workflows/${item.id}`}>Review route</Link>
                    </li>
                  ))}
                  {result.data.content.filter((item) => item.status === "partial_success").map((item) => (
                    <li className="attention-row" key={item.id}>
                      <Icon name="content" width="18" />
                      <div className="row-title"><strong>{item.title}</strong><span>Some destinations succeeded while another needs a direct retry.</span></div>
                      <Link className="button" href={`/content/${item.id}`}>View outcomes</Link>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
            <section className="surface" aria-labelledby="next-heading">
              <div className="surface-header"><div><h2 id="next-heading">Publishing next</h2><p>Server-scheduled destination work.</p></div><Link className="text-link" href="/calendar">Calendar</Link></div>
              <div className="surface-body flush">
                {result.data.schedule.map((item) => (
                  <div className="data-row" key={item.id} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                    <div className="row-title"><strong>{item.title}</strong><span>{item.destinations.join(" · ")}</span></div>
                    <div className="mono nowrap">{item.date.slice(5)} · {item.time}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
          <section className="surface" aria-labelledby="outcomes-heading">
            <div className="surface-header"><div><h2 id="outcomes-heading">Recent outcomes</h2><p>Destination results and operational changes, in order.</p></div><Link className="text-link" href="/activity">All activity</Link></div>
            <div className="surface-body flush">
              <ul className="timeline-list">
                {result.data.activity.map((item) => (
                  <li className="timeline-row" key={item.id}>
                    <time className="mono">{item.at}</time><span className={`status-dot status-${item.tone}`} aria-hidden="true" />
                    <div className="row-title"><strong>{item.title}</strong><span>{item.detail}</span></div>
                    <Status tone={item.tone}>{formatStatus(item.tone)}</Status>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <div className="sr-only">
            Connections: {result.data.connections.map((item) => `${item.displayName} ${connectionTone(item.health)}`).join(", ")}.
            Workflows: {result.data.workflows.map((item) => `${item.name} ${workflowTone(item.health)} ${formatTimestamp(item.lastSyncAt)}`).join(", ")}.
            Content: {result.data.content.map((item) => `${item.title} ${publicationTone(item.status)}`).join(", ")}.
          </div>
        </div>
      )}
    </div>
  );
}
