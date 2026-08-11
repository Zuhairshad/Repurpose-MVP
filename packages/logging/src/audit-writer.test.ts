import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserId, WorkspaceId } from "@repurpose/contracts";
import { makeAuditEvent } from "./audit";
import { writeAuditEvent, AuditWriteError } from "./audit-writer";

function stubService(behaviour: { error?: { message: string } } = {}): {
  client: SupabaseClient;
  calls: Array<{ table: string; row: Record<string, unknown> }>;
} {
  const calls: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client = {
    from(table: string) {
      return {
        async insert(row: Record<string, unknown>) {
          calls.push({ table, row });
          return { data: null, error: behaviour.error ?? null };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

test("inserts an audit row with mapped snake_case columns", async () => {
  const { client, calls } = stubService();
  const event = makeAuditEvent({
    workspaceId: "ws-1" as WorkspaceId,
    actorUserId: "u-1" as UserId,
    action: "admin.publish_mode_changed",
    target: "publish_mode",
    metadata: { from: "disabled", to: "sandbox" },
    occurredAt: "2026-08-11T00:00:00.000Z",
  });

  await writeAuditEvent(client, event);

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.table, "audit_events");
  assert.deepEqual(calls[0]?.row, {
    workspace_id: "ws-1",
    actor_user_id: "u-1",
    action: "admin.publish_mode_changed",
    target: "publish_mode",
    metadata: { from: "disabled", to: "sandbox" },
    occurred_at: "2026-08-11T00:00:00.000Z",
  });
});

test("nullable actor and target pass through", async () => {
  const { client, calls } = stubService();
  const event = makeAuditEvent({
    workspaceId: "ws-1" as WorkspaceId,
    actorUserId: null,
    action: "workspace.created",
    target: null,
    metadata: {},
  });

  await writeAuditEvent(client, event);
  assert.equal(calls[0]?.row.actor_user_id, null);
  assert.equal(calls[0]?.row.target, null);
});

test("throws AuditWriteError on DB error", async () => {
  const { client } = stubService({ error: { message: "permission denied" } });
  const event = makeAuditEvent({
    workspaceId: "ws-1" as WorkspaceId,
    actorUserId: null,
    action: "workspace.created",
    target: null,
    metadata: {},
  });

  await assert.rejects(writeAuditEvent(client, event), AuditWriteError);
});
