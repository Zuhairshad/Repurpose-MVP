import type { SessionIdentity, Workspace } from "./auth";
import type { ConnectedAccount } from "./connections";
import type { ProviderId } from "./providers";
import type { Workflow } from "./workflows";
import type { SourceContent, MediaAsset } from "./content";
import type { Publication } from "./jobs";
import type { ErrorEnvelope } from "./errors";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ErrorEnvelope };

export interface WhoAmIResponse {
  identity: SessionIdentity;
  workspace: Workspace;
}

export interface ListConnectionsResponse {
  accounts: readonly ConnectedAccount[];
}

export interface StartOAuthRequest {
  provider: ProviderId;
  returnTo: string;
}
export interface StartOAuthResponse {
  authorizeUrl: string;
  state: string;
}

export interface ListWorkflowsResponse {
  workflows: readonly Workflow[];
}

export interface CreateWorkflowRequest {
  workflow: Omit<Workflow, "id" | "workspaceId" | "createdAt" | "updatedAt">;
}
export interface CreateWorkflowResponse {
  workflow: Workflow;
}

export interface ListSourceContentResponse {
  items: readonly SourceContent[];
  nextCursor: string | null;
}

export interface GetMediaAssetResponse {
  asset: MediaAsset;
  signedUrl: string;
  signedUrlExpiresAt: string;
}

export interface ListPublicationsResponse {
  publications: readonly Publication[];
  nextCursor: string | null;
}

export type MediaRuntimeStatus = "ok" | "unavailable" | "unknown";

export interface HealthResponse {
  status: "ok";
  version: string;
  publishMode: "disabled" | "sandbox" | "live";
  contractsVersion: "v1";
  /**
   * Optional media runtime probe. `ok` when both ffmpeg and ffprobe respond
   * to `-version`; `unavailable` when at least one is missing; `unknown`
   * when the probe was skipped (e.g. non-local runtimes where binaries live
   * in a separate execution environment).
   */
  media?: {
    ffmpeg: MediaRuntimeStatus;
    ffprobe: MediaRuntimeStatus;
  };
}
