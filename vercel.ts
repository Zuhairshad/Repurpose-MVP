/**
 * Typed Vercel project configuration.
 * https://vercel.com/docs/project-configuration/vercel-ts
 *
 * Session A owns this file. B/C submit change requests via docs/ownership.md.
 */
import type { VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  buildCommand: "pnpm turbo run build --filter=@repurpose/web",
  installCommand: "pnpm install --frozen-lockfile",
  framework: "nextjs",
  regions: ["iad1"],
  crons: [
    // Session B owns the route handlers at these paths (option a per
    // accepted request b-vercel-crons: A ships schedules, B ships routes).
    // Crons only fire on prod; preview/CI are no-op.
    { path: "/api/cron/publication-reconcile", schedule: "*/5 * * * *" },
    { path: "/api/cron/connection-refresh",    schedule: "0 * * * *" },
    { path: "/api/cron/workflow-poll",         schedule: "*/10 * * * *" },
  ],
};

export default config;
