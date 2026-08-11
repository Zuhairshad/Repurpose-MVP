import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkspaceId, UserId } from "@repurpose/contracts";
import { makeAuditEvent, type AuditAction } from "./audit";

test("AuditAction union includes v1.2 additions", () => {
  const additions: AuditAction[] = [
    "publication.skipped",
    "publication.reconciled",
    "webhook.rejected",
  ];
  for (const a of additions) {
    const ev = makeAuditEvent({
      workspaceId: "w" as WorkspaceId,
      actorUserId: "u" as UserId,
      action: a,
      target: null,
      metadata: {},
    });
    assert.equal(ev.action, a);
    assert.ok(ev.occurredAt);
  }
});
