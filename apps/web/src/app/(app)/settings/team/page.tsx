import { formatStatus, formatTimestamp } from "@/components/format";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, Status } from "@/components/product-ui";

export default async function TeamSettingsPage() {
  const result = await readProductData((client) => client.listTeam());
  if (!result.ok) return <DataUnavailable />;
  return <section className="surface"><div className="surface-header"><div><h2>Team and permissions</h2><p>Workspace roles govern configuration and operational access.</p></div><button className="button" type="button">Invite member</button></div><div className="surface-body flush">{result.data.map((member) => <div className="data-row" key={member.id}><div className="row-title"><strong>{member.name}</strong><span>{member.email}</span></div><Status tone={member.role === "owner" ? "info" : "neutral"}>{formatStatus(member.role)}</Status><div className="row-meta">{member.joinedAt ? `Joined ${formatTimestamp(member.joinedAt)}` : "Invitation pending"}</div><button className="button" disabled={member.role === "owner"} type="button">Manage</button></div>)}</div></section>;
}
