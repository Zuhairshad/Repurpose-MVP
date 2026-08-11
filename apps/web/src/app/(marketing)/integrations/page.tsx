import { marketingIntegrations } from "@/components/marketing-config";
import { MarketingSectionHeading, ProviderBadge } from "@/components/marketing-site";

export const metadata = { title: "Integrations", description: "See supported social and cloud connections in Arcpost.", alternates: { canonical: "/integrations" } };

export default function IntegrationsPage() {
  return <div className="marketing-page"><section className="marketing-page-hero"><span className="marketing-eyebrow">Integrations</span><h1>Connect the platforms. Keep the capabilities honest.</h1><p>Every provider card tells you whether it can source, publish, or back up content—and what setup still stands between you and a live route.</p></section><section className="marketing-section integrations-section"><MarketingSectionHeading align="left" eyebrow="The current ecosystem" title="Prioritized for the MVP, ready for more." /><div className="integration-grid">{marketingIntegrations.map((item) => <article className={`integration-card ${item.status === "Coming soon" ? "is-coming" : ""}`} key={item.id}><ProviderBadge provider={item.provider} /><div className="integration-card-copy"><div className="integration-title"><h2>{item.name}</h2><span>{item.status}</span></div><p>{item.detail}</p><dl><div><dt>Role</dt><dd>{item.role}</dd></div><div><dt>Media</dt><dd>{item.media}</dd></div></dl></div></article>)}</div></section></div>;
}
