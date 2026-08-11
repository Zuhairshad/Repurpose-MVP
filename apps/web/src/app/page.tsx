import Link from "next/link";
import { getPublishMode } from "@repurpose/config";
import { CONTRACTS_VERSION } from "@repurpose/contracts";
import { Icon } from "@/components/icons";

export default function HomePage() {
  const mode = getPublishMode();
  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">RP</span>
          Repurpose
        </div>
        <nav aria-label="Primary">
          <Link className="landing-nav-link" href="/overview">Product</Link>
          <Link className="landing-nav-link" href="/api/health">Status</Link>
          <Link className="button button-primary" href="/overview">Open workspace</Link>
        </nav>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <span className="eyebrow">Control room for social publishing</span>
          <h1>One source. Many destinations. Nothing published without your say-so.</h1>
          <p>
            Repurpose routes a single source identity to validated destinations across the platforms you actually use.
            Every publish is server-gated, every account scope is capability-checked, and drafts stay safe even when
            the network is loud.
          </p>
          <div className="button-row">
            <Link className="button button-primary" href="/overview">Enter the workspace</Link>
            <Link className="button" href="/workflows/new">Build a workflow</Link>
          </div>
          <p className="landing-meta">
            <span>Publish mode: <strong>{mode}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Contracts: <strong>{CONTRACTS_VERSION}</strong></span>
          </p>
        </section>

        <section className="landing-features" aria-label="Highlights">
          {features.map((feature) => (
            <article className="landing-feature" key={feature.title}>
              <div className="landing-feature-badge" aria-hidden="true"><Icon name={feature.icon} width="20" /></div>
              <h2>{feature.title}</h2>
              <p>{feature.body}</p>
            </article>
          ))}
        </section>
      </main>

      <footer className="landing-footer">
        <span>© {new Date().getFullYear()} Repurpose</span>
        <span className="muted">Publishing is disabled in this environment unless server-confirmed.</span>
      </footer>
    </div>
  );
}

const features = [
  {
    icon: "workflows" as const,
    title: "Routing you can reason about",
    body: "Every workflow makes its source, destinations, action, schedule, and safety controls explicit — nothing is inferred.",
  },
  {
    icon: "connections" as const,
    title: "Capability-checked destinations",
    body: "Instagram, Facebook, and TikTok integrations validate account scope and media compatibility before anything is queued.",
  },
  {
    icon: "admin" as const,
    title: "Safety on by default",
    body: "A server-side publish mode gates every outbound call. Draft and validate freely; live publishing only ships when it should.",
  },
];
