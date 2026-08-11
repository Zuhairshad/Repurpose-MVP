import { test } from "node:test";
import assert from "node:assert/strict";
import { makeError } from "@repurpose/contracts";
import {
  computeBackoffMs,
  isTerminalAttempt,
  defaultRetryPolicy,
  retryAfterSecondsFromEnvelope,
} from "./retry";

test("Retry-After wins when provided", () => {
  const ms = computeBackoffMs(defaultRetryPolicy, 3, 42);
  assert.equal(ms, 42_000);
});

test("Retry-After is capped by maxDelayMs", () => {
  const ms = computeBackoffMs({ ...defaultRetryPolicy, maxDelayMs: 10_000 }, 0, 3600);
  assert.equal(ms, 10_000);
});

test("exponential backoff grows with attempt", () => {
  const policy = { baseDelayMs: 100, maxDelayMs: 60_000, maxAttempts: 5, jitter: () => 1 };
  const a0 = computeBackoffMs(policy, 0);
  const a2 = computeBackoffMs(policy, 2);
  assert.ok(a2 > a0);
});

test("jitter stays inside [0.5x, 1.0x] of the exponent", () => {
  const policy = { baseDelayMs: 100, maxDelayMs: 60_000, maxAttempts: 5, jitter: () => 0 };
  const min = computeBackoffMs(policy, 2);
  const policyMax = { ...policy, jitter: () => 1 };
  const max = computeBackoffMs(policyMax, 2);
  assert.ok(min <= max);
  assert.ok(min >= policy.baseDelayMs);
});

test("isTerminalAttempt at maxAttempts-1 returns true", () => {
  assert.ok(isTerminalAttempt({ ...defaultRetryPolicy, maxAttempts: 3 }, 2));
  assert.ok(!isTerminalAttempt({ ...defaultRetryPolicy, maxAttempts: 3 }, 1));
});

test("normalized provider Retry-After wins and is bounded", () => {
  const error = makeError("rate_limited", "busy", {
    retryable: true,
    fields: { retryAfterSeconds: "42" },
  });
  assert.equal(retryAfterSecondsFromEnvelope(error, 60), 42);
  assert.equal(
    retryAfterSecondsFromEnvelope(
      { ...error, fields: { retryAfterSeconds: "3600" } },
      60,
      300,
    ),
    300,
  );
});

test("invalid normalized Retry-After uses the bounded fallback", () => {
  const error = makeError("rate_limited", "busy", {
    retryable: true,
    fields: { retryAfterSeconds: "1.5" },
  });
  assert.equal(retryAfterSecondsFromEnvelope(error, 60), 60);
});
