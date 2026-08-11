import Link from "next/link";
import { notFound } from "next/navigation";
import { ContentEditor } from "@/components/content-editor";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, PageHeader } from "@/components/product-ui";

export default async function PublishContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readProductData(async (client) => ({ content: await client.getContent(id), connections: await client.listConnections() }));
  if (result.ok && !result.data.content) notFound();
  return <div className="page-frame"><PageHeader eyebrow="Post preparation" title={result.ok && result.data.content ? `Prepare ${result.data.content.title}` : "Prepare publication"} description="Edit shared copy, preview exact destinations, and make capability-confirmed overrides before scheduling." actions={<Link className="button" href={`/content/${id}`}>Cancel</Link>} />{!result.ok || !result.data.content ? <DataUnavailable /> : <ContentEditor connections={result.data.connections} content={result.data.content} />}</div>;
}
