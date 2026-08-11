import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectedAccountId, WorkspaceId } from "@repurpose/contracts";

import {
  createInMemoryWebhookDeliveryStore,
  type WebhookTarget,
} from "../runtime/webhook-deliveries";
import { makeWebhookProcessHandler } from "./webhook.process";

const workspaceId = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const connectedAccountId = "00000000-0000-0000-0000-000000000010" as ConnectedAccountId;
const hash = `sha256:${"a".repeat(64)}`;

test("duplicate verified delivery creates one process request and stores hashes only", async () => {
  const store = createInMemoryWebhookDeliveryStore(
    () => new Date("2026-08-11T12:00:00.000Z"),
  );
  const target: WebhookTarget = {
    workspaceId,
    connectedAccountId,
    eventKind: "source.changed",
  };
  const input = {
    provider: "instagram" as const,
    providerDeliveryId: "provider-delivery",
    dedupeKey: "instagram:id:provider-delivery",
    headersHash: hash,
    payloadHash: hash,
    targets: [target, target],
  };
  const first = await store.recordVerified(input);
  const replay = await store.recordVerified(input);

  assert.equal(first.inserted, true);
  assert.deepEqual(replay, { deliveryId: first.deliveryId, inserted: false });
  assert.equal(store.processRequests.length, 1);
  const delivery = store.deliveries.get(first.deliveryId);
  assert.deepEqual(
    delivery && { headersHash: delivery.headersHash, payloadHash: delivery.payloadHash },
    { headersHash: hash, payloadHash: hash },
  );
  assert.doesNotMatch(JSON.stringify(delivery), /provider-signature|raw-body/);
});

test("webhook process atomically enqueues one idempotent source follow-up", async () => {
  const store = createInMemoryWebhookDeliveryStore(
    () => new Date("2026-08-11T12:00:00.000Z"),
  );
  const recorded = await store.recordVerified({
    provider: "tiktok",
    providerDeliveryId: "delivery",
    dedupeKey: "tiktok:body:digest",
    headersHash: hash,
    payloadHash: hash,
    targets: [{ workspaceId, connectedAccountId, eventKind: "publication.changed" }],
  });
  const request = store.processRequests[0]!;
  const handler = makeWebhookProcessHandler(store);

  assert.deepEqual(await handler(request), { outcome: "succeeded" });
  assert.deepEqual(await handler(request), { outcome: "succeeded" });
  assert.equal(store.followUps.length, 1);
  assert.equal(store.followUps[0]!.topic, "source.ingest");
  assert.deepEqual(store.followUps[0]!.payload, { connectedAccountId, cursor: null });
  assert.notEqual(store.deliveries.get(recorded.deliveryId)?.processedAt, null);
});

test("connection webhook schedules credential refresh", async () => {
  const store = createInMemoryWebhookDeliveryStore();
  await store.recordVerified({
    provider: "facebook",
    providerDeliveryId: "delivery",
    dedupeKey: "facebook:id:delivery",
    headersHash: hash,
    payloadHash: hash,
    targets: [{ workspaceId, connectedAccountId, eventKind: "connection.changed" }],
  });
  const result = await makeWebhookProcessHandler(store)(store.processRequests[0]!);
  assert.equal(result.outcome, "succeeded");
  assert.equal(store.followUps[0]!.topic, "connection.refresh");
});

test("binding mismatch fails without enqueue", async () => {
  const store = createInMemoryWebhookDeliveryStore();
  await store.recordVerified({
    provider: "instagram",
    providerDeliveryId: "delivery",
    dedupeKey: "instagram:id:delivery",
    headersHash: hash,
    payloadHash: hash,
    targets: [{ workspaceId, connectedAccountId, eventKind: "source.changed" }],
  });
  const request = store.processRequests[0]!;
  const result = await makeWebhookProcessHandler(store)({
    ...request,
    payload: { ...request.payload, provider: "facebook" },
  });
  assert.equal(result.outcome, "failed");
  assert.equal(store.followUps.length, 0);
});

test("verified no-target delivery is marked processed without a job", async () => {
  const store = createInMemoryWebhookDeliveryStore();
  const recorded = await store.recordVerified({
    provider: "tiktok",
    providerDeliveryId: "unmatched",
    dedupeKey: "tiktok:body:unmatched",
    headersHash: hash,
    payloadHash: hash,
    targets: [],
  });
  assert.equal(store.processRequests.length, 0);
  assert.notEqual(store.deliveries.get(recorded.deliveryId)?.processedAt, null);
});
