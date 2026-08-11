import type { ReactNode } from "react";
import "@repurpose/ui/styles.css";

export const metadata = {
  title: "Repurpose MVP",
  description: "Content repurposing for Instagram, Facebook, and TikTok.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
