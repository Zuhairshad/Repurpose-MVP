import type { WorkspaceId } from "@repurpose/contracts";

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
  | "connection.refresh";

export interface JobPayloadMap {
  "source.ingest": { connectedAccountId: string; cursor: string | null };
  "media.transform": { publicationId: string; recipeHash: string };
  "workflow.trigger": { workflowId: string; sourceContentId: string };
  "publication.dispatch": { publicationId: string };
  "publication.reconcile": { publicationId: string; attempt: number };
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
