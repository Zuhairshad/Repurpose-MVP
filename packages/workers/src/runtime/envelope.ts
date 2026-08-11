import type { ConnectedAccountId, ProviderId, WorkspaceId } from "@repurpose/contracts";

import type { WebhookEventKind } from "./webhook-deliveries";

/**
 * Typed job dispatch table. Each queue name maps to a strongly-typed payload;
 * the queue route reads the `name` field and hands `payload` to the matching
 * handler, so a rename in one place is a type error in the other.
 */
export type JobName =
  | "source.ingest"
  | "media.transform"
  | "workflow.trigger"
  | "publication.dispatch"
  | "publication.reconcile"
  | "webhook.process"
  | "connection.refresh";

export interface JobPayloadMap {
  "source.ingest": { connectedAccountId: string; cursor: string | null };
  "media.transform": { publicationId: string; recipeHash: string };
  "workflow.trigger": { workflowId: string; sourceContentId: string };
  "publication.dispatch": { publicationId: string };
  "publication.reconcile": { publicationId: string; attempt: number };
  "webhook.process": {
    deliveryId: string;
    provider: ProviderId;
    connectedAccountId: ConnectedAccountId;
    eventKind: WebhookEventKind;
  };
  "connection.refresh": { connectedAccountId: string };
}

export interface JobRequest<N extends JobName> {
  name: N;
  workspaceId: WorkspaceId;
  payload: JobPayloadMap[N];
  attempt: number;
  idempotencyKey: string;
}

export type AnyJobRequest = {
  [N in JobName]: JobRequest<N>;
}[JobName];

export interface JobHandlerResult {
  outcome: "succeeded" | "retry" | "failed";
  retryAfterSeconds?: number;
  error?: { code: string; message: string };
}

export type JobHandler<N extends JobName> = (req: JobRequest<N>) => Promise<JobHandlerResult>;

export type JobHandlerRegistry = {
  [N in JobName]?: JobHandler<N>;
};

/** Dispatch a decoded envelope to the matching handler. */
export async function dispatchJob(
  registry: JobHandlerRegistry,
  req: AnyJobRequest,
): Promise<JobHandlerResult> {
  const handler = registry[req.name] as JobHandler<typeof req.name> | undefined;
  if (!handler) {
    return {
      outcome: "failed",
      error: { code: "not_implemented", message: `no handler for ${req.name}` },
    };
  }
  return handler(req);
}

/** Decode an untrusted HTTP/outbox value into the typed job union. */
export function parseJobRequest(
  value: unknown,
  expectedName?: string,
): AnyJobRequest {
  if (!isRecord(value)) throw new Error("job envelope must be an object");
  const suppliedName = value.name;
  if (suppliedName !== undefined && typeof suppliedName !== "string") {
    throw new Error("job name must be a string");
  }
  if (expectedName && suppliedName && suppliedName !== expectedName) {
    throw new Error("job name does not match route");
  }
  const name = parseJobName(expectedName ?? suppliedName);
  const workspaceId = requiredString(value.workspaceId, "workspaceId") as WorkspaceId;
  const attempt = requiredInteger(value.attempt, "attempt");
  const idempotencyKey = requiredString(value.idempotencyKey, "idempotencyKey");
  const payload = value.payload;
  if (!isRecord(payload)) throw new Error("job payload must be an object");
  const common = { workspaceId, attempt, idempotencyKey };

  switch (name) {
    case "source.ingest":
      return {
        ...common,
        name,
        payload: {
          connectedAccountId: requiredString(payload.connectedAccountId, "connectedAccountId"),
          cursor: optionalString(payload.cursor, "cursor"),
        },
      };
    case "media.transform":
      return {
        ...common,
        name,
        payload: {
          publicationId: requiredString(payload.publicationId, "publicationId"),
          recipeHash: requiredString(payload.recipeHash, "recipeHash"),
        },
      };
    case "workflow.trigger":
      return {
        ...common,
        name,
        payload: {
          workflowId: requiredString(payload.workflowId, "workflowId"),
          sourceContentId: requiredString(payload.sourceContentId, "sourceContentId"),
        },
      };
    case "publication.dispatch":
      return {
        ...common,
        name,
        payload: { publicationId: requiredString(payload.publicationId, "publicationId") },
      };
    case "publication.reconcile":
      return {
        ...common,
        name,
        payload: {
          publicationId: requiredString(payload.publicationId, "publicationId"),
          attempt: requiredInteger(payload.attempt, "payload.attempt"),
        },
      };
    case "webhook.process":
      assertOnlyKeys(payload, [
        "deliveryId",
        "provider",
        "connectedAccountId",
        "eventKind",
      ]);
      return {
        ...common,
        name,
        payload: {
          deliveryId: requiredString(payload.deliveryId, "deliveryId"),
          provider: parseProvider(payload.provider),
          connectedAccountId: requiredString(
            payload.connectedAccountId,
            "connectedAccountId",
          ) as ConnectedAccountId,
          eventKind: parseWebhookEventKind(payload.eventKind),
        },
      };
    case "connection.refresh":
      return {
        ...common,
        name,
        payload: {
          connectedAccountId: requiredString(payload.connectedAccountId, "connectedAccountId"),
        },
      };
  }
}

function parseJobName(value: unknown): JobName {
  if (typeof value === "string" && (JOB_NAMES as readonly string[]).includes(value)) {
    return value as JobName;
  }
  throw new Error("unsupported job name");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function parseProvider(value: unknown): ProviderId {
  if (value === "instagram" || value === "facebook" || value === "tiktok") return value;
  throw new Error("provider must be a supported provider id");
}

function parseWebhookEventKind(value: unknown): WebhookEventKind {
  if (
    value === "source.changed" ||
    value === "connection.changed" ||
    value === "publication.changed"
  ) {
    return value;
  }
  throw new Error("eventKind must be a supported webhook event kind");
}

function assertOnlyKeys(
  value: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): void {
  const allowlist = new Set(allowed);
  if (Object.keys(value).some((key) => !allowlist.has(key))) {
    throw new Error("job payload contains an unsupported field");
  }
}

const JOB_NAMES = [
  "source.ingest",
  "media.transform",
  "workflow.trigger",
  "publication.dispatch",
  "publication.reconcile",
  "webhook.process",
  "connection.refresh",
] as const satisfies readonly JobName[];
