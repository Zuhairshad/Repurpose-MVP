import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionIdentity, UserId, WorkspaceId } from "@repurpose/contracts";
import { requireIdentity, requireRole, AuthError } from "./guards";

const identity: SessionIdentity = {
  userId: "user-1" as UserId,
  email: "u@example.com",
  workspaceId: "ws-1" as WorkspaceId,
  role: "editor",
};

test("requireIdentity returns identity when present", () => {
  assert.equal(requireIdentity(identity), identity);
});

test("requireIdentity throws AuthError.unauthorized when null", () => {
  assert.throws(
    () => requireIdentity(null),
    (err: unknown) =>
      err instanceof AuthError && err.envelope.code === "unauthorized",
  );
});

test("requireRole passes when role meets minimum", () => {
  assert.equal(requireRole(identity, "viewer"), identity);
  assert.equal(requireRole(identity, "editor"), identity);
});

test("requireRole throws AuthError.forbidden when role too low", () => {
  assert.throws(
    () => requireRole(identity, "owner"),
    (err: unknown) =>
      err instanceof AuthError && err.envelope.code === "forbidden",
  );
});
