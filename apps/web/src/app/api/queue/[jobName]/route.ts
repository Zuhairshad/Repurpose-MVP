import { NextResponse, type NextRequest } from "next/server";
import { makeError } from "@repurpose/contracts";
import { dispatchJob, type AnyJobRequest } from "@repurpose/workers";

/**
 * POST /api/queue/:jobName
 *
 * Vercel Queue consumer switchboard. Real handler wiring (Postgres repos,
 * asset URL signer) arrives with the migration-0002 response + storage facade
 * request. Until then this route only recognizes the envelope shape and
 * responds `501 not_implemented` — it will never accidentally publish because
 * no publication handler is registered.
 */
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ jobName: string }> },
): Promise<NextResponse> {
  const { jobName } = await ctx.params;
  let envelope: AnyJobRequest;
  try {
    const raw = await req.json();
    envelope = normalize(raw, jobName);
  } catch {
    return NextResponse.json(
      { ok: false, error: makeError("validation_failed", "invalid job envelope") },
      { status: 400 },
    );
  }

  const result = await dispatchJob({}, envelope);
  if (result.outcome === "failed" && result.error?.code === "not_implemented") {
    return NextResponse.json(
      {
        ok: false,
        error: makeError("not_implemented", result.error.message, {
          userMessage: "Queue handler is not enabled in this build.",
        }),
      },
      { status: 501 },
    );
  }
  const status = result.outcome === "succeeded" ? 200 : 202;
  return NextResponse.json({ ok: true, data: result }, { status });
}

function normalize(raw: unknown, jobName: string): AnyJobRequest {
  const r = raw as Partial<AnyJobRequest> & { name?: string };
  if (!r || typeof r !== "object") throw new Error("not an object");
  if (r.name && r.name !== jobName) {
    throw new Error(`envelope name ${r.name} != path ${jobName}`);
  }
  return { ...(r as object), name: jobName } as AnyJobRequest;
}
