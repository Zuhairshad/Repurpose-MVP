import { parseJobRequest, type AnyJobRequest } from "./envelope";
import type { OutboxRecord } from "./outbox";
import {
  isRecord,
  requireDatabaseData,
  type DatabaseClient,
} from "./postgres-client";

export interface DurableOutboxRecord extends OutboxRecord {
  attempts: number;
}

export interface DurableOutboxStore {
  peek(limit: number, now?: Date): Promise<readonly DurableOutboxRecord[]>;
  markDelivered(id: string, at?: Date): Promise<void>;
  recordFailure(id: string, attempts: number, at?: Date): Promise<void>;
  sweepOlderThan(cutoff: Date): Promise<number>;
}

export interface DrainOutboxResult {
  inspected: number;
  delivered: number;
  failed: number;
}

export type JobForwarder = (request: AnyJobRequest) => Promise<void>;

export function createPostgresOutboxStore(
  database: DatabaseClient,
): DurableOutboxStore {
  return {
    async peek(limit, now = new Date()) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        throw new Error("outbox peek limit must be between 1 and 500");
      }
      const result = await database
        .from("outbox")
        .select("*")
        .is("delivered_at", null)
        .lte("available_at", now.toISOString())
        .order("available_at", { ascending: true })
        .limit(limit);
      const data = requireDatabaseData(result, "outbox.peek");
      if (!Array.isArray(data)) throw new Error("outbox.peek returned a non-array result");
      return data.map(mapOutboxRecord);
    },

    async markDelivered(id, at = new Date()) {
      const result = await database
        .from("outbox")
        .update({ delivered_at: at.toISOString(), last_error: null })
        .eq("id", id);
      requireDatabaseData(result, "outbox.markDelivered");
    },

    async recordFailure(id, attempts, at = new Date()) {
      const result = await database
        .from("outbox")
        .update({
          attempts,
          // Do not persist exception strings: they can contain signed URLs,
          // tokens, or response bodies from the forwarding layer.
          last_error: { code: "queue_forward_failed", at: at.toISOString() },
        })
        .eq("id", id);
      requireDatabaseData(result, "outbox.recordFailure");
    },

    async sweepOlderThan(cutoff) {
      const result = await database
        .from("outbox")
        .delete()
        .lt("created_at", cutoff.toISOString())
        .not("delivered_at", "is", null)
        .select("id");
      const data = requireDatabaseData(result, "outbox.sweepOlderThan");
      if (!Array.isArray(data)) throw new Error("outbox sweep returned a non-array result");
      return data.length;
    },
  };
}

/**
 * Forward a ready batch with at-least-once semantics. Delivery is stamped only
 * after the consumer acknowledges success; provider/job idempotency handles a
 * retry after an ambiguous network failure.
 */
export async function drainOutbox(input: {
  store: DurableOutboxStore;
  forward: JobForwarder;
  batchSize?: number;
  now?: Date;
}): Promise<DrainOutboxResult> {
  const now = input.now ?? new Date();
  const rows = await input.store.peek(input.batchSize ?? 50, now);
  let delivered = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      await input.forward(toJobRequest(row));
      await input.store.markDelivered(row.id, now);
      delivered++;
    } catch {
      await input.store.recordFailure(row.id, row.attempts + 1, now);
      failed++;
    }
  }

  return { inspected: rows.length, delivered, failed };
}

export async function sweepExpiredOutbox(
  store: DurableOutboxStore,
  now = new Date(),
  ttlMs = 7 * 24 * 60 * 60 * 1000,
): Promise<number> {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error("outbox TTL must be positive");
  return store.sweepOlderThan(new Date(now.getTime() - ttlMs));
}

function toJobRequest(row: DurableOutboxRecord): AnyJobRequest {
  return parseJobRequest({
    name: row.topic,
    workspaceId: row.workspaceId,
    attempt: row.attempts,
    idempotencyKey: row.id,
    payload: row.payload,
  });
}

function mapOutboxRecord(value: unknown): DurableOutboxRecord {
  if (!isRecord(value)) throw new Error("outbox row must be an object");
  if (!isRecord(value.payload)) throw new Error("outbox payload must be an object");
  return {
    id: requiredString(value.id, "outbox.id"),
    workspaceId: requiredString(value.workspace_id, "outbox.workspace_id"),
    topic: requiredString(value.topic, "outbox.topic"),
    payload: value.payload,
    availableAt: requiredString(value.available_at, "outbox.available_at"),
    deliveredAt: optionalString(value.delivered_at, "outbox.delivered_at"),
    attempts: requiredInteger(value.attempts, "outbox.attempts"),
    createdAt: requiredString(value.created_at, "outbox.created_at"),
  };
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label} must be a string`);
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
