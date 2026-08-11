import Link from "next/link";
import { WorkflowBuilder } from "@/components/workflow-builder";
import { readProductData } from "@/components/product-data/client.server";
import { PageHeader } from "@/components/product-ui";

export default async function EditWorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await readProductData((client) => client.getWorkflow(id));
  return <div className="page-frame"><PageHeader eyebrow="Workflow settings" title={`Edit ${result.ok && result.data ? result.data.name : "workflow"}`} description="Changes apply to future content. Existing per-post overrides remain labelled and unchanged." actions={<Link className="button" href={`/workflows/${id}`}>Cancel</Link>} /><WorkflowBuilder initialName={result.ok && result.data ? result.data.name : ""} /></div>;
}
