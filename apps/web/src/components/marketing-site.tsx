"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";
import { CloudProviderLogo, ProviderLogo, type CloudProvider, type SocialProvider } from "./product-ui";

type Provider = SocialProvider | CloudProvider;

export function MarketingLogo() {
  return <Link className="marketing-logo" href="/"><span className="marketing-logo-mark">A</span><span>Arcpost</span></Link>;
}

export function MarketingHeader() {
  const [open, setOpen] = useState(false);
  const links = [["Product", "/features"], ["How it works", "/how-it-works"], ["Integrations", "/integrations"], ["Pricing", "/pricing"], ["Resources", "/features#security"]] as const;
  return (
    <header className="marketing-header">
      <div className="marketing-announcement"><span>New</span> Build one route for every destination you own <Link href="/how-it-works">See how it works <Icon name="arrowRight" width="13" /></Link></div>
      <div className="marketing-header-inner">
        <MarketingLogo />
        <nav aria-label="Marketing navigation" className={`marketing-nav${open ? " is-open" : ""}`} id="marketing-nav">
          {links.map(([label, href]) => <Link href={href} key={href} onClick={() => setOpen(false)}>{label}</Link>)}
          <span className="marketing-nav-divider" aria-hidden="true" />
          <Link className="marketing-signin" href="/auth/sign-in" onClick={() => setOpen(false)}>Sign in</Link>
          <Link className="button button-primary marketing-header-cta" href="/auth/sign-up" onClick={() => setOpen(false)}>Start free <Icon name="arrowRight" width="15" /></Link>
        </nav>
        <button aria-controls="marketing-nav" aria-expanded={open} aria-label={open ? "Close navigation" : "Open navigation"} className="marketing-menu" onClick={() => setOpen((value) => !value)} type="button"><Icon name={open ? "close" : "menu"} /></button>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return <footer className="marketing-footer"><div className="marketing-footer-main"><div><MarketingLogo /><p>One source. Many destinations. A clearer way to move content through the internet.</p></div><div className="marketing-footer-links"><div><strong>Product</strong><Link href="/features">Features</Link><Link href="/integrations">Integrations</Link><Link href="/pricing">Pricing</Link></div><div><strong>Learn</strong><Link href="/how-it-works">How it works</Link><Link href="/features#security">Security</Link><Link href="/auth/sign-up">Start free</Link></div><div><strong>Legal</strong><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/api/health">System status</Link></div></div></div><div className="marketing-footer-bottom"><span>© 2026 Arcpost</span><span>Official connections. Server-side safety. No social passwords.</span></div></footer>;
}

export function ProviderBadge({ provider, label }: { provider: Provider; label?: string }) {
  const social = provider === "instagram" || provider === "facebook" || provider === "tiktok";
  return <span className={`marketing-provider-badge marketing-provider-${provider}`}>{social ? <ProviderLogo provider={provider} size={22} /> : <CloudProviderLogo provider={provider} size={22} />}{label ? <span>{label}</span> : null}</span>;
}

export function MarketingSectionHeading({ eyebrow, title, body, align = "center" }: { eyebrow: string; title: string; body?: string; align?: "center" | "left" }) {
  return <div className={`marketing-section-heading marketing-align-${align}`}><span className="marketing-eyebrow">{eyebrow}</span><h2>{title}</h2>{body ? <p>{body}</p> : null}</div>;
}

export function WorkflowMockup() {
  return <div className="workflow-mockup" aria-label="Example workflow from TikTok to Instagram and Facebook"><div className="workflow-mockup-top"><span className="mockup-kicker">WORKFLOW / ACTIVE</span><span className="mockup-live"><i /> Safety checks on</span></div><div className="workflow-route"><div className="mockup-node mockup-source"><ProviderBadge provider="tiktok" /><div><strong>TikTok</strong><span>@studio.kestrel · source</span></div></div><div className="mockup-route-lines"><span /><span /></div><div className="mockup-destinations"><div className="mockup-node"><ProviderBadge provider="instagram" /><div><strong>Instagram</strong><span>Reel · scheduled</span></div><em className="mockup-status status-scheduled">Scheduled</em></div><div className="mockup-node"><ProviderBadge provider="facebook" /><div><strong>Facebook</strong><span>Page · queued</span></div><em className="mockup-status status-queued">Queued</em></div></div></div><div className="mockup-foot"><span>Next check <b>in 14 min</b></span><span>3 destinations validated <Icon name="check" width="14" /></span></div></div>;
}

export function CalendarMockup() {
  return <div className="calendar-mockup"><div className="mockup-panel-heading"><div><span className="mockup-kicker">AUGUST 2026</span><strong>Publishing calendar</strong></div><span className="calendar-month">Week view <Icon name="chevronDown" width="14" /></span></div><div className="calendar-days">{["Mon 10", "Tue 11", "Wed 12", "Thu 13", "Fri 14"].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-slots"><div /><div className="calendar-event event-coral"><b>09:30</b><span>Field notes</span><small>Instagram · Facebook</small></div><div /><div className="calendar-event event-ink"><b>14:00</b><span>Interview cut 04</span><small>TikTok · queued</small></div><div /><div /><div className="calendar-event event-soft"><b>17:30</b><span>Archive note</span><small>Review required</small></div></div></div>;
}

export function StatusMockup() {
  return <div className="status-mockup"><div className="mockup-panel-heading"><div><span className="mockup-kicker">RECENT OUTCOMES</span><strong>Nothing is a mystery</strong></div><span className="mockup-filter">All states</span></div>{[["Published to Instagram", "Why quiet brands travel", "published"], ["Processing on TikTok", "Interview cut 03", "processing"], ["Facebook needs permission", "Field notebook scan", "failed"]].map(([title, detail, state]) => <div className="status-mock-row" key={title}><span className={`status-dot status-dot-${state}`} /><div><strong>{title}</strong><span>{detail}</span></div><em>{state}</em><Icon name="arrowRight" width="15" /></div>)}</div>;
}

export function MiniFaq({ items }: { items: readonly (readonly [string, string])[] }) {
  return <div className="marketing-faq">{items.map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div>;
}
