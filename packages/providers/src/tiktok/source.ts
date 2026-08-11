import type { HttpClient } from "@repurpose/config";

import { tiktokPostJson } from "./http";

export interface TikTokVideo {
  id: string;
  createTime: number;
  coverImageUrl: string | null;
  shareUrl: string;
  description: string | null;
  durationSeconds: number | null;
  height: number | null;
  width: number | null;
  title: string | null;
}

export interface TikTokVideoListPage {
  videos: readonly TikTokVideo[];
  cursor: string | null;
  hasMore: boolean;
}

interface VideoListResponse {
  data?: {
    videos?: readonly {
      id?: string;
      create_time?: number;
      cover_image_url?: string;
      share_url?: string;
      video_description?: string;
      duration?: number;
      height?: number;
      width?: number;
      title?: string;
    }[];
    cursor?: number;
    has_more?: boolean;
  };
}

const VIDEO_FIELDS = [
  "id",
  "create_time",
  "cover_image_url",
  "share_url",
  "video_description",
  "duration",
  "height",
  "width",
  "title",
].join(",");

export async function listTikTokVideos(input: {
  http: HttpClient;
  accessToken: string;
  cursor: string | null;
  limit: number;
}): Promise<TikTokVideoListPage> {
  const cursor = input.cursor === null ? undefined : Number(input.cursor);
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) {
    throw new Error("invalid TikTok video cursor");
  }
  const maxCount = Math.max(1, Math.min(20, input.limit));
  const response = await tiktokPostJson<VideoListResponse>(
    input.http,
    `/v2/video/list/?fields=${VIDEO_FIELDS}`,
    input.accessToken,
    cursor === undefined ? { max_count: maxCount } : { cursor, max_count: maxCount },
  );
  const data = response.data;
  if (!data || !Array.isArray(data.videos) || typeof data.has_more !== "boolean") {
    throw new Error("TikTok returned malformed video list");
  }
  if (data.has_more && typeof data.cursor !== "number") {
    throw new Error("TikTok video list omitted the continuation cursor");
  }
  const videos = data.videos.map((video): TikTokVideo => {
    if (
      typeof video.id !== "string" ||
      typeof video.create_time !== "number" ||
      typeof video.share_url !== "string" ||
      video.share_url.length === 0
    ) {
      throw new Error("TikTok returned malformed video item");
    }
    return {
      id: video.id,
      createTime: video.create_time,
      coverImageUrl: typeof video.cover_image_url === "string" ? video.cover_image_url : null,
      shareUrl: video.share_url,
      description: typeof video.video_description === "string" ? video.video_description : null,
      durationSeconds: typeof video.duration === "number" ? video.duration : null,
      height: typeof video.height === "number" ? video.height : null,
      width: typeof video.width === "number" ? video.width : null,
      title: typeof video.title === "string" ? video.title : null,
    };
  });
  return {
    videos,
    cursor: typeof data.cursor === "number" ? String(data.cursor) : null,
    hasMore: data.has_more,
  };
}
