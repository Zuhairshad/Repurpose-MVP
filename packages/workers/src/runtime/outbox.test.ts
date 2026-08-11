import { test } from "node:test";
import assert from "node:assert/strict";
import { createInMemoryOutbox } from "./outbox";

test("enqueue then peek returns the record", async () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const outbox = createInMemoryOutbox(() => now);
  await outbox.enqueue({
    workspaceId: "ws-1",
    topic: "publication.dispatch",
    payload: { publicationId: "p1" },
  });
  const ready = await outbox.peek(10);
  assert.equal(ready.length, 1);
  assert.equal(ready[0]?.topic, "publication.dispatch");
});

test("markDelivered removes from peek results", async () => {
  const outbox = createInMemoryOutbox();
  const record = await outbox.enqueue({
    workspaceId: "ws-1",
    topic: "t",
    payload: {},
  });
  await outbox.markDelivered(record.id);
  const ready = await outbox.peek(10);
  assert.equal(ready.length, 0);
});

test("peek respects availableAt (delayed rows are hidden)", async () => {
  let t = new Date("2026-01-01T00:00:00Z").getTime();
  const outbox = createInMemoryOutbox(() => new Date(t));
  await outbox.enqueue({
    workspaceId: "ws-1",
    topic: "delayed",
    payload: {},
    availableAt: new Date(t + 60_000),
  });
  assert.equal((await outbox.peek(10)).length, 0);
  t += 61_000;
  assert.equal((await outbox.peek(10)).length, 1);
});

test("peek orders by availableAt ascending", async () => {
  const t0 = new Date("2026-01-01T00:00:00Z").getTime();
  const outbox = createInMemoryOutbox(() => new Date(t0 + 120_000));
  await outbox.enqueue({
    workspaceId: "ws-1",
    topic: "later",
    payload: {},
    availableAt: new Date(t0 + 60_000),
  });
  await outbox.enqueue({
    workspaceId: "ws-1",
    topic: "earlier",
    payload: {},
    availableAt: new Date(t0),
  });
  const ready = await outbox.peek(10);
  assert.equal(ready[0]?.topic, "earlier");
  assert.equal(ready[1]?.topic, "later");
});
