import type { IconName } from "./icons";

export interface NavigationItem {
  href: string;
  label: string;
  icon: IconName;
}

export interface NavigationSection {
  label: string;
  items: readonly NavigationItem[];
}

export const navigationSections: readonly NavigationSection[] = [
  {
    label: "Workspace",
    items: [
      { href: "/overview", label: "Overview", icon: "overview" },
      { href: "/workflows", label: "Workflows", icon: "workflows" },
      { href: "/content", label: "Content", icon: "content" },
      { href: "/connections", label: "Connections", icon: "connections" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
    ],
  },
  {
    label: "Create",
    items: [
      { href: "/clips", label: "Clips", icon: "clips" },
      { href: "/templates", label: "Templates", icon: "templates" },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "/activity", label: "Activity", icon: "activity" },
      { href: "/settings/profile", label: "Settings", icon: "settings" },
      { href: "/admin", label: "Operations", icon: "admin" },
    ],
  },
];

export function isCurrentPath(pathname: string, href: string): boolean {
  if (href === "/overview") return pathname === href;
  if (href === "/settings/profile") return pathname.startsWith("/settings/");
  return pathname === href || pathname.startsWith(`${href}/`);
}
