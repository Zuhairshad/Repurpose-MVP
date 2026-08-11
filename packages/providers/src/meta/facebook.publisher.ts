import type { HttpClient } from "@repurpose/config";

import {
  META_GRAPH_BASE,
  META_GRAPH_VERSION,
  graphGet,
  graphPostForm,
  graphPostHeaders,
} from "./http";

/**
 * Facebook Reels is a three-call hosted-upload flow:
 *
 * 1. initialize on Graph (`upload_phase=start`),
 * 2. transfer the hosted URL to the returned `rupload.facebook.com` URL,
 * 3. finish on Graph (`upload_phase=finish`).
 *
 * A Page token is required for every call. Callers derive it transiently from
 * `/me/accounts`; this module never persists or logs it.
 */

export interface FacebookReelStart {
  video_id: string;
  upload_url: string;
}

export interface FacebookVideoStatus {
  id: string;
  status?: {
    video_status?: string;
    uploading_phase?: { status?: string };
    processing_phase?: { status?: string };
    publishing_phase?: { status?: string };
  };
}

export async function startFacebookReel(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
}): Promise<FacebookReelStart> {
  const url = pageEdge(input.pageId, "video_reels");
  const response = await graphPostForm<Partial<FacebookReelStart>>(input.http, url, {
    upload_phase: "start",
    access_token: input.pageAccessToken,
  });
  if (!response.video_id || !response.upload_url) {
    throw new Error("Meta Reel start response omitted video_id or upload_url");
  }
  assertUploadUrl(response.upload_url, response.video_id);
  return { video_id: response.video_id, upload_url: response.upload_url };
}

export async function uploadFacebookHostedReel(input: {
  http: HttpClient;
  uploadUrl: string;
  videoId: string;
  pageAccessToken: string;
  videoUrl: string;
}): Promise<{ success: true }> {
  const uploadUrl = assertUploadUrl(input.uploadUrl, input.videoId);
  const sourceUrl = hostedMediaUrl(input.videoUrl);
  const response = await graphPostHeaders<{ success?: boolean }>(input.http, uploadUrl, {
    authorization: `OAuth ${input.pageAccessToken}`,
    file_url: sourceUrl.toString(),
  });
  if (response.success !== true) {
    throw new Error("Meta Reel hosted upload did not succeed");
  }
  return { success: true };
}

export async function initializeFacebookReel(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  videoUrl: string;
}): Promise<{ videoId: string }> {
  const started = await startFacebookReel(input);
  await uploadFacebookHostedReel({
    http: input.http,
    uploadUrl: started.upload_url,
    videoId: started.video_id,
    pageAccessToken: input.pageAccessToken,
    videoUrl: input.videoUrl,
  });
  return { videoId: started.video_id };
}

export async function finishFacebookReel(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  videoId: string;
  description?: string;
}): Promise<{ success: true }> {
  const body: Record<string, string> = {
    upload_phase: "finish",
    video_id: input.videoId,
    video_state: "PUBLISHED",
    access_token: input.pageAccessToken,
  };
  if (input.description) body.description = input.description;
  const response = await graphPostForm<{ success?: boolean }>(
    input.http,
    pageEdge(input.pageId, "video_reels"),
    body,
  );
  if (response.success !== true) {
    throw new Error("Meta Reel finish did not succeed");
  }
  return { success: true };
}

export async function publishFacebookFeedVideo(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  videoUrl: string;
  description?: string;
}): Promise<{ id: string }> {
  const body: Record<string, string> = {
    file_url: hostedMediaUrl(input.videoUrl).toString(),
    access_token: input.pageAccessToken,
  };
  if (input.description) body.description = input.description;
  const response = await graphPostForm<{ id?: string }>(
    input.http,
    pageEdge(input.pageId, "videos"),
    body,
  );
  if (!response.id) throw new Error("Meta Page video response omitted id");
  return { id: response.id };
}

export async function publishFacebookFeedPost(input: {
  http: HttpClient;
  pageId: string;
  pageAccessToken: string;
  message?: string;
  link?: string;
}): Promise<{ id: string }> {
  if (!input.message && !input.link) {
    throw new Error("Facebook feed post requires a message or link");
  }
  const body: Record<string, string> = { access_token: input.pageAccessToken };
  if (input.message) body.message = input.message;
  if (input.link) body.link = hostedMediaUrl(input.link).toString();
  const response = await graphPostForm<{ id?: string }>(
    input.http,
    pageEdge(input.pageId, "feed"),
    body,
  );
  if (!response.id) throw new Error("Meta Page feed response omitted id");
  return { id: response.id };
}

export async function getFacebookVideoStatus(input: {
  http: HttpClient;
  videoId: string;
  pageAccessToken: string;
}): Promise<FacebookVideoStatus> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.videoId)}`,
  );
  url.searchParams.set("fields", "id,status");
  url.searchParams.set("access_token", input.pageAccessToken);
  return graphGet<FacebookVideoStatus>(input.http, url);
}

function pageEdge(pageId: string, edge: "video_reels" | "videos" | "feed"): URL {
  return new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(pageId)}/${edge}`,
  );
}

function assertUploadUrl(value: string, videoId: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "rupload.facebook.com" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !url.pathname.startsWith("/video-upload/") ||
    !url.pathname.endsWith(`/${encodeURIComponent(videoId)}`)
  ) {
    throw new Error("Meta returned an invalid Reel upload URL");
  }
  return url;
}

function hostedMediaUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  ) {
    throw new Error("Facebook hosted media source must be an HTTPS URL on port 443");
  }
  url.hash = "";
  return url;
}
