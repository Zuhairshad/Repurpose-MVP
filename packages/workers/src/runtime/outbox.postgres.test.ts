import { test } from "node:test";
import assert from "node:assert/strict";

import {
  drainOutbox,
  sweepExpiredOutbox,
  type DurableOutboxRecord,
  type DurableOutboxStore,
} from "./outbox.postgres";

const now = new Date("2027-02-03T04:05:00.000Z");

test("drainer forwards typed envelopes and marks acknowledged rows delivered", async () => {
  const store = fakeStore([row("outbox-1", "publication.dispatch", { publicationId: "pub-1" })]);
  const forwarded: string[] = [];

  const result = await drainOutbox({
    store,
    now,
    forward: async (request) => { forwarded.push(request.name); },
  });

  assert.deepEqual(result, { inspected: 1, delivered: 1, failed: 0 });
  assert.deepEqual(forwarded, ["publication.dispatch"]);
  assert.deepEqual(store.delivered, ["outbox-1"]);
  assert.equal(store.failures.length, 0);
});

test("forward failures remain pending and record only a redacted failure", async () => {
  const store = fakeStore([row("outbox-2", "workflow.trigger", {
    workflowId: "workflow-1",
    sourceContentId: "source-1",
  })]);

  const result = await drainOutbox({
    store,
    now,
    forward: async () => { throw new Error("signed-url?token=do-not-store"); },
  });

  assert.deepEqual(result, { inspected: 1, delivered: 0, failed: 1 });
  assert.equal(store.delivered.length, 0);
  assert.deepEqual(store.failures, [{ id: "outbox-2", attempts: 1 }]);
});

test("malformed or unsupported messages are not forwarded", async () => {
  const store = fakeStore([row("outbox-3", "publication.dispatch", {})]);
  let calls = 0;
  const result = await drainOutbox({
    store,
    now,
    forward: async () => { calls++; },
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { inspected: 1, delivered: 0, failed: 1 });
});

test("sweeper uses an exact seven-day cutoff by default", async () => {
  const store = fakeStore([]);
  await sweepExpiredOutbox(store, now);
  assert.equal(store.cutoff?.toISOString(), "2027-01-27T04:05:00.000Z");
});

interface FakeStore extends DurableOutboxStore {
  delivered: string[];
  failures: Array<{ id: string; attempts: number }>;
  cutoff: Date | null;
}

function fakeStore(rows: readonly DurableOutboxRecord[]): FakeStore {
  return {
    delivered: [],
    failures: [],
    cutoff: null,
    async peek() { return rows; },
    async markDelivered(id) { this.delivered.push(id); },
    async recordFailure(id, attempts) { this.failures.push({ id, attempts }); },
    async sweepOlderThan(cutoff) { this.cutoff = cutoff; return 0; },
  };
}

function row(
  id: string,
  topic: string,
  payload: Readonly<Record<string, unknown>>,
): DurableOutboxRecord {
  return {
    id,
    workspaceId: "00000000-0000-4000-8000-000000000001",
    topic,
    payload,
    availableAt: now.toISOString(),
    deliveredAt: null,
    attempts: 0,
    createdAt: now.toISOString(),
  };
}
