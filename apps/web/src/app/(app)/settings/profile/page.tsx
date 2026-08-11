import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, Notice } from "@/components/product-ui";

export default async function ProfileSettingsPage() {
  const result = await readProductData((client) => client.getSession());
  if (!result.ok) return <DataUnavailable />;
  return <section className="surface"><div className="surface-header"><div><h2>Profile</h2><p>Your member identity inside {result.data.workspaceName}.</p></div></div><form className="surface-body form-grid"><div className="form-field"><label htmlFor="profile-name">Name</label><input className="input" defaultValue={result.data.memberName} id="profile-name" /></div><div className="form-field"><label htmlFor="profile-email">Email</label><input className="input" defaultValue={result.data.email} disabled id="profile-email" /></div><div className="form-field"><label htmlFor="profile-zone">Timezone</label><select className="select" defaultValue="Asia/Karachi" id="profile-zone"><option>Asia/Karachi</option><option>UTC</option></select></div><div className="form-field full"><Notice title="Email changes require re-verification">The authentication integration owns identity changes. This UI does not update credentials directly.</Notice></div><div className="button-row full"><button className="button button-primary" type="button">Save profile draft</button></div></form></section>;
}
