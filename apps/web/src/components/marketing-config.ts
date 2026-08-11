import type { CloudProvider, SocialProvider } from "./product-ui";

export const marketingPlans = [
  { name: "Trial", description: "Explore the workspace before you commit.", price: "Free", cadence: "for a limited trial", accounts: "1 account per network", publishes: "25 publishes", schedules: "5 scheduled slots", team: "Owner workspace" },
  { name: "Starter", description: "A calm starting point for one publishing engine.", price: "Contact us", cadence: "for current availability", accounts: "3 accounts per network", publishes: "500 publishes / month", schedules: "20 scheduled slots", team: "Owner + editor access" },
  { name: "Pro", description: "More destinations, more control, fewer handoffs.", price: "Contact us", cadence: "for current availability", accounts: "10 accounts per network", publishes: "Usage-based limits", schedules: "Expanded scheduling", team: "Team permissions" },
  { name: "Agency", description: "Operational clarity for client workspaces.", price: "Contact us", cadence: "for current availability", accounts: "Multiple workspaces", publishes: "Custom limits", schedules: "Custom scheduling", team: "Workspace roles + activity" },
] as const;

export const marketingIntegrations: readonly {
  id: string;
  name: string;
  kind: "social" | "cloud";
  provider: SocialProvider | CloudProvider;
  role: string;
  media: string;
  status: string;
  detail: string;
}[] = [
  { id: "tiktok", name: "TikTok", kind: "social", provider: "tiktok", role: "Source + destination", media: "Video", status: "Available with setup", detail: "Official Login Kit and Content Posting API access are required." },
  { id: "instagram", name: "Instagram", kind: "social", provider: "instagram", role: "Source + destination", media: "Video, photo, carousel, Reel", status: "Available with setup", detail: "Business or creator identity and approved Graph permissions are required." },
  { id: "facebook", name: "Facebook", kind: "social", provider: "facebook", role: "Source + destination", media: "Video, photo, Reel", status: "Available with setup", detail: "A managed Page and approved Graph permissions are required." },
  { id: "drive", name: "Google Drive", kind: "cloud", provider: "google-drive", role: "Backup destination", media: "Private media assets", status: "Connection ready", detail: "Choose a private folder for workspace-scoped backups." },
  { id: "dropbox", name: "Dropbox", kind: "cloud", provider: "dropbox", role: "Backup destination", media: "Private media assets", status: "Connection ready", detail: "Keep originals in a selected Dropbox path." },
  { id: "more", name: "More providers", kind: "social", provider: "tiktok", role: "Future-ready", media: "Provider capabilities decide", status: "Coming soon", detail: "The capability registry is designed to grow without changing your workflows." },
];

export const faqItems = [
  ["Which platforms can I connect?", "The MVP is centered on TikTok, Instagram, and Facebook, with Google Drive and Dropbox for private backups. Each connection uses the provider's official OAuth and API path."],
  ["Can I publish to TikTok, Instagram, and Facebook?", "The adapters and capability checks are in place, but real publishing depends on approved provider apps, scopes, credentials, and an explicitly enabled environment. This workspace keeps publishing disabled by default."],
  ["Do I need to share my social password?", "No. Arcpost never asks for a social password. You authorize the provider directly, and tokens stay server-side."],
  ["Can I schedule old content?", "The product model supports existing, future, and all content scopes with scheduled slots. The current dashboard presents the configuration flow while product API handlers are being connected."],
  ["What happens when an account needs reconnecting?", "The connection shows a direct reconnect or permission action. Existing successful destinations remain intact while the affected route waits for a valid authorization."],
  ["Can I back up media?", "Yes, the backup workflow is designed for private Google Drive or Dropbox destinations. Storage limits and folder choices remain visible before a workflow is enabled."],
  ["Can I cancel or reschedule a post?", "Scheduled items have a calendar state and date/time form. Outbound changes remain server-validated and publishing is disabled until the environment is explicitly approved."],
  ["Is there a free trial?", "A Trial workspace is available in the current product configuration. Limits are shown transparently and billing is not claimed as live until a billing provider is connected."],
] as const;
