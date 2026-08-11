import Link from "next/link";
import { OnboardingFlow } from "@/components/onboarding-flow";
import { PageHeader } from "@/components/product-ui";

export default function OnboardingPage() {
  return <div className="page-frame"><PageHeader eyebrow="Workspace setup" title="Route your first piece of content" description="Confirm the workspace, connect one exact identity, define a safe first route, then review every consequence." actions={<Link className="button" href="/overview">Exit setup</Link>} /><OnboardingFlow /></div>;
}
