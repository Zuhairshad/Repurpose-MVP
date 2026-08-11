import Link from "next/link";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/product-ui";

export const dynamic = "force-dynamic";

const guides = [
  { href: "/connections", title: "Connect an account", description: "OAuth into Instagram, Facebook, or TikTok safely.", icon: "connections" as const },
  { href: "/workflows/new", title: "Build your first workflow", description: "Pick a source and destination; keep publishing gated.", icon: "workflows" as const },
  { href: "/clips", title: "Cut clips from a source video", description: "Trim precise start/end points that fit every destination.", icon: "clips" as const },
  { href: "/backups", title: "Archive originals", description: "Save posted media to a private cloud destination.", icon: "backup" as const },
  { href: "/calendar", title: "Reschedule and cancel", description: "Every scheduled item is server-validated before it queues.", icon: "calendar" as const },
  { href: "/settings/profile", title: "Manage the workspace", description: "Timezone, roles, and publishing safety controls.", icon: "settings" as const },
];

export default function HelpPage() {
  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Help"
        title="How the workspace works"
        description="Short guides for the most common tasks. Publishing stays disabled until the workspace and providers are approved for production."
      />
      <div className="quick-action-grid">
        {guides.map((guide) => (
          <Link className="quick-action" href={guide.href} key={guide.href}>
            <div className="quick-action-badge" aria-hidden="true"><Icon name={guide.icon} width="20" /></div>
            <div>
              <strong>{guide.title}</strong>
              <span>{guide.description}</span>
            </div>
            <Icon name="arrowRight" width="18" />
          </Link>
        ))}
      </div>
    </div>
  );
}
