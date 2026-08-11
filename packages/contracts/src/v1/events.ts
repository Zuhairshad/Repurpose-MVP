import type { WorkspaceId } from "./auth";
import type { ProviderId } from "./providers";
import type { ConnectedAccountId } from "./connections";
import type { SourceContentId, MediaAssetId } from "./content";
import type { WorkflowId } from "./workflows";
import type { PublicationId } from "./jobs";
import type { ErrorEnvelope } from "./errors";

export type EventName =
  | "source.ingested"
  | "media.transformed"
  | "workflow.triggered"
  | "publication.attempted"
  | "publication.succeeded"
  | "publication.failed"
  | "connection.revoked"
  | "connection.recovered";

export interface EventBase<TName extends EventName, TPayload> {
  name: TName;
  workspaceId: WorkspaceId;
  emittedAt: string;
  payload: TPayload;
}

export type SourceIngested = EventBase<
  "source.ingested",
  { sourceContentId: SourceContentId; connectedAccountId: ConnectedAccountId | null }
>;

export type MediaTransformed = EventBase<
  "media.transformed",
  { sourceAssetId: MediaAssetId; outputAssetId: MediaAssetId; provider: ProviderId }
>;

export type WorkflowTriggered = EventBase<
  "workflow.triggered",
  { workflowId: WorkflowId; sourceContentId: SourceContentId }
>;

export type PublicationAttempted = EventBase<
  "publication.attempted",
  { publicationId: PublicationId; attempt: number }
>;

export type PublicationSucceeded = EventBase<
  "publication.succeeded",
  { publicationId: PublicationId; providerPostId: string }
>;

export type PublicationFailed = EventBase<
  "publication.failed",
  { publicationId: PublicationId; error: ErrorEnvelope }
>;

export type ConnectionRevoked = EventBase<
  "connection.revoked",
  { connectedAccountId: ConnectedAccountId; provider: ProviderId; reason: string }
>;

export type ConnectionRecovered = EventBase<
  "connection.recovered",
  { connectedAccountId: ConnectedAccountId; provider: ProviderId }
>;

export type AnyEvent =
  | SourceIngested
  | MediaTransformed
  | WorkflowTriggered
  | PublicationAttempted
  | PublicationSucceeded
  | PublicationFailed
  | ConnectionRevoked
  | ConnectionRecovered;
