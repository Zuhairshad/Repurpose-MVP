import { getPublishMode } from "@repurpose/config";
import type { ReactNode } from "react";
import { ProductShell } from "@/components/product-shell";
import { PublishModeBanner } from "@/components/product-ui";

export const dynamic = "force-dynamic";

export default function ProductLayout({ children }: { children: ReactNode }) {
  const mode = getPublishMode();
  return (
    <ProductShell>
      <PublishModeBanner mode={mode} />
      <main id="main-content" tabIndex={-1}>{children}</main>
    </ProductShell>
  );
}
