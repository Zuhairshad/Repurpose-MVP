import type { ReactNode } from "react";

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
