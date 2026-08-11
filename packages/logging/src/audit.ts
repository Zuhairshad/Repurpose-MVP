import type { UserId, WorkspaceId } from "@repurpose/contracts";

export type AuditAction =
  | "workspace.created"
  | "workspace.member.invited"
  | "workspace.member.role_changed"
  | "connection.linked"
  | "connection.revoked"
  | "workflow.created"
  | "workflow.updated"
  | "workflow.deleted"
  | "publication.enqueued"
  | "publication.cancelled"
  | "publication.skipped"
  | "publication.reconciled"
  | "webhook.rejected"
  | "admin.publish_mode_changed"
  | "admin.impersonation_started"
  | "admin.impersonation_ended";

export interface AuditEvent {
  workspaceId: WorkspaceId;
  actorUserId: UserId | null;
  action: AuditAction;
  target: string | null;
  metadata: Readonly<Record<string, unknown>>;
  occurredAt: string;
}

export function makeAuditEvent(
  init: Omit<AuditEvent, "occurredAt"> & { occurredAt?: string },
): AuditEvent {
  return {
    ...init,
    occurredAt: init.occurredAt ?? new Date().toISOString(),
  };
}
