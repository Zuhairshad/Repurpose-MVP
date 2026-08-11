import { NextResponse } from "next/server";
import { makeError, type ApiResult } from "@repurpose/contracts";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * CP0 placeholder — returns `not_implemented` (HTTP 501). The real handler
 * arrives in CP3 (workflow/scheduler) to sweep `processing`/`scheduled`
 * publications and reconcile against provider status before marking failed.
 *
 * Bypasses `withApi` because the shared `toEnvelope` in `apps/web/src/lib`
 * does not (yet) recognize `not_implemented` — that lib is Session A owned.
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  const body: ApiResult<never> = {
    ok: false,
    error: makeError("not_implemented", "cron publication-reconcile not implemented", {
      userMessage: "Reconciliation cron is not enabled yet.",
      retryable: false,
    }),
  };
  return NextResponse.json(body, { status: 501 });
}
