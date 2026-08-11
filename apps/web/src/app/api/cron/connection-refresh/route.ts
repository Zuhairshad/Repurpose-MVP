import { NextResponse } from "next/server";
import { makeError, type ApiResult } from "@repurpose/contracts";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * CP0 placeholder — returns `not_implemented` (HTTP 501). Real handler in CP1
 * refreshes provider access tokens ahead of expiry using `TokenVault`'s
 * `withRefreshLock` primitive.
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  const body: ApiResult<never> = {
    ok: false,
    error: makeError("not_implemented", "cron connection-refresh not implemented", {
      userMessage: "Connection refresh cron is not enabled yet.",
      retryable: false,
    }),
  };
  return NextResponse.json(body, { status: 501 });
}
