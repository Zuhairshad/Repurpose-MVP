import type { HttpClient } from "@repurpose/config";
import { META_GRAPH_BASE, META_GRAPH_VERSION, graphGet, graphPostForm } from "./http";

/**
 * Instagram publish flow via the Content Publishing API:
 *
 *   1. `createReelContainer` / `createVideoFeedContainer` / `createImageContainer`
 *      POSTs to `/{ig-user-id}/media` with `media_type` + `video_url|image_url`.
 *      Returns a `creation_id` (the container).
 *   2. `getContainerStatus` polls `/{container-id}?fields=status_code,status`.
 *      `FINISHED` → publish; `IN_PROGRESS` → wait; `ERROR|EXPIRED` → fail.
 *   3. `publishContainer` POSTs `/{ig-user-id}/media_publish?creation_id=...`
 *      → returns the media id (our `providerPostId`).
 *   4. Optional first comment: POST `/{media-id}/comments?message=...`.
 *
 * Container status polling is intentionally the *provider adapter's*
 * responsibility, not the worker's — the worker only asks for
 * `getPublicationStatus` and gets back a normalized state.
 */

export type MetaContainerStatusCode =
  | "FINISHED"
  | "IN_PROGRESS"
  | "ERROR"
  | "EXPIRED"
  | "PUBLISHED";

export interface MetaContainer {
  id: string;
  status_code?: MetaContainerStatusCode;
  status?: string;
}

export interface MetaPublishResult {
  id: string;
}

export interface CreateReelContainerInput {
  http: HttpClient;
  igUserId: string;
  accessToken: string;
  videoUrl: string;
  caption?: string;
  shareToFeed?: boolean;
  /** Optional cover image URL (public HTTPS). */
  coverUrl?: string;
  /** Optional collaborators — array of IG usernames. */
  collaborators?: readonly string[];
  /** Optional location page id. */
  locationId?: string;
  /** Optional idempotency header value; propagated to Graph via app secret proof. */
  audioName?: string;
}

export async function createReelContainer(input: CreateReelContainerInput): Promise<MetaContainer> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media`,
  );
  const body: Record<string, string> = {
    media_type: "REELS",
    video_url: input.videoUrl,
    access_token: input.accessToken,
  };
  if (input.caption) body.caption = input.caption;
  if (input.shareToFeed !== undefined) body.share_to_feed = String(input.shareToFeed);
  if (input.coverUrl) body.cover_url = input.coverUrl;
  if (input.collaborators?.length) body.collaborators = JSON.stringify(input.collaborators);
  if (input.locationId) body.location_id = input.locationId;
  if (input.audioName) body.audio_name = input.audioName;
  return graphPostForm<MetaContainer>(input.http, url, body);
}

export interface CreateVideoFeedContainerInput {
  http: HttpClient;
  igUserId: string;
  accessToken: string;
  videoUrl: string;
  caption?: string;
  thumbOffset?: number;
}

export async function createVideoFeedContainer(
  input: CreateVideoFeedContainerInput,
): Promise<MetaContainer> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media`,
  );
  const body: Record<string, string> = {
    media_type: "VIDEO",
    video_url: input.videoUrl,
    access_token: input.accessToken,
  };
  if (input.caption) body.caption = input.caption;
  if (input.thumbOffset !== undefined) body.thumb_offset = String(input.thumbOffset);
  return graphPostForm<MetaContainer>(input.http, url, body);
}

export interface CreateImageContainerInput {
  http: HttpClient;
  igUserId: string;
  accessToken: string;
  imageUrl: string;
  caption?: string;
}

export async function createImageContainer(
  input: CreateImageContainerInput,
): Promise<MetaContainer> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media`,
  );
  const body: Record<string, string> = {
    image_url: input.imageUrl,
    access_token: input.accessToken,
  };
  if (input.caption) body.caption = input.caption;
  return graphPostForm<MetaContainer>(input.http, url, body);
}

export interface CreateStoryContainerInput {
  http: HttpClient;
  igUserId: string;
  accessToken: string;
  videoUrl?: string;
  imageUrl?: string;
}

export async function createStoryContainer(
  input: CreateStoryContainerInput,
): Promise<MetaContainer> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media`,
  );
  const body: Record<string, string> = {
    media_type: "STORIES",
    access_token: input.accessToken,
  };
  if (input.videoUrl) body.video_url = input.videoUrl;
  else if (input.imageUrl) body.image_url = input.imageUrl;
  else throw new Error("createStoryContainer requires videoUrl or imageUrl");
  return graphPostForm<MetaContainer>(input.http, url, body);
}

export async function getContainerStatus(input: {
  http: HttpClient;
  containerId: string;
  accessToken: string;
}): Promise<MetaContainer> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.containerId)}`,
  );
  url.searchParams.set("fields", "id,status_code,status");
  url.searchParams.set("access_token", input.accessToken);
  return graphGet<MetaContainer>(input.http, url);
}

export async function publishContainer(input: {
  http: HttpClient;
  igUserId: string;
  containerId: string;
  accessToken: string;
}): Promise<MetaPublishResult> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.igUserId)}/media_publish`,
  );
  const body = {
    creation_id: input.containerId,
    access_token: input.accessToken,
  };
  return graphPostForm<MetaPublishResult>(input.http, url, body);
}

export async function postFirstComment(input: {
  http: HttpClient;
  mediaId: string;
  message: string;
  accessToken: string;
}): Promise<{ id: string }> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.mediaId)}/comments`,
  );
  const body = { message: input.message, access_token: input.accessToken };
  return graphPostForm<{ id: string }>(input.http, url, body);
}

/**
 * Facebook Page video/Reel publish. Different endpoint tree — page-scoped
 * access token required (get it from `/me/accounts` under `access_token`).
 */
export async function createFacebookReelContainer(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  videoUrl: string;
  description?: string;
}): Promise<{ video_id: string }> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.pageId)}/video_reels`,
  );
  const body: Record<string, string> = {
    upload_phase: "start",
    access_token: input.pageAccessToken,
  };
  const start = await graphPostForm<{ video_id: string; upload_url?: string }>(input.http, url, body);
  return { video_id: start.video_id };
}

export async function publishFacebookReel(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  videoId: string;
  description?: string;
}): Promise<{ success: boolean; post_id?: string }> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.pageId)}/video_reels`,
  );
  const body: Record<string, string> = {
    upload_phase: "finish",
    video_id: input.videoId,
    video_state: "PUBLISHED",
    access_token: input.pageAccessToken,
  };
  if (input.description) body.description = input.description;
  return graphPostForm<{ success: boolean; post_id?: string }>(input.http, url, body);
}
