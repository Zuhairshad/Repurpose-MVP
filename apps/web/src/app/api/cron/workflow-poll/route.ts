import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { makeError, type ApiResult, type WorkflowId } from "@repurpose/contracts";
import {
  asDatabaseClient,
  createPostgresJobDependencies,
  createPostgresOutboxStore,
  drainOutbox,
  nextRunAt,
  requireDatabaseData,
} from "@repurpose/workers";

import { serviceClient } from "@/lib/supabase";
import { createInternalJobForwarder, hasValidCronCredential } from "../_runtime";

/**
 * Vercel Cron entry (schedule declared in `vercel.ts` by Session A).
 *
 * Evaluates active one-time/recurring workflow schedules in their own IANA
 * timezone, claims due occurrences through migration 0006, then drains the
 * resulting workflow.trigger outbox messages.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!hasValidCronCredential(req)) return unauthorized();

  try {
    const client = serviceClient();
    const database = asDatabaseClient(client);
    const dependencies = createPostgresJobDependencies({
      database,
      providers: {},
      signer: {
        async signAssetUrl() {
          throw new Error("asset signing is not available to the scheduler");
        },
      },
    });
    const now = new Date();
    const workflowResult = await database
      .from("workflows")
      .select("id")
      .eq("enabled", true)
      .order("updated_at", { ascending: true })
      .limit(100);
    const workflowData = requireDatabaseData(workflowResult, "workflow schedule scan");
    if (!Array.isArray(workflowData)) throw new Error("workflow scan returned non-array");

    let due = 0;
    let enqueued = 0;
    let skipped = 0;
    for (const value of workflowData) {
      if (!isRecord(value) || typeof value.id !== "string") {
        throw new Error("workflow scan row malformed");
      }
      const workflow = await dependencies.workflows.get(value.id as WorkflowId);
      if (!workflow || workflow.schedule.kind === "immediate") continue;

      const timezone = workflow.schedule.timezone;
      const from = workflow.schedule.kind === "at"
        ? new Date(0)
        : new Date(now.getTime() - 11 * 60_000);
      const scheduledFor = nextRunAt(workflow.schedule, from, timezone);
      if (!scheduledFor || scheduledFor.getTime() > now.getTime()) continue;
      due++;

      if (workflow.source.kind !== "connected_account") {
        // The v1.2 manual-upload binding has no sourceContentId. Guessing the
        // latest workspace upload could route the wrong content.
        skipped++;
        continue;
      }

      const sourceResult = await database
        .from("source_contents")
        .select("id")
        .eq("workspace_id", workflow.workspaceId)
        .eq("origin_connected_account_id", workflow.source.connectedAccountId)
        .lte("ingested_at", scheduledFor.toISOString())
        .order("ingested_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const sourceData = requireDatabaseData(sourceResult, "scheduled workflow source lookup");
      if (!isRecord(sourceData) || typeof sourceData.id !== "string") {
        skipped++;
        continue;
      }

      const triggerKey = createHash("sha256")
        .update(`${workflow.id}|${sourceData.id}|${scheduledFor.toISOString()}`)
        .digest("hex");
      const enqueueResult = await database.rpc("enqueue_scheduled_workflow_trigger", {
        p_workspace_id: workflow.workspaceId,
        p_workflow_id: workflow.id,
        p_source_content_id: sourceData.id,
        p_scheduled_for: scheduledFor.toISOString(),
        p_idempotency_key: triggerKey,
      });
      requireDatabaseData(enqueueResult, "scheduled workflow enqueue");
      enqueued++;
    }

    const drained = await drainOutbox({
      store: createPostgresOutboxStore(database),
      forward: createInternalJobForwarder(),
      batchSize: 5,
      now,
    });
    const body: ApiResult<{
      due: number;
      enqueued: number;
      skipped: number;
      drained: typeof drained;
    }> = { ok: true, data: { due, enqueued, skipped, drained } };
    return NextResponse.json(body);
  } catch {
    const body: ApiResult<never> = {
      ok: false,
      error: makeError("internal_error", "workflow polling failed", {
        userMessage: "Scheduled workflow polling is temporarily unavailable.",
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
