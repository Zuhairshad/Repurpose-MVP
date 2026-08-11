"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { SessionView } from "./product-data/types";
import { isCurrentPath, navigationFooterItems, navigationSections } from "./navigation";

export function ProductShell({ children, session }: { children: React.ReactNode; session?: SessionView | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const appMainRef = useRef<HTMLDivElement>(null);

  const closeNavigation = useCallback(({ restoreFocus = true } = {}) => {
    setOpen(false);
    if (restoreFocus) window.requestAnimationFrame(() => menuButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleNavigationKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeNavigation();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = navRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), summary, input, select, textarea") ?? [];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleNavigationKeys);
    return () => window.removeEventListener("keydown", handleNavigationKeys);
  }, [closeNavigation, open]);

  useEffect(() => {
    if (open) {
      navRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const appMain = appMainRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    appMain?.setAttribute("inert", "");
    return () => {
      document.body.style.overflow = previousOverflow;
      appMain?.removeAttribute("inert");
    };
  }, [open]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {open ? (
        <button
          aria-label="Close navigation"
          className="mobile-backdrop"
          onClick={() => closeNavigation()}
          type="button"
        />
      ) : null}
      <aside aria-label="Primary navigation" className="nav-rail" data-open={open} id="primary-navigation" ref={navRef}>
        <Link className="brand-lockup" href="/overview">
          <span className="brand-mark" aria-hidden="true">R</span>
          Repurpose
        </Link>
        <nav className="nav-scroll">
          {navigationSections.map((section, sectionIndex) => (
            <div className="nav-section" key={section.label ?? `section-${sectionIndex}`}>
              {section.label ? <div className="nav-label">{section.label}</div> : null}
              {section.items.map((item) => {
                const current = isCurrentPath(pathname, item.href);
                const className = item.accent ? "nav-link nav-link-accent" : "nav-link";
                return (
                  <Link
                    aria-current={current ? "page" : undefined}
                    className={className}
                    href={item.href}
                    key={item.href}
                    onClick={() => open && closeNavigation({ restoreFocus: false })}
                  >
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="rail-footer">
          <div className="nav-section">
            {navigationFooterItems.map((item) => {
              const current = isCurrentPath(pathname, item.href);
              return (
                <Link
                  aria-current={current ? "page" : undefined}
                  className="nav-link"
                  href={item.href}
                  key={item.href}
                  onClick={() => open && closeNavigation({ restoreFocus: false })}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
          <div className="rail-user">
            <span className="avatar" aria-hidden="true">SK</span>
            <div className="rail-user-copy">
              <strong>{session?.workspaceName ?? "Workspace"}</strong>
              <span>{session ? `${session.role} · ${session.memberName}` : "Account unavailable"}</span>
            </div>
            <button className="rail-user-toggle" type="button" aria-label="Account menu">
              <Icon name="chevronDown" width="14" />
            </button>
          </div>
        </div>
      </aside>
      <div className="app-main" ref={appMainRef}>
        <header className="mobile-header">
          <button
            aria-controls="primary-navigation"
            aria-expanded={open}
            aria-label="Open navigation"
            className="mobile-menu-button"
            onClick={() => setOpen(true)}
            ref={menuButtonRef}
            type="button"
          >
            <Icon name="menu" />
          </button>
          <span className="mobile-brand">Repurpose</span>
          <span aria-hidden="true" className="avatar">SK</span>
        </header>
        {children}
      </div>
    </div>
  );
}
