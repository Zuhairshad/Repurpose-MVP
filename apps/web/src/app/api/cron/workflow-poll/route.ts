import { NextResponse } from "next/server";
import { makeError, type ApiResult } from "@repurpose/contracts";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * CP0 placeholder — returns `not_implemented` (HTTP 501). Real handler in CP3
 * polls TikTok source connections (webhooks not always reliable) and gap-fills
 * for Meta using `ingest_cursors` (migration 0005).
 */
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  const body: ApiResult<never> = {
    ok: false,
    error: makeError("not_implemented", "cron workflow-poll not implemented", {
      userMessage: "Workflow poll cron is not enabled yet.",
      retryable: false,
    }),
  };
  return NextResponse.json(body, { status: 501 });
}
