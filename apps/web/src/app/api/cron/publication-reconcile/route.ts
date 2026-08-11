import { NextResponse, type NextRequest } from "next/server";
import { makeError, type ApiResult } from "@repurpose/contracts";
import {
  asDatabaseClient,
  createPostgresOutboxStore,
  createPostgresJobWatchdogStore,
  drainOutbox,
  requireDatabaseData,
  sweepExpiredOutbox,
  sweepStaleRunningJobs,
} from "@repurpose/workers";

import { serviceClient } from "@/lib/supabase";
import { createInternalJobForwarder, hasValidCronCredential } from "../_runtime";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * Enqueues status-only reconciliation jobs, drains ready outbox messages, and
 * applies the seven-day outbox TTL. All operations are service-role and the
 * route fails closed unless Vercel's CRON_SECRET bearer credential matches.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!hasValidCronCredential(req)) return unauthorized();

  try {
    const database = asDatabaseClient(serviceClient());
    const now = new Date();
    const publicationResult = await database
      .from("publications")
      .select("id,workspace_id,attempts")
      .in("state", ["uploading", "processing", "scheduled"])
      .order("updated_at", { ascending: true })
      .limit(100);
    const publicationData = requireDatabaseData(
      publicationResult,
      "publication reconciliation scan",
    );
    if (!Array.isArray(publicationData)) throw new Error("publication scan returned non-array");

    const pendingResult = await database
      .from("outbox")
      .select("payload")
      .eq("topic", "publication.reconcile")
      .is("delivered_at", null)
      .limit(500);
    const pendingData = requireDatabaseData(pendingResult, "pending reconciliation scan");
    if (!Array.isArray(pendingData)) throw new Error("pending reconciliation scan returned non-array");
    const pendingPublicationIds = new Set<string>();
    for (const value of pendingData) {
      if (!isRecord(value) || !isRecord(value.payload)) continue;
      if (typeof value.payload.publicationId === "string") {
        pendingPublicationIds.add(value.payload.publicationId);
      }
    }

    let enqueued = 0;
    for (const value of publicationData) {
      if (!isRecord(value)) throw new Error("publication scan row malformed");
      const publicationId = requiredString(value.id);
      if (pendingPublicationIds.has(publicationId)) continue;
      const workspaceId = requiredString(value.workspace_id);
      const attempt = requiredInteger(value.attempts);
      const insert = await database.from("outbox").insert({
        workspace_id: workspaceId,
        topic: "publication.reconcile",
        payload: { publicationId, attempt },
        available_at: now.toISOString(),
      });
      requireDatabaseData(insert, "publication reconciliation enqueue");
      pendingPublicationIds.add(publicationId);
      enqueued++;
    }

    const store = createPostgresOutboxStore(database);
    const drained = await drainOutbox({
      store,
      forward: createInternalJobForwarder(),
      batchSize: 5,
      now,
    });
    const swept = await sweepExpiredOutbox(store, now);
    const watchdog = await sweepStaleRunningJobs({
      store: createPostgresJobWatchdogStore(database),
      now,
    });
    const body: ApiResult<{
      enqueued: number;
      drained: typeof drained;
      swept: number;
      watchdog: typeof watchdog;
    }> = { ok: true, data: { enqueued, drained, swept, watchdog } };
    return NextResponse.json(body);
  } catch {
    const body: ApiResult<never> = {
      ok: false,
      error: makeError("internal_error", "publication reconciliation failed", {
        userMessage: "Publication reconciliation is temporarily unavailable.",
        retryable: true,
      }),
    };
    return NextResponse.json(body, { status: 503 });
  }
}

function unauthorized(): NextResponse {
  const body: ApiResult<never> = {
    ok: false,
    error: makeError("unauthorized", "unauthorized"),
  };
  return NextResponse.json(body, { status: 401 });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || !value) throw new Error("expected string");
  return value;
}

function requiredInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error("expected non-negative integer");
  }
  return value;
}
