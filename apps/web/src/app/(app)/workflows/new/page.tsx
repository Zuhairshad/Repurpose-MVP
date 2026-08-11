import Link from "next/link";
import { WorkflowBuilder } from "@/components/workflow-builder";
import { PageHeader } from "@/components/product-ui";

export default function NewWorkflowPage() {
  return <div className="page-frame"><PageHeader eyebrow="New routing rule" title="Build a workflow" description="Choose the source, destinations, action, schedule, and account-specific controls in a reviewable sequence." actions={<Link className="button" href="/workflows">Discard draft</Link>} /><WorkflowBuilder /></div>;
}
