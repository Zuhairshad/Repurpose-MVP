import type { WorkspaceId } from "./auth";
import type { WorkflowId } from "./workflows";
import type { ConnectedAccountId } from "./connections";
import type { SourceContentId } from "./content";
import type { ErrorEnvelope } from "./errors";

export type JobId = string & { readonly __brand: "JobId" };
export type PublicationId = string & { readonly __brand: "PublicationId" };

export type JobState =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "retrying"
  | "dead_letter";

export interface JobEnvelope<TName extends string, TPayload> {
  id: JobId;
  name: TName;
  workspaceId: WorkspaceId;
  payload: TPayload;
  state: JobState;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string | null;
  lastError: ErrorEnvelope | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicationState =
  | "pending"
  | "uploading"
  | "processing"
  | "scheduled"
  | "published"
  | "failed"
  | "cancelled";

export interface Publication {
  id: PublicationId;
  workspaceId: WorkspaceId;
  workflowId: WorkflowId;
  connectedAccountId: ConnectedAccountId;
  sourceContentId: SourceContentId;
  state: PublicationState;
  providerPostId: string | null;
  scheduledFor: string | null;
  publishedAt: string | null;
  attempts: number;
  lastError: ErrorEnvelope | null;
  createdAt: string;
  updatedAt: string;
}
