import Link from "next/link";
import { Icon } from "@/components/icons";
import { CloudProviderLogo, PageHeader, ProviderLogo } from "@/components/product-ui";

export const dynamic = "force-dynamic";

const cloudDestinations = [
  { id: "google-drive", label: "Google Drive", description: "Back up to a folder in a connected Drive account.", status: "not_configured" as const, mark: "GD" },
  { id: "dropbox", label: "Dropbox", description: "Back up to a Dropbox path with retention controls.", status: "not_configured" as const, mark: "DB" },
  { id: "s3", label: "S3 bucket", description: "Push originals to a private S3-compatible bucket.", status: "not_configured" as const, mark: "S3" },
];

const socialSources = [
  { id: "instagram", label: "Instagram", description: "Save Reels, feed posts, and stories you own.", mark: "IG" },
  { id: "tiktok", label: "TikTok", description: "Archive TikTok videos with the original media.", mark: "TT" },
  { id: "facebook", label: "Facebook", description: "Back up Facebook Reels and video posts.", mark: "FB" },
];

export default function BackupsPage() {
  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Archives"
        title="Backups"
        description="Save originals from your social accounts to private cloud storage. Every backup is queued in the background and kept scoped to your workspace."
        actions={<Link className="button button-primary" href="/backups/new"><Icon name="plus" width="16" />New backup</Link>}
      />

      <div className="stack">
        <section className="surface">
          <div className="surface-header">
            <div>
              <h2>No backups yet</h2>
              <p>Point a connected social source at a cloud destination to start archiving.</p>
            </div>
          </div>
          <div className="surface-body">
            <div className="picker-shell">
              <div className="picker-column">
                <div className="picker-column-header">
                  <strong>Back up from</strong>
                  <span>Source</span>
                </div>
                <div className="provider-grid" role="listbox" aria-label="Backup sources">
                  {socialSources.map((source) => (
                    <button aria-pressed="false" className="provider-tile" key={source.id} type="button">
                      <span className={`tile-mark provider-mark provider-${source.id}`}><ProviderLogo provider={source.id as "instagram" | "facebook" | "tiktok"} /></span>
                      <span className="tile-copy">
                        <strong>{source.label}</strong>
                        <span>{source.description}</span>
                      </span>
                      <span className="tile-check" aria-hidden="true"><Icon name="check" width="16" /></span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="picker-arrow" aria-hidden="true">
                <div className="picker-arrow-badge"><Icon name="arrowRight" width="18" /></div>
              </div>
              <div className="picker-column">
                <div className="picker-column-header">
                  <strong>Back up to</strong>
                  <span>Destination</span>
                </div>
                <div className="provider-grid" role="listbox" aria-label="Backup destinations">
                  {cloudDestinations.map((destination) => (
                    <button
                      aria-pressed="false"
                      className="provider-tile"
                      disabled
                      key={destination.id}
                      title="Not yet configured"
                      type="button"
                    >
                      <span className="tile-mark cloud-provider-mark"><CloudProviderLogo provider={destination.id as "google-drive" | "dropbox" | "s3"} /></span>
                      <span className="tile-copy">
                        <strong>{destination.label}</strong>
                        <span>{destination.description}</span>
                      </span>
                      <span className="tile-check" aria-hidden="true"><Icon name="check" width="16" /></span>
                    </button>
                  ))}
                </div>
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>Cloud destinations need credentials before they can accept backups.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="surface">
          <div className="surface-header">
            <div>
              <h2>How backups run</h2>
              <p>Each backup is a workflow with its own retention and folder settings.</p>
            </div>
          </div>
          <div className="surface-body">
            <ol className="checklist">
              <li className="checklist-row">
                <span className="checklist-dot">1</span>
                <div className="checklist-copy">
                  <strong>Connect a cloud destination</strong>
                  <span>OAuth into Google Drive or Dropbox. Credentials never leave the server.</span>
                </div>
                <Link className="button" href="/connections">Open connections</Link>
              </li>
              <li className="checklist-row">
                <span className="checklist-dot">2</span>
                <div className="checklist-copy">
                  <strong>Pick a source and folder</strong>
                  <span>Choose which social account to back up and where the originals should land.</span>
                </div>
                <Link className="button" href="/backups/new">Build backup</Link>
              </li>
              <li className="checklist-row">
                <span className="checklist-dot">3</span>
                <div className="checklist-copy">
                  <strong>Set retention</strong>
                  <span>Keep everything, or age out beyond a rolling window.</span>
                </div>
                <span aria-hidden="true" />
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
