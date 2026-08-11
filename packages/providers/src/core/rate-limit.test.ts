import { test } from "node:test";
import assert from "node:assert/strict";
import { createTokenBucket } from "./rate-limit";

function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

test("bucket allows up to capacity, then denies", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 3, refillPerSecond: 1, now: clock.now });
  assert.ok(b.tryConsume());
  assert.ok(b.tryConsume());
  assert.ok(b.tryConsume());
  assert.ok(!b.tryConsume());
});

test("bucket refills over time", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 2, refillPerSecond: 2, now: clock.now });
  b.tryConsume();
  b.tryConsume();
  assert.ok(!b.tryConsume());
  clock.advance(500);
  assert.ok(b.tryConsume());
});

test("waitTimeMs returns 0 when tokens available", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 1, refillPerSecond: 1, now: clock.now });
  assert.equal(b.waitTimeMs(), 0);
});

test("waitTimeMs returns bounded value when empty", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 1, refillPerSecond: 2, now: clock.now });
  b.tryConsume();
  assert.equal(b.waitTimeMs(), 500);
});
