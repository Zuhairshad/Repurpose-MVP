import Link from "next/link";
import { connectionTone, formatStatus, formatTimestamp } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, Notice, PageHeader, ProviderMark, Status } from "@/components/product-ui";

export default async function ConnectionsPage() {
  const result = await readProductData((client) => client.listConnections());
  return (
    <div className="page-frame">
      <PageHeader eyebrow="Identities and permissions" title="Connections" description="Each route names the exact provider identity it reads from or publishes to." actions={<button className="button button-primary" type="button">Connect account</button>} />
      {!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState action="Connect an account" description="Add one exact provider identity before defining a route." href="/onboarding" title="No connections yet" /> : <div className="stack">
        <Notice tone="warning" title="Authorize only what you recognize">Reconnect opens a provider-owned OAuth screen when the platform handler is available. Repurpose never asks for provider passwords.</Notice>
        <section className="surface" aria-label="Connected identities">
          <div className="surface-body flush"><ul className="identity-list">{result.data.map((item) => (
            <li className="identity-row" key={item.id}>
              <ProviderMark provider={item.provider} />
              <div className="identity-copy"><strong>{item.displayName}</strong><span>{item.handle} · {item.identityType}</span></div>
              <div className="identity-health"><Status tone={connectionTone(item.health)}>{formatStatus(item.health)}</Status><div className="row-meta">{item.detail}<br />Checked <span className="mono">{formatTimestamp(item.lastVerifiedAt)}</span></div></div>
              <details><summary className="button">{item.action}</summary><div className="panel" style={{ marginTop: 8, padding: 12, maxWidth: 280 }}><strong>Confirm identity</strong><p className="muted">Expected: {item.displayName} ({item.handle}). No action is sent until OAuth handlers are connected.</p><div className="button-row"><button className="button" type="button">Cancel</button><button className="button button-primary" type="button">Continue</button></div></div></details>
            </li>
          ))}</ul></div>
        </section>
        <p className="muted">Looking for a different identity? <Link className="text-link" href="/settings/security">Review workspace security</Link> before adding another connection.</p>
      </div>}
    </div>
  );
}
