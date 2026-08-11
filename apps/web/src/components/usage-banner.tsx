import Link from "next/link";
import type { UsageView } from "./product-data/types";
import { Icon } from "./icons";

export function UsageBanner({
  usage,
}: {
  usage: UsageView | null;
}) {
  if (!usage) {
    return (
      <div className="usage-banner" role="status">
        <div className="usage-banner-left">
          <strong>Usage unavailable</strong>
          <span>Workspace totals will appear when the product data API is connected.</span>
        </div>
        <Link className="usage-banner-cta" href="/settings/usage">View usage</Link>
      </div>
    );
  }

  const used = usage.published;
  const limit = usage.publicationLimit;
  const percent = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  return (
    <div className="usage-banner" role="status">
      <div className="usage-banner-left">
        <span><strong>Workspace usage</strong></span>
        <span className="usage-banner-meter" aria-label={`${used} of ${limit} publishes used this month`}>
          <span>{used}/{limit} publishes</span>
          <span className="usage-banner-meter-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </span>
        </span>
      </div>
      <Link className="usage-banner-cta" href="/upgrade">
        <Icon name="upgrade" width="14" />
        Upgrade plan
      </Link>
    </div>
  );
}
