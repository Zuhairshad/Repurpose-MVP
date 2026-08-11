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

export function ProviderMark({ provider }: { provider: "instagram" | "facebook" | "tiktok" }) {
  const label = provider === "instagram" ? "IG" : provider === "facebook" ? "FB" : "TT";
  return <span aria-label={provider} className={`provider-mark provider-${provider}`}>{label}</span>;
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
