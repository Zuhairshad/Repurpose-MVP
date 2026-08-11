import type { IconName } from "./icons";

export interface NavigationItem {
  href: string;
  label: string;
  icon: IconName;
  accent?: boolean;
}

export interface NavigationSection {
  label?: string;
  items: readonly NavigationItem[];
}

export const navigationSections: readonly NavigationSection[] = [
  {
    items: [
      { href: "/workflows/new", label: "Create workflow", icon: "plus", accent: true },
    ],
  },
  {
    label: "Publish",
    items: [
      { href: "/overview", label: "Overview", icon: "overview" },
      { href: "/workflows", label: "Workflows", icon: "workflows" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
      { href: "/content", label: "Content", icon: "content" },
      { href: "/activity", label: "Activity", icon: "activity" },
    ],
  },
  {
    label: "Create",
    items: [
      { href: "/clips", label: "Create clips", icon: "clips" },
      { href: "/templates", label: "Templates", icon: "templates" },
      { href: "/backups", label: "Backups", icon: "backup" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/connections", label: "Connections", icon: "connections" },
      { href: "/settings/profile", label: "Settings", icon: "settings" },
      { href: "/admin", label: "Operations", icon: "admin" },
    ],
  },
];

export const navigationFooterItems: readonly NavigationItem[] = [
  { href: "/upgrade", label: "Upgrade plan", icon: "upgrade" },
  { href: "/help", label: "Help", icon: "help" },
];

export function isCurrentPath(pathname: string, href: string): boolean {
  if (href === "/overview") return pathname === href;
  if (href === "/workflows/new") return pathname === href;
  if (href === "/settings/profile") return pathname.startsWith("/settings/");
  return pathname === href || pathname.startsWith(`${href}/`);
}
