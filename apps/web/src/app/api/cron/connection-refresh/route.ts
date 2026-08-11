import { NextResponse, type NextRequest } from "next/server";
import { makeError, type ApiResult } from "@repurpose/contracts";

import { hasValidCronCredential } from "../_runtime";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * Authenticated CP0 placeholder — returns `not_implemented` (HTTP 501). Real handler in CP1
 * refreshes provider access tokens ahead of expiry using `TokenVault`'s
 * `withRefreshLock` primitive.
 */
export const dynamic = "force-dynamic";

export function GET(req: NextRequest): NextResponse {
  if (!hasValidCronCredential(req)) {
    const body: ApiResult<never> = {
      ok: false,
      error: makeError("unauthorized", "unauthorized"),
    };
    return NextResponse.json(body, { status: 401 });
  }

  const body: ApiResult<never> = {
    ok: false,
    error: makeError("not_implemented", "cron connection-refresh not implemented", {
      userMessage: "Connection refresh cron is not enabled yet.",
      retryable: false,
    }),
  };
  return NextResponse.json(body, { status: 501 });
}
