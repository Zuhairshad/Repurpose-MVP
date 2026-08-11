import type { JobState } from "@repurpose/contracts";

import {
  isRecord,
  requireDatabaseData,
  type DatabaseClient,
} from "./postgres-client";
import { jobMachine } from "./state-machine";

export interface WatchdogJob {
  id: string;
  state: Extract<JobState, "running">;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string | null;
  updatedAt: string;
}

export interface JobWatchdogStore {
  listRunning(limit: number): Promise<readonly WatchdogJob[]>;
  transition(input: {
    job: WatchdogJob;
    next: Extract<JobState, "retrying" | "dead_letter">;
    attempts: number;
    nextAttemptAt: string | null;
    at: string;
  }): Promise<boolean>;
}

export interface WatchdogSweepResult {
  scanned: number;
  stale: number;
  retrying: number;
  deadLetter: number;
  raced: number;
}

export function createPostgresJobWatchdogStore(
  database: DatabaseClient,
): JobWatchdogStore {
  return {
    async listRunning(limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        throw new Error("watchdog limit must be between 1 and 500");
      }
      const result = await database
        .from("jobs")
        .select("id,state,attempts,max_attempts,next_attempt_at,updated_at")
        .eq("state", "running")
        .order("updated_at", { ascending: true })
        .limit(limit);
      const data = requireDatabaseData(result, "jobs.watchdog.listRunning");
      if (!Array.isArray(data)) throw new Error("watchdog job scan returned non-array");
      return data.map(mapWatchdogJob);
    },

    async transition(input) {
      jobMachine.transition(input.job.state, input.next);
      const result = await database
        .from("jobs")
        .update({
          state: input.next,
          attempts: input.attempts,
          next_attempt_at: input.nextAttemptAt,
          last_error: {
            code: "watchdog_timeout",
            retryable: input.next === "retrying",
            at: input.at,
          },
          updated_at: input.at,
        })
        .eq("id", input.job.id)
        .eq("state", "running")
        .eq("updated_at", input.job.updatedAt)
        .select("id")
        .maybeSingle();
      const data = requireDatabaseData(result, "jobs.watchdog.transition");
      return data !== null;
    },
  };
}

export async function sweepStaleRunningJobs(input: {
  store: JobWatchdogStore;
  now?: Date;
  graceMs?: number;
  limit?: number;
}): Promise<WatchdogSweepResult> {
  const now = input.now ?? new Date();
  const graceMs = input.graceMs ?? 5 * 60_000;
  const limit = input.limit ?? 100;
  if (!Number.isFinite(graceMs) || graceMs < 1_000) {
    throw new Error("watchdog grace must be at least one second");
  }
  const rows = await input.store.listRunning(limit);
  const result: WatchdogSweepResult = {
    scanned: rows.length,
    stale: 0,
    retrying: 0,
    deadLetter: 0,
    raced: 0,
  };

  for (const job of rows) {
    const deadlineBase = Date.parse(job.nextAttemptAt ?? job.updatedAt);
    if (!Number.isFinite(deadlineBase)) throw new Error("watchdog job timestamp is invalid");
    if (now.getTime() <= deadlineBase + graceMs) continue;
    result.stale++;
    const attempts = job.attempts + 1;
    const next = attempts >= job.maxAttempts ? "dead_letter" : "retrying";
    const transitioned = await input.store.transition({
      job,
      next,
      attempts,
      nextAttemptAt: next === "retrying" ? now.toISOString() : null,
      at: now.toISOString(),
    });
    if (!transitioned) {
      result.raced++;
    } else if (next === "retrying") {
      result.retrying++;
    } else {
      result.deadLetter++;
    }
  }
  return result;
}

function mapWatchdogJob(value: unknown): WatchdogJob {
  if (!isRecord(value)) throw new Error("watchdog job row must be an object");
  if (value.state !== "running") throw new Error("watchdog row must be running");
  return {
    id: requiredString(value.id, "job.id"),
    state: "running",
    attempts: requiredInteger(value.attempts, "job.attempts"),
    maxAttempts: requiredPositiveInteger(value.max_attempts, "job.max_attempts"),
    nextAttemptAt: optionalString(value.next_attempt_at, "job.next_attempt_at"),
    updatedAt: requiredString(value.updated_at, "job.updated_at"),
  };
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label} is required`);
  return value;
}

function optionalString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error(`${label} must be a string or null`);
  return value;
}

function requiredInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

function requiredPositiveInteger(value: unknown, label: string): number {
  const parsed = requiredInteger(value, label);
  if (parsed < 1) throw new Error(`${label} must be positive`);
  return parsed;
}
