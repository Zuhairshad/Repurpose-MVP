import { randomUUID } from "node:crypto";

/**
 * Transactional outbox port. Producers write the domain row and the outbox row
 * in the same DB txn (see migration 0005). A drainer polls `available_at` and
 * hands rows to Vercel Queue, marking `delivered_at` on success. Guarantee:
 * "no queue = no domain write" and vice versa.
 *
 * This module only defines the port + an in-memory impl for tests. The real
 * Postgres drainer lives with the migration-0005 rollout in CP3.
 */
export interface OutboxRecord {
  id: string;
  workspaceId: string;
  topic: string;
  payload: Readonly<Record<string, unknown>>;
  availableAt: string;
  deliveredAt: string | null;
  createdAt: string;
}

export interface OutboxProducer {
  enqueue(input: {
    workspaceId: string;
    topic: string;
    payload: Readonly<Record<string, unknown>>;
    availableAt?: Date;
  }): Promise<OutboxRecord>;
}

export interface OutboxDrainer {
  peek(limit: number, now?: Date): Promise<readonly OutboxRecord[]>;
  markDelivered(id: string, at?: Date): Promise<void>;
}

export interface InMemoryOutbox extends OutboxProducer, OutboxDrainer {
  readonly records: ReadonlyMap<string, OutboxRecord>;
}

export function createInMemoryOutbox(
  now: () => Date = () => new Date(),
): InMemoryOutbox {
  const records = new Map<string, OutboxRecord>();

  return {
    records,
    async enqueue({ workspaceId, topic, payload, availableAt }) {
      const record: OutboxRecord = {
        id: randomUUID(),
        workspaceId,
        topic,
        payload,
        availableAt: (availableAt ?? now()).toISOString(),
        deliveredAt: null,
        createdAt: now().toISOString(),
      };
      records.set(record.id, record);
      return record;
    },
    async peek(limit, at = now()) {
      const cutoff = at.getTime();
      const ready: OutboxRecord[] = [];
      for (const r of records.values()) {
        if (r.deliveredAt !== null) continue;
        if (Date.parse(r.availableAt) > cutoff) continue;
        ready.push(r);
      }
      ready.sort((a, b) => a.availableAt.localeCompare(b.availableAt));
      return ready.slice(0, limit);
    },
    async markDelivered(id, at = now()) {
      const r = records.get(id);
      if (!r) return;
      records.set(id, { ...r, deliveredAt: at.toISOString() });
    },
  };
}
