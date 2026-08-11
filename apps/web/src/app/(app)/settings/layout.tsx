import type { ReactNode } from "react";
import { SettingsNav } from "@/components/settings-nav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <div className="page-frame"><header className="page-header"><div><div className="eyebrow">Workspace controls</div><h1 className="page-title">Settings</h1><p className="page-description">Manage identity, access, privacy, and accountable workspace usage.</p></div></header><div className="settings-layout"><SettingsNav /><div>{children}</div></div></div>;
}
