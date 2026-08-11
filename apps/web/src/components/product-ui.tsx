import type { ProductStatusTone } from "@repurpose/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";

export function PublishModeBanner({ mode }: { mode: "disabled" | "sandbox" | "live" }) {
  const copy = mode === "disabled"
    ? "Publishing is disabled. Drafting and validation remain available; no posts can leave this environment."
    : mode === "sandbox"
      ? "Sandbox publishing is active. Only server-confirmed allowlisted identities can receive posts."
      : "Live publishing is active. Review destination identities and permissions before every activation.";
  return <div className="publish-banner" role="status"><Icon name="info" width="16" />{copy}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1 className="page-title">{title}</h1>
        <p className="page-description">{description}</p>
      </div>
      {actions ? <div className="header-actions">{actions}</div> : null}
    </header>
  );
}

export function Status({ tone = "neutral", children }: { tone?: ProductStatusTone; children: ReactNode }) {
  return <span className={`status status-${tone}`}><span className="status-dot" aria-hidden="true" />{children}</span>;
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warning" | "danger";
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon name={tone === "danger" || tone === "warning" ? "warning" : "info"} width="18" />
      <div><strong>{title}</strong><br />{children}</div>
    </div>
  );
}

export function DataUnavailable({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="notice notice-info" role="status">
        <Icon name="info" width="18" />
        <div>
          <strong>Waiting on live data</strong>
          <br />The interface is ready; the product data service isn&apos;t connected in this environment yet.
        </div>
      </div>
    );
  }
  return (
    <div className="empty-hero" role="status">
      <div className="empty-hero-badge" aria-hidden="true"><Icon name="info" width="22" /></div>
      <h2>Waiting on live data</h2>
      <p>
        The interface is ready and safe to explore. Real workspace data will appear here as soon as the product data service is connected to this environment.
      </p>
      <div className="button-row">
        <Link className="button button-primary" href="/onboarding">Start setup</Link>
        <Link className="button" href="/api/health">Check service health</Link>
      </div>
    </div>
  );
}

export type OperationalStateName = "empty" | "no-source" | "stale" | "outage" | "rate-limit" | "retryable" | "terminal";

const operationalStateCopy: Record<OperationalStateName, { title: string; detail: string; action: string | null; tone: "info" | "warning" | "danger" }> = {
  empty: { title: "Your workspace is ready for its first route", detail: "No connections, workflows, or publications have been created. Start setup or continue to an honest empty workspace.", action: "Start setup", tone: "info" },
  "no-source": { title: "No eligible source content", detail: "The source scan completed normally, but no posts match this workflow's account, media, and content-scope rules.", action: "Review source scope", tone: "info" },
  stale: { title: "Results are reconciling", detail: "Provider state is older than expected. Existing destination outcomes remain visible while the next safe reconciliation runs.", action: "Refresh status", tone: "warning" },
  outage: { title: "Provider service is unavailable", detail: "New outbound work is paused for the affected provider. Drafts and successful destinations are unchanged.", action: "View provider status", tone: "warning" },
  "rate-limit": { title: "Provider rate limit reached", detail: "The server will retry after the provider window resets. Repeated manual retries would extend recovery time.", action: null, tone: "warning" },
  retryable: { title: "This request can be retried", detail: "A transient provider response stopped the last attempt before publication was confirmed.", action: "Retry safely", tone: "warning" },
  terminal: { title: "This route needs a configuration change", detail: "Automatic retry is stopped because the destination identity or media combination is not valid.", action: "Edit route", tone: "danger" },
};

export function OperationalState({ state }: { state: OperationalStateName }) {
  const copy = operationalStateCopy[state];
  const href = state === "empty" ? "/onboarding" : state === "no-source" || state === "terminal" ? "/workflows" : "/activity";
  return (
    <div className={copy.tone === "danger" ? "error-state" : "empty-state"} role={copy.tone === "danger" ? "alert" : "status"}>
      <Icon name={copy.tone === "danger" ? "warning" : "info"} width="30" />
      <h2>{copy.title}</h2>
      <p>{copy.detail}</p>
      {copy.action ? <Link className="button" href={href}>{copy.action}</Link> : <Status tone="warning">Automatic retry scheduled</Status>}
    </div>
  );
}

export type SocialProvider = "instagram" | "facebook" | "tiktok";

export function ProviderLogo({ provider, size = 20 }: { provider: SocialProvider; size?: number }) {
  return (
    <svg aria-hidden="true" className="provider-logo" height={size} viewBox="0 0 24 24" width={size}>
      {provider === "instagram" ? (
        <>
          <defs><linearGradient id="instagram-logo-gradient" x1="0" x2="1" y1="1" y2="0"><stop offset="0" stopColor="#feda75" /><stop offset="0.45" stopColor="#d62976" /><stop offset="1" stopColor="#4f5bd5" /></linearGradient></defs>
          <rect fill="url(#instagram-logo-gradient)" height="20" rx="5.5" width="20" x="2" y="2" />
          <circle cx="12" cy="12" fill="none" r="4.25" stroke="#fff" strokeWidth="1.8" />
          <circle cx="17.4" cy="6.7" fill="#fff" r="1.15" />
        </>
      ) : provider === "facebook" ? (
        <path d="M21 12.07C21 7.06 16.97 3 12 3S3 7.06 3 12.07c0 4.52 3.29 8.27 7.59 8.93v-6.32H8.9v-2.61h1.69v-1.99c0-1.68.99-2.61 2.53-2.61.73 0 1.49.13 1.49.13v1.65h-.84c-.83 0-1.09.52-1.09 1.05v1.77h1.86l-.3 2.61h-1.56V21c4.3-.66 7.59-4.41 7.59-8.93Z" fill="#1877F2" />
      ) : (
        <path d="M15.3 3h2.86c.14 1.7.92 3.1 2.84 3.98v2.86a8.2 8.2 0 0 1-2.82-.9v5.54A5.5 5.5 0 1 1 13 9.15v2.94a2.7 2.7 0 1 0 2.48 2.39V3h-.18Z" fill="#111" />
      )}
    </svg>
  );
}

export function ProviderMark({ provider }: { provider: SocialProvider }) {
  return <span aria-label={provider} className={`provider-mark provider-${provider}`}><ProviderLogo provider={provider} /></span>;
}

export type CloudProvider = "google-drive" | "dropbox" | "s3";

export function CloudProviderLogo({ provider, size = 22 }: { provider: CloudProvider; size?: number }) {
  return (
    <svg aria-hidden="true" className="provider-logo" height={size} viewBox="0 0 32 24" width={size * 1.33}>
      {provider === "google-drive" ? (
        <>
          <path d="M10 2h7l10 17h-7L10 2Z" fill="#0F9D58" />
          <path d="M10 2 3 14l3.5 6 7-12L10 2Z" fill="#4285F4" />
          <path d="m6.5 20 3.5-6h17l-3.5 6h-17Z" fill="#F4B400" />
        </>
      ) : provider === "dropbox" ? (
        <>
          <path d="m8 3 8 5-5 4-8-5 5-4Zm16 0-8 5 5 4 8-5-5-4ZM8 13l8 5 8-5 5 5-13 8L3 18l5-5Z" fill="#0061FF" />
          <path d="m11 21 5 3 5-3-5-2-5 2Z" fill="#0061FF" />
        </>
      ) : (
        <>
          <path d="M5 7.5 16 3l11 4.5v9L16 21 5 16.5v-9Z" fill="#F8991D" />
          <path d="M5 7.5 16 12l11-4.5M16 12v9" fill="none" stroke="#fff" strokeLinejoin="round" strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}

export function RouteDiagram({ source, destinations }: { source: string; destinations: readonly string[] }) {
  return (
    <div className="route-diagram">
      <div className="route-node">
        <span className="source-mark" aria-hidden="true">SRC</span>
        <div><strong>{source}</strong><span>Exact source identity</span></div>
      </div>
      <span aria-hidden="true" className="route-line" />
      <div className="destination-stack">
        {destinations.map((destination) => (
          <div className="route-node" key={destination}>
            <span className="source-mark" aria-hidden="true">DST</span>
            <div><strong>{destination}</strong><span>Validated destination</span></div>
          </div>
        ))}
      </div>
      <p className="sr-only">Content routes from {source} to {destinations.join(", ")} in that order.</p>
    </div>
  );
}

export function EmptyState({ title, description, href, action, icon = "content" }: { title: string; description: string; href?: string; action?: string; icon?: import("./icons").IconName }) {
  return (
    <div className="empty-hero">
      <div className="empty-hero-badge" aria-hidden="true"><Icon name={icon} width="22" /></div>
      <h2>{title}</h2>
      <p>{description}</p>
      {href && action ? <Link className="button button-primary" href={href}>{action}</Link> : null}
    </div>
  );
}
