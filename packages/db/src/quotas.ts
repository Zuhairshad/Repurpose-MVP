import type { SupabaseClient } from "@supabase/supabase-js";
import { makeError, type WorkspaceId } from "@repurpose/contracts";

export interface QuotaSnapshot {
  workspaceId: WorkspaceId;
  plan: string;
  limit: number;
  used: number;
  periodStart: string;
  remaining: number;
}

export class QuotaExceededError extends Error {
  readonly envelope: ReturnType<typeof makeError>;
  constructor(snapshot: QuotaSnapshot) {
    const envelope = makeError(
      "quota_exceeded",
      `Workspace ${snapshot.workspaceId} exhausted publications quota (${snapshot.used}/${snapshot.limit})`,
      {
        userMessage:
          "You have used your monthly publications quota. Upgrade or wait for the next billing period.",
        retryable: false,
      },
    );
    super(envelope.message);
    this.name = "QuotaExceededError";
    this.envelope = envelope;
  }
}

interface Row {
  workspace_id: string;
  plan: string;
  monthly_publications_limit: number;
  monthly_publications_used: number;
  period_start: string;
}

function toSnapshot(row: Row): QuotaSnapshot {
  return {
    workspaceId: row.workspace_id as WorkspaceId,
    plan: row.plan,
    limit: row.monthly_publications_limit,
    used: row.monthly_publications_used,
    periodStart: row.period_start,
    remaining: Math.max(0, row.monthly_publications_limit - row.monthly_publications_used),
  };
}

/**
 * Read the workspace's current quota, creating a default row on first read
 * so B's workers can rely on the row existing. Service-role only: RLS blocks
 * writes from anon/authenticated.
 */
export async function checkQuota(
  service: SupabaseClient,
  workspaceId: WorkspaceId,
): Promise<QuotaSnapshot> {
  const existing = await service
    .from("workspace_quotas")
    .select("workspace_id, plan, monthly_publications_limit, monthly_publications_used, period_start")
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (existing.error) {
    throw new Error(`checkQuota select failed: ${existing.error.message}`);
  }
  if (existing.data) return toSnapshot(existing.data as Row);

  const inserted = await service
    .from("workspace_quotas")
    .insert({ workspace_id: workspaceId })
    .select("workspace_id, plan, monthly_publications_limit, monthly_publications_used, period_start")
    .single();

  if (inserted.error || !inserted.data) {
    throw new Error(
      `checkQuota bootstrap insert failed: ${inserted.error?.message ?? "no row"}`,
    );
  }
  return toSnapshot(inserted.data as Row);
}

/**
 * Throws QuotaExceededError if the workspace is at or over its monthly limit.
 * B's worker should call this before scheduling a publish; the ErrorEnvelope
 * inside the error carries code=quota_exceeded which withApi maps to HTTP 403.
 */
export async function assertQuota(
  service: SupabaseClient,
  workspaceId: WorkspaceId,
): Promise<QuotaSnapshot> {
  const snapshot = await checkQuota(service, workspaceId);
  if (snapshot.remaining <= 0) throw new QuotaExceededError(snapshot);
  return snapshot;
}

/**
 * Atomically bump `monthly_publications_used` by `delta` (default 1).
 * Callers should invoke after a successful publish; failures should not
 * consume quota.
 */
export async function incrementQuota(
  service: SupabaseClient,
  workspaceId: WorkspaceId,
  delta = 1,
): Promise<void> {
  const current = await checkQuota(service, workspaceId);
  const { error } = await service
    .from("workspace_quotas")
    .update({ monthly_publications_used: current.used + delta })
    .eq("workspace_id", workspaceId);
  if (error) throw new Error(`incrementQuota update failed: ${error.message}`);
}
