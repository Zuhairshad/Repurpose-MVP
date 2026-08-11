import Link from "next/link";
import type { ReactNode } from "react";

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell" id="main-content">
      <section className="auth-panel">
        <Link className="brand-lockup" href="/" style={{ border: 0, padding: 0, marginBottom: 42, textDecoration: "none" }}>
          <span className="brand-mark" aria-hidden="true">RP</span>
          Repurpose control room
        </Link>
        {children}
      </section>
      <aside className="auth-aside" aria-label="Product summary">
        <div>
          <div className="eyebrow">Operational clarity</div>
          <h2>Know exactly where every post is going.</h2>
          <p style={{ maxWidth: 560, color: "#c8c5bd" }}>Connect known identities, validate what each destination permits, and review every route before activation.</p>
        </div>
        <div className="auth-route-demo" aria-hidden="true">
          <div className="route-node"><span className="source-mark">SRC</span><div><strong>@studio.kestrel</strong><span>Instagram business</span></div></div>
          <div className="route-node"><span className="source-mark">DST</span><div><strong>Kestrel Field Notes</strong><span>Facebook page · permission checked</span></div></div>
          <div className="route-node"><span className="source-mark">DST</span><div><strong>@kestrel.team</strong><span>TikTok creator · controls checked</span></div></div>
        </div>
      </aside>
    </main>
  );
}
