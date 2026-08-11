"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const settings = [
  ["/settings/profile", "Profile"],
  ["/settings/team", "Team"],
  ["/settings/security", "Security"],
  ["/settings/privacy", "Privacy"],
  ["/settings/usage", "Usage"],
] as const;

export function SettingsNav() {
  const pathname = usePathname();
  return <nav aria-label="Settings" className="settings-nav">{settings.map(([href, label]) => <Link aria-current={pathname === href ? "page" : undefined} href={href} key={href}>{label}</Link>)}</nav>;
}
