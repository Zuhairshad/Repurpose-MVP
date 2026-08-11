import type { WorkspaceId } from "./auth";
import type { ProviderId, AspectRatio, MediaKind } from "./providers";

export type SourceContentId = string & { readonly __brand: "SourceContentId" };
export type MediaAssetId = string & { readonly __brand: "MediaAssetId" };
export type ClipId = string & { readonly __brand: "ClipId" };
export type TemplateId = string & { readonly __brand: "TemplateId" };

export type SourceOrigin =
  | { kind: "upload" }
  | { kind: "provider"; provider: ProviderId; externalPostId: string; url: string };

export interface SourceContent {
  id: SourceContentId;
  workspaceId: WorkspaceId;
  origin: SourceOrigin;
  title: string | null;
  caption: string | null;
  mediaKind: MediaKind;
  primaryAssetId: MediaAssetId | null;
  ingestedAt: string;
  createdAt: string;
}

export interface MediaAsset {
  id: MediaAssetId;
  workspaceId: WorkspaceId;
  sourceContentId: SourceContentId | null;
  kind: Exclude<MediaKind, "text" | "carousel">;
  storageKey: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  aspectRatio: AspectRatio | null;
  checksum: string;
  createdAt: string;
}

export interface Clip {
  id: ClipId;
  workspaceId: WorkspaceId;
  sourceAssetId: MediaAssetId;
  startMs: number;
  endMs: number;
  label: string | null;
  createdAt: string;
}

export interface Template {
  id: TemplateId;
  workspaceId: WorkspaceId;
  name: string;
  captionTemplate: string;
  hashtags: readonly string[];
  firstComment: string | null;
  createdAt: string;
}
