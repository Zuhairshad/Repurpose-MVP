import { ClipsPicker } from "@/components/clips-picker";
import { readProductData } from "@/components/product-data/client.server";
import { PageHeader } from "@/components/product-ui";

export const dynamic = "force-dynamic";

export default async function ClipsPage() {
  const result = await readProductData(async (client) => ({ clips: await client.listClips(), content: await client.listContent() }));
  const initialClip = result.ok ? result.data.clips[0] : undefined;
  const sources = result.ok
    ? result.data.content
      .filter((item) => item.mediaKind === "video" && item.durationSeconds !== null)
      .map((item) => ({ id: item.id, title: item.title, origin: item.origin, durationSeconds: item.durationSeconds as number, mark: item.title.slice(0, 2).toUpperCase() }))
    : [];

  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Video editing"
        title="Create clips"
        description="Pick a source video and destinations, then set precise in and out points that fit every platform."
      />
      <ClipsPicker sources={sources} initialClip={initialClip} />
    </div>
  );
}
