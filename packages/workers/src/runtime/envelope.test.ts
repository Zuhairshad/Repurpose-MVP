import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkspaceId } from "@repurpose/contracts";
import { dispatchJob, parseJobRequest, type JobHandlerRegistry } from "./envelope";

const workspaceId = "ws-1" as WorkspaceId;

test("dispatchJob returns not_implemented when no handler is registered", async () => {
  const registry: JobHandlerRegistry = {};
  const result = await dispatchJob(registry, {
    name: "publication.dispatch",
    workspaceId,
    payload: { publicationId: "p1" },
    attempt: 0,
    idempotencyKey: "k",
  });
  assert.equal(result.outcome, "failed");
  assert.equal(result.error?.code, "not_implemented");
});

test("parseJobRequest validates route name and payload", () => {
  const parsed = parseJobRequest({
    workspaceId: "workspace-1",
    payload: { publicationId: "publication-1" },
    attempt: 0,
    idempotencyKey: "outbox-1",
  }, "publication.dispatch");
  assert.equal(parsed.name, "publication.dispatch");
  assert.throws(
    () => parseJobRequest({ ...parsed, payload: {} }, "publication.dispatch"),
    /publicationId/,
  );
  assert.throws(
    () => parseJobRequest({ ...parsed, name: "workflow.trigger" }, "publication.dispatch"),
    /does not match/,
  );
});

test("dispatchJob invokes the matching handler with typed payload", async () => {
  let seen = "";
  const registry: JobHandlerRegistry = {
    "publication.dispatch": async (req) => {
      seen = req.payload.publicationId;
      return { outcome: "succeeded" };
    },
  };
  const result = await dispatchJob(registry, {
    name: "publication.dispatch",
    workspaceId,
    payload: { publicationId: "abc" },
    attempt: 0,
    idempotencyKey: "k",
  });
  assert.equal(result.outcome, "succeeded");
  assert.equal(seen, "abc");
});

test("parseJobRequest accepts normalized webhook.process and rejects raw payload material", () => {
  const parsed = parseJobRequest({
    name: "webhook.process",
    workspaceId: "workspace-1",
    payload: {
      deliveryId: "delivery-1",
      provider: "tiktok",
      connectedAccountId: "account-1",
      eventKind: "publication.changed",
    },
    attempt: 0,
    idempotencyKey: "webhook-1",
  });
  assert.equal(parsed.name, "webhook.process");
  if (parsed.name === "webhook.process") {
    assert.deepEqual(parsed.payload, {
      deliveryId: "delivery-1",
      provider: "tiktok",
      connectedAccountId: "account-1",
      eventKind: "publication.changed",
    });
  }
  assert.throws(() =>
    parseJobRequest({
      name: "webhook.process",
      workspaceId: "workspace-1",
      payload: {
        deliveryId: "delivery-1",
        provider: "tiktok",
        connectedAccountId: "account-1",
        eventKind: "publication.changed",
        rawBody: "must-be-rejected",
      },
      attempt: 0,
      idempotencyKey: "webhook-raw",
    }),
  );
});
