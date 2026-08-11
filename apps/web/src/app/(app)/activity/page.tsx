import { formatStatus } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader, Status } from "@/components/product-ui";

export default async function ActivityPage() {
  const result = await readProductData((client) => client.listActivity());
  return <div className="page-frame"><PageHeader eyebrow="Operational record" title="Activity" description="A chronological view of publishing outcomes, connection changes, source scans, and recovery work." actions={<button className="button" type="button">Notification settings</button>} />{!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState description="Connection changes, source scans, and destination outcomes will be recorded here." title="No activity yet" /> : <section className="surface"><div className="surface-body flush"><ul className="timeline-list">{result.data.map((item) => <li className="timeline-row" key={item.id}><time className="mono">{item.at}</time><span className={`status-dot status-${item.tone}`} aria-hidden="true" /><div className="row-title"><strong>{item.title}</strong><span>{item.detail}</span></div><Status tone={item.tone}>{formatStatus(item.tone)}</Status></li>)}</ul></div></section>}</div>;
}
