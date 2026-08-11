/**
 * Owner: Session B (agent/platform).
 *
 * Vercel Queue consumers + Cron entrypoints:
 *   - source.ingest.job
 *   - media.transform.job
 *   - workflow.trigger.job
 *   - publication.dispatch.job
 *   - publication.reconcile.job (cron)
 *   - connection.refresh.job    (cron)
 *
 * All publish paths must call assertCanPublish() from @repurpose/config
 * before hitting a provider client from @repurpose/providers.
 */
export * from "./runtime";
export * from "./jobs";
export * from "./media";

export const WORKERS_PACKAGE_MARKER = "session-b-owns-this" as const;
