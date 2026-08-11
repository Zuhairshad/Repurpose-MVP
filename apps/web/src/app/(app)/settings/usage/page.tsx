import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable } from "@/components/product-ui";

function UsageRow({ label, value, limit, unit = "" }: { label: string; value: number; limit: number; unit?: string }) {
  const percentage = Math.min(100, Math.round((value / limit) * 100));
  return <div className="stack-tight"><div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}><strong>{label}</strong><span className="mono">{value}{unit} / {limit}{unit}</span></div><progress aria-label={`${label}: ${percentage}% used`} max="100" style={{ width: "100%" }} value={percentage} /><span className="field-help">{percentage}% used in this billing period.</span></div>;
}

export default async function UsageSettingsPage() {
  const result = await readProductData((client) => client.getUsage());
  if (!result.ok) return <DataUnavailable />;
  return <section className="surface"><div className="surface-header"><div><h2>Usage</h2><p>{result.data.period} · server-accounted workspace totals.</p></div></div><div className="surface-body stack"><UsageRow label="Publications" limit={result.data.publicationLimit} value={result.data.published} /><UsageRow label="Transformed video" limit={result.data.transformedMinuteLimit} unit=" min" value={result.data.transformedMinutes} /><UsageRow label="Stored media" limit={result.data.storageLimitGb} unit=" GB" value={result.data.storageGb} /></div></section>;
}
