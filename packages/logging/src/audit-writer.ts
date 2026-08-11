import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuditEvent } from "./audit";

export class AuditWriteError extends Error {
  constructor(message: string) {
    super(`audit_events write failed: ${message}`);
    this.name = "AuditWriteError";
  }
}

/**
 * Append one row to `audit_events`. Requires a service-role Supabase client:
 * `audit_events` has `update`/`delete` revoked from anon/authenticated by RLS,
 * so callers outside the service role cannot mutate history.
 *
 * Fire-and-forget from a callsite is fine — wrap in `.catch(logger.error)`
 * so a transient write failure does not fail the surrounding request.
 */
export async function writeAuditEvent(
  service: SupabaseClient,
  event: AuditEvent,
): Promise<void> {
  const { error } = await service.from("audit_events").insert({
    workspace_id: event.workspaceId,
    actor_user_id: event.actorUserId,
    action: event.action,
    target: event.target,
    metadata: event.metadata,
    occurred_at: event.occurredAt,
  });
  if (error) throw new AuditWriteError(error.message);
}
