import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, Notice } from "@/components/product-ui";

export default async function PrivacySettingsPage() {
  const result = await readProductData((client) => client.getPrivacy());
  if (!result.ok) return <DataUnavailable />;
  return <div className="stack"><section className="surface"><div className="surface-header"><div><h2>Data retention</h2><p>Control workspace copies without implying provider-side deletion.</p></div></div><div className="surface-body form-grid"><div className="form-field"><label htmlFor="retention">Source media retention</label><select className="select" defaultValue={String(result.data.retentionDays)} id="retention"><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option></select></div><div className="form-field full"><Notice title="Provider copies are separate">Removing workspace media does not delete an already-published provider post. Destination removal requires a provider-confirmed action.</Notice></div><button className="button" type="button">Save retention draft</button></div></section><section className="surface"><div className="surface-header"><div><h2>Export and deletion</h2><p>High-impact requests require re-authentication and a server receipt.</p></div></div><div className="surface-body button-row"><button className="button" type="button">Request workspace export</button><button className="button button-danger" type="button">Request workspace deletion</button></div></section></div>;
}
