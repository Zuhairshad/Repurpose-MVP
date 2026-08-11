import assert from "node:assert/strict";
import { test } from "node:test";

import {
  sweepStaleRunningJobs,
  type JobWatchdogStore,
  type WatchdogJob,
} from "./watchdog";

const now = new Date("2026-08-11T12:00:00.000Z");

test("watchdog moves a stale running job to retrying with a ready retry", async () => {
  const transitions: Parameters<JobWatchdogStore["transition"]>[0][] = [];
  const store = fakeStore([job({ attempts: 1, maxAttempts: 5 })], transitions);
  const result = await sweepStaleRunningJobs({ store, now, graceMs: 60_000 });
  assert.deepEqual(result, {
    scanned: 1,
    stale: 1,
    retrying: 1,
    deadLetter: 0,
    raced: 0,
  });
  assert.equal(transitions[0]!.next, "retrying");
  assert.equal(transitions[0]!.attempts, 2);
  assert.equal(transitions[0]!.nextAttemptAt, now.toISOString());
});

test("watchdog dead-letters a stale final attempt", async () => {
  const transitions: Parameters<JobWatchdogStore["transition"]>[0][] = [];
  const store = fakeStore([job({ attempts: 4, maxAttempts: 5 })], transitions);
  const result = await sweepStaleRunningJobs({ store, now, graceMs: 60_000 });
  assert.equal(result.deadLetter, 1);
  assert.equal(transitions[0]!.next, "dead_letter");
  assert.equal(transitions[0]!.nextAttemptAt, null);
});

test("watchdog leaves a running job inside its grace window untouched", async () => {
  const transitions: Parameters<JobWatchdogStore["transition"]>[0][] = [];
  const store = fakeStore(
    [job({ updatedAt: "2026-08-11T11:59:30.000Z", nextAttemptAt: null })],
    transitions,
  );
  const result = await sweepStaleRunningJobs({ store, now, graceMs: 60_000 });
  assert.equal(result.stale, 0);
  assert.equal(transitions.length, 0);
});

test("watchdog counts a compare-and-set loss without overwriting the winner", async () => {
  const store: JobWatchdogStore = {
    async listRunning() {
      return [job({})];
    },
    async transition() {
      return false;
    },
  };
  const result = await sweepStaleRunningJobs({ store, now, graceMs: 60_000 });
  assert.equal(result.raced, 1);
  assert.equal(result.retrying, 0);
});

function job(overrides: Partial<WatchdogJob>): WatchdogJob {
  return {
    id: "job-1",
    state: "running",
    attempts: 0,
    maxAttempts: 5,
    nextAttemptAt: "2026-08-11T11:50:00.000Z",
    updatedAt: "2026-08-11T11:49:00.000Z",
    ...overrides,
  };
}

function fakeStore(
  rows: readonly WatchdogJob[],
  transitions: Parameters<JobWatchdogStore["transition"]>[0][],
): JobWatchdogStore {
  return {
    async listRunning() {
      return rows;
    },
    async transition(input) {
      transitions.push(input);
      return true;
    },
  };
}
