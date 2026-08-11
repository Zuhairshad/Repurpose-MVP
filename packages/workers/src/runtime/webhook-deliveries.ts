import { randomUUID } from "node:crypto";

import type { ConnectedAccountId, ProviderId, WorkspaceId } from "@repurpose/contracts";

import type { JobRequest } from "./envelope";
import {
  isRecord,
  requireDatabaseData,
  type DatabaseClient,
} from "./postgres-client";

export type WebhookEventKind =
  | "source.changed"
  | "connection.changed"
  | "publication.changed";

export interface WebhookTarget {
  workspaceId: WorkspaceId;
  connectedAccountId: ConnectedAccountId;
  eventKind: WebhookEventKind;
}

export interface WebhookDeliveryRecord {
  id: string;
  provider: ProviderId;
  providerDeliveryId: string;
  dedupeKey: string;
  signatureOk: true;
  receivedAt: string;
  processedAt: string | null;
  headersHash: string;
  payloadHash: string;
}

export interface WebhookDeliveryStore {
  recordVerified(input: {
    provider: ProviderId;
    providerDeliveryId: string;
    dedupeKey: string;
    headersHash: string;
    payloadHash: string;
    targets: readonly WebhookTarget[];
  }): Promise<{ deliveryId: string; inserted: boolean }>;
  get(deliveryId: string): Promise<WebhookDeliveryRecord | null>;
  completeAndEnqueue(input: {
    deliveryId: string;
    provider: ProviderId;
    target: WebhookTarget;
    followUp: {
      topic: "source.ingest" | "connection.refresh";
      payload: Readonly<Record<string, unknown>>;
      dedupeKey: string;
    };
  }): Promise<{ enqueued: boolean }>;
}

export function createPostgresWebhookDeliveryStore(
  database: DatabaseClient,
): WebhookDeliveryStore {
  return {
    async recordVerified(input) {
      assertHash(input.headersHash, "headersHash");
      assertHash(input.payloadHash, "payloadHash");
      const result = await database.rpc("record_verified_webhook_delivery", {
        p_provider: input.provider,
        p_delivery_id: input.providerDeliveryId,
        p_dedupe_key: input.dedupeKey,
        p_headers_hash: input.headersHash,
        p_payload_hash: input.payloadHash,
        p_targets: uniqueTargets(input.targets).map((target) => ({
          workspace_id: target.workspaceId,
          connected_account_id: target.connectedAccountId,
          event_kind: target.eventKind,
        })),
      });
      const data = requireDatabaseData(result, "record_verified_webhook_delivery");
      const row = firstRecord(data, "verified webhook result");
      return {
        deliveryId: requiredString(row.delivery_id, "delivery_id"),
        inserted: requiredBoolean(row.inserted, "inserted"),
      };
    },

    async get(deliveryId) {
      const result = await database
        .from("webhook_deliveries")
        .select("id,provider,delivery_id,signature_ok,received_at,processed_at,dedupe_key,raw_meta")
        .eq("id", deliveryId)
        .maybeSingle();
      const data = requireDatabaseData(result, "webhook_deliveries.get");
      return data === null ? null : mapDelivery(data);
    },

    async completeAndEnqueue(input) {
      const result = await database.rpc("complete_webhook_delivery_and_enqueue_followup", {
        p_delivery_id: input.deliveryId,
        p_provider: input.provider,
        p_workspace_id: input.target.workspaceId,
        p_connected_account_id: input.target.connectedAccountId,
        p_event_kind: input.target.eventKind,
        p_topic: input.followUp.topic,
        p_payload: input.followUp.payload,
        p_outbox_dedupe_key: input.followUp.dedupeKey,
      });
      const data = requireDatabaseData(
        result,
        "complete_webhook_delivery_and_enqueue_followup",
      );
      const row = firstRecord(data, "webhook completion result");
      return { enqueued: requiredBoolean(row.enqueued, "enqueued") };
    },
  };
}

export async function resolveWebhookTargets(input: {
  database: DatabaseClient;
  provider: ProviderId;
  externalAccountIds: readonly string[];
  eventKind: WebhookEventKind;
}): Promise<readonly WebhookTarget[]> {
  const externalIds = [...new Set(input.externalAccountIds.filter(Boolean))];
  if (externalIds.length === 0) return [];
  const result = await input.database
    .from("connected_accounts")
    .select("id,workspace_id,external_id")
    .eq("provider", input.provider)
    .in("external_id", externalIds);
  const data = requireDatabaseData(result, "connected_accounts.resolveWebhookTargets");
  if (!Array.isArray(data)) throw new Error("webhook account resolution returned non-array");
  return uniqueTargets(
    data.map((value) => {
      if (!isRecord(value)) throw new Error("webhook account row must be an object");
      return {
        workspaceId: requiredString(value.workspace_id, "workspace_id") as WorkspaceId,
        connectedAccountId: requiredString(value.id, "connected_account_id") as ConnectedAccountId,
        eventKind: input.eventKind,
      };
    }),
  );
}

export interface InMemoryWebhookDeliveryStore extends WebhookDeliveryStore {
  readonly deliveries: ReadonlyMap<string, WebhookDeliveryRecord>;
  readonly processRequests: readonly JobRequest<"webhook.process">[];
  readonly followUps: readonly {
    workspaceId: WorkspaceId;
    topic: "source.ingest" | "connection.refresh";
    payload: Readonly<Record<string, unknown>>;
    dedupeKey: string;
  }[];
}

export function createInMemoryWebhookDeliveryStore(
  now: () => Date = () => new Date(),
): InMemoryWebhookDeliveryStore {
  const deliveries = new Map<string, WebhookDeliveryRecord>();
  const dedupe = new Map<string, string>();
  const targetKeys = new Map<string, Set<string>>();
  const completedTargetKeys = new Map<string, Set<string>>();
  const processRequests: JobRequest<"webhook.process">[] = [];
  const followUps: InMemoryWebhookDeliveryStore["followUps"][number][] = [];
  const followUpDedupe = new Set<string>();

  return {
    deliveries,
    processRequests,
    followUps,

    async recordVerified(input) {
      assertHash(input.headersHash, "headersHash");
      assertHash(input.payloadHash, "payloadHash");
      const dedupeIndex = `${input.provider}:${input.dedupeKey}`;
      const existing = dedupe.get(dedupeIndex);
      if (existing) return { deliveryId: existing, inserted: false };

      const deliveryId = randomUUID();
      const targets = uniqueTargets(input.targets);
      const keys = new Set(targets.map(targetKey));
      const at = now().toISOString();
      deliveries.set(deliveryId, {
        id: deliveryId,
        provider: input.provider,
        providerDeliveryId: input.providerDeliveryId,
        dedupeKey: input.dedupeKey,
        signatureOk: true,
        receivedAt: at,
        processedAt: targets.length === 0 ? at : null,
        headersHash: input.headersHash,
        payloadHash: input.payloadHash,
      });
      dedupe.set(dedupeIndex, deliveryId);
      targetKeys.set(deliveryId, keys);
      completedTargetKeys.set(deliveryId, new Set());
      for (const target of targets) {
        processRequests.push({
          name: "webhook.process",
          workspaceId: target.workspaceId,
          payload: {
            deliveryId,
            provider: input.provider,
            connectedAccountId: target.connectedAccountId,
            eventKind: target.eventKind,
          },
          attempt: 0,
          idempotencyKey: `webhook-process:${deliveryId}:${targetKey(target)}`,
        });
      }
      return { deliveryId, inserted: true };
    },

    async get(deliveryId) {
      return deliveries.get(deliveryId) ?? null;
    },

    async completeAndEnqueue(input) {
      const delivery = deliveries.get(input.deliveryId);
      if (!delivery || delivery.provider !== input.provider || !delivery.signatureOk) {
        throw new Error("verified webhook delivery not found");
      }
      const key = targetKey(input.target);
      if (!targetKeys.get(input.deliveryId)?.has(key)) {
        throw new Error("webhook target does not belong to delivery");
      }
      const enqueued = !followUpDedupe.has(input.followUp.dedupeKey);
      if (enqueued) {
        followUpDedupe.add(input.followUp.dedupeKey);
        followUps.push({
          workspaceId: input.target.workspaceId,
          topic: input.followUp.topic,
          payload: input.followUp.payload,
          dedupeKey: input.followUp.dedupeKey,
        });
      }
      const completed = completedTargetKeys.get(input.deliveryId)!;
      completed.add(key);
      if (completed.size === targetKeys.get(input.deliveryId)!.size) {
        deliveries.set(input.deliveryId, {
          ...delivery,
          processedAt: now().toISOString(),
        });
      }
      return { enqueued };
    },
  };
}

function mapDelivery(value: unknown): WebhookDeliveryRecord {
  if (!isRecord(value) || !isRecord(value.raw_meta)) {
    throw new Error("webhook delivery row must contain redacted metadata");
  }
  const headersHash = requiredString(value.raw_meta.headers_hash, "headers_hash");
  const payloadHash = requiredString(value.raw_meta.payload_hash, "payload_hash");
  assertHash(headersHash, "headers_hash");
  assertHash(payloadHash, "payload_hash");
  if (Object.keys(value.raw_meta).some((key) => key !== "headers_hash" && key !== "payload_hash")) {
    throw new Error("webhook delivery metadata contains an unexpected field");
  }
  const provider = requiredString(value.provider, "provider");
  if (provider !== "instagram" && provider !== "facebook" && provider !== "tiktok") {
    throw new Error("webhook delivery provider is invalid");
  }
  if (value.signature_ok !== true) throw new Error("webhook delivery signature was not verified");
  return {
    id: databaseId(value.id),
    provider,
    providerDeliveryId: requiredString(value.delivery_id, "delivery_id"),
    dedupeKey: requiredString(value.dedupe_key, "dedupe_key"),
    signatureOk: true,
    receivedAt: requiredString(value.received_at, "received_at"),
    processedAt: optionalString(value.processed_at, "processed_at"),
    headersHash,
    payloadHash,
  };
}

function uniqueTargets(targets: readonly WebhookTarget[]): WebhookTarget[] {
  const unique = new Map<string, WebhookTarget>();
  for (const target of targets) unique.set(targetKey(target), target);
  return [...unique.values()];
}

function targetKey(target: WebhookTarget): string {
  return `${target.workspaceId}:${target.connectedAccountId}:${target.eventKind}`;
}

function firstRecord(value: unknown, label: string): Record<string, unknown> {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!isRecord(candidate)) throw new Error(`${label} must be an object`);
  return candidate;
}

function assertHash(value: string, label: string): void {
  if (!/^sha256:[a-f0-9]{64}$/.test(value)) {
    throw new Error(`${label} must be a SHA-256 digest`);
  }
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

function optionalString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error(`${label} must be a string or null`);
  return value;
}

function requiredBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} must be a boolean`);
  return value;
}

function databaseId(value: unknown): string {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  throw new Error("webhook delivery id is invalid");
}
