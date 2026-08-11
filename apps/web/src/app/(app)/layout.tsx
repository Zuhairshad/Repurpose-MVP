import { getPublishMode } from "@repurpose/config";
import type { ReactNode } from "react";
import { ProductShell } from "@/components/product-shell";
import { PublishModeBanner } from "@/components/product-ui";
import { UsageBanner } from "@/components/usage-banner";
import { readProductData } from "@/components/product-data/client.server";

export const dynamic = "force-dynamic";

export default async function ProductLayout({ children }: { children: ReactNode }) {
  const mode = getPublishMode();
  const [usageResult, sessionResult] = await Promise.all([
    readProductData((client) => client.getUsage()),
    readProductData((client) => client.getSession()),
  ]);
  return (
    <ProductShell session={sessionResult.ok ? sessionResult.data : null}>
      <UsageBanner usage={usageResult.ok ? usageResult.data : null} />
      <PublishModeBanner mode={mode} />
      <main id="main-content" tabIndex={-1}>{children}</main>
    </ProductShell>
  );
}
