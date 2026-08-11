import type { ReactNode } from "react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing-site";

const siteUrl = process.env.APP_URL ?? "http://localhost:3000";
export const metadata = { title: { default: "Arcpost", template: "%s — Arcpost" }, description: "Secure content workflows for TikTok, Instagram, Facebook, and private media backups.", metadataBase: new URL(siteUrl) };

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return <div className="marketing-site"><MarketingHeader /><main>{children}</main><MarketingFooter /></div>;
}
