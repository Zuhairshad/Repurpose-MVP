import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeClock, systemClock } from "./clock";

test("systemClock produces a Date and epoch ms", () => {
  const d = systemClock.now();
  assert.ok(d instanceof Date);
  assert.equal(typeof systemClock.nowMs(), "number");
});

test("fake clock advances deterministically", () => {
  const c = createFakeClock(new Date("2026-01-01T00:00:00Z"));
  const before = c.nowMs();
  c.advance(5_000);
  assert.equal(c.nowMs() - before, 5_000);
});

test("fake clock sleep advances instead of blocking", async () => {
  const c = createFakeClock(0);
  await c.sleep(10_000);
  assert.equal(c.nowMs(), 10_000);
});
