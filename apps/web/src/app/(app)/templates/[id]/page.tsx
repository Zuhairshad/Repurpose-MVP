import Link from "next/link";
import { notFound } from "next/navigation";
import { TemplateEditor } from "@/components/template-editor";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, PageHeader } from "@/components/product-ui";

export default async function TemplateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readProductData((client) => client.getTemplate(id));
  if (result.ok && !result.data) notFound();
  return <div className="page-frame"><PageHeader eyebrow="Template editor" title={result.ok && result.data ? result.data.name : "Template"} description="Adjust a discriminated layer document with explicit binding and save scope." actions={<Link className="button" href="/templates">Back to templates</Link>} />{!result.ok || !result.data ? <DataUnavailable /> : <TemplateEditor template={result.data} />}</div>;
}
