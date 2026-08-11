import Link from "next/link";
import { getPublishMode } from "@repurpose/config";
import { Icon, type IconName } from "@/components/icons";
import { readProductData } from "@/components/product-data/client.server";
import { PageHeader } from "@/components/product-ui";

export const dynamic = "force-dynamic";

interface QuickAction {
  href: string;
  icon: IconName;
  title: string;
  description: string;
}

const quickActions: readonly QuickAction[] = [
  { href: "/workflows/new", icon: "workflows", title: "Build a workflow", description: "Route a source identity to a validated destination." },
  { href: "/clips", icon: "clips", title: "Create clips", description: "Pick a source video and cut precise clip boundaries." },
  { href: "/connections", icon: "connections", title: "Connect an account", description: "Add Instagram, Facebook, or TikTok as a source or destination." },
  { href: "/templates", icon: "templates", title: "New template", description: "Design a reusable layout for cross-posted content." },
];

export default async function OverviewPage() {
  const mode = getPublishMode();
  const result = await readProductData(async (client) => {
    const [connections, workflows, content, activity] = await Promise.all([
      client.listConnections(),
      client.listWorkflows(),
      client.listContent(),
      client.listActivity(),
    ]);
    return { connections, workflows, content, activity };
  });

  const connectionsCount = result.ok ? result.data.connections.length : 0;
  const workflowsCount = result.ok ? result.data.workflows.length : 0;
  const contentCount = result.ok ? result.data.content.length : 0;
  const recentActivity = result.ok ? result.data.activity.slice(0, 5) : [];

  const steps: readonly { done: boolean; title: string; description: string; href: string; cta: string }[] = [
    { done: connectionsCount > 0, title: "Connect a source account", description: "Add one identity that will supply original posts.", href: "/connections", cta: "Open connections" },
    { done: workflowsCount > 0, title: "Build your first workflow", description: "Route the source to one validated destination.", href: "/workflows/new", cta: "Build workflow" },
    { done: false, title: "Review destination scope", description: "Confirm each destination has the permissions it needs.", href: "/settings/profile", cta: "Open settings" },
    { done: false, title: "Activate a route", description: "Server-gated publishing stays off until you say so.", href: "/workflows", cta: "See workflows" },
  ];

  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Workspace"
        title="Overview"
        description="Get a real read on connections, routing, and the next publication — before it leaves the workspace."
        actions={<Link className="button button-primary" href="/workflows/new"><Icon name="plus" width="16" />New workflow</Link>}
      />

      <div className="stack">
        <section className="metric-grid" aria-label="Workspace status">
          <div className="metric-card">
            <span className="metric-label">Publish mode</span>
            <strong className="metric-value">{mode}</strong>
            <span className="metric-hint">
              {mode === "disabled" && "Drafts and validation only — nothing leaves this environment."}
              {mode === "sandbox" && "Only server-confirmed allowlisted identities can receive posts."}
              {mode === "live" && "Live publishing is on. Review scopes carefully."}
            </span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Connections</span>
            <strong className="metric-value">{connectionsCount}</strong>
            <Link className="metric-link" href="/connections">Manage connections<Icon name="arrowRight" width="14" /></Link>
          </div>
          <div className="metric-card">
            <span className="metric-label">Workflows</span>
            <strong className="metric-value">{workflowsCount}</strong>
            <Link className="metric-link" href="/workflows">See workflows<Icon name="arrowRight" width="14" /></Link>
          </div>
          <div className="metric-card">
            <span className="metric-label">Content items</span>
            <strong className="metric-value">{contentCount}</strong>
            <Link className="metric-link" href="/content">Browse content<Icon name="arrowRight" width="14" /></Link>
          </div>
        </section>

        <div>
          <div className="section-heading-row">
            <h3>Quick actions</h3>
            <p>Common tasks. Every link goes somewhere real.</p>
          </div>
          <div className="quick-action-grid">
            {quickActions.map((action) => (
              <Link className="quick-action" href={action.href} key={action.href}>
                <div className="quick-action-badge" aria-hidden="true"><Icon name={action.icon} width="20" /></div>
                <div>
                  <strong>{action.title}</strong>
                  <span>{action.description}</span>
                </div>
                <Icon name="arrowRight" width="18" />
              </Link>
            ))}
          </div>
        </div>

        <div className="dashboard-grid">
          <section className="surface" aria-labelledby="onboard-heading">
            <div className="surface-header">
              <div>
                <h2 id="onboard-heading">Getting started</h2>
                <p>A safe path to your first publication.</p>
              </div>
              <span className="muted" style={{ fontSize: 13 }}>
                {steps.filter((s) => s.done).length} of {steps.length} complete
              </span>
            </div>
            <div className="surface-body flush">
              <ol className="checklist">
                {steps.map((step, index) => (
                  <li className={`checklist-row${step.done ? " is-done" : ""}`} key={step.title}>
                    <span className="checklist-dot" aria-hidden="true">
                      {step.done ? <Icon name="check" width="14" /> : index + 1}
                    </span>
                    <div className="checklist-copy">
                      <strong>{step.title}</strong>
                      <span>{step.description}</span>
                    </div>
                    <Link className="button" href={step.href}>{step.cta}</Link>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="surface" aria-labelledby="recent-heading">
            <div className="surface-header">
              <div>
                <h2 id="recent-heading">Recent activity</h2>
                <p>Publication outcomes and workspace changes.</p>
              </div>
              <Link className="text-link" href="/activity">All activity</Link>
            </div>
            <div className="surface-body flush">
              {recentActivity.length === 0 ? (
                <div style={{ padding: "28px 24px" }}>
                  <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                    No activity yet. Once a workflow runs, publication attempts and outcomes will appear here.
                  </p>
                </div>
              ) : (
                <ul className="timeline-list">
                  {recentActivity.map((item) => (
                    <li className="timeline-row" key={item.id}>
                      <time className="mono">{item.at}</time>
                      <span className={`status-dot status-${item.tone}`} aria-hidden="true" />
                      <div className="row-title">
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
