import Link from "next/link";
import type { ReactNode } from "react";
import { ProviderLogo } from "../product-ui";

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell" id="main-content">
      <section className="auth-panel">
        <Link className="auth-brand-lockup" href="/">
          <span className="auth-brand-mark" aria-hidden="true">A</span>
          Arcpost
        </Link>
        {children}
      </section>
      <aside className="auth-aside" aria-label="Product summary">
        <div className="auth-aside-heading">
          <div className="eyebrow">Arcpost / route control</div>
          <h2>One source.<br /><span>Every destination.</span></h2>
          <p className="auth-aside-copy">A clear view of what moves, where it goes, and what each platform permits.</p>
        </div>
        <div className="auth-route-canvas" aria-hidden="true">
          <div className="auth-canvas-top"><span>WORKFLOW / ACTIVE</span><b><i /> Safety checks on</b></div>
          <div className="auth-route-flow">
            <div className="auth-route-card auth-route-source"><span className="auth-provider-mark"><ProviderLogo provider="instagram" size={20} /></span><div><small>SOURCE</small><strong>@studio.kestrel</strong><em>Instagram business</em></div></div>
            <div className="auth-route-lines"><span /><span /></div>
            <div className="auth-route-dests">
              <div className="auth-route-card"><span className="auth-provider-mark"><ProviderLogo provider="facebook" size={20} /></span><div><small>DESTINATION</small><strong>Kestrel Field Notes</strong><em>Permission checked</em></div><b>Ready</b></div>
              <div className="auth-route-card"><span className="auth-provider-mark"><ProviderLogo provider="tiktok" size={20} /></span><div><small>DESTINATION</small><strong>@kestrel.team</strong><em>Controls checked</em></div><b>Ready</b></div>
            </div>
          </div>
          <div className="auth-canvas-foot"><span>3 identities validated</span><span>Next check <b>in 14 min</b></span></div>
        </div>
      </aside>
    </main>
  );
}
