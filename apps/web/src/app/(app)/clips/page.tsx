import { ClipsEditor } from "@/components/clips-editor";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader } from "@/components/product-ui";

export default async function ClipsPage() {
  const result = await readProductData((client) => client.listClips());
  return <div className="page-frame"><PageHeader eyebrow="Video editing" title="Clips" description="Set precise in and out points with synchronized handles, numeric fields, and keyboard nudging." actions={<button className="button" type="button">Choose source video</button>} />{!result.ok ? <DataUnavailable /> : !result.data[0] ? <EmptyState action="Choose content" description="Select a source video before setting precise clip boundaries." href="/content" title="No source video selected" /> : <ClipsEditor initial={result.data[0]} />}</div>;
}
