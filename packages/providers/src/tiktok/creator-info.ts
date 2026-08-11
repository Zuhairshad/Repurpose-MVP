import type { HttpClient } from "@repurpose/config";

import { tiktokPostJson } from "./http";

export type TikTokPrivacyLevel =
  | "PUBLIC_TO_EVERYONE"
  | "MUTUAL_FOLLOW_FRIENDS"
  | "FOLLOWER_OF_CREATOR"
  | "SELF_ONLY";

export interface TikTokCreatorInfo {
  username: string;
  nickname: string;
  avatarUrl: string | null;
  privacyLevelOptions: readonly TikTokPrivacyLevel[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSeconds: number;
}

interface CreatorInfoResponse {
  data?: {
    creator_avatar_url?: string;
    creator_username?: string;
    creator_nickname?: string;
    privacy_level_options?: readonly string[];
    comment_disabled?: boolean;
    duet_disabled?: boolean;
    stitch_disabled?: boolean;
    max_video_post_duration_sec?: number;
  };
}

const PRIVACY_LEVELS: readonly TikTokPrivacyLevel[] = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
];

export async function queryTikTokCreatorInfo(
  http: HttpClient,
  accessToken: string,
): Promise<TikTokCreatorInfo> {
  const response = await tiktokPostJson<CreatorInfoResponse>(
    http,
    "/v2/post/publish/creator_info/query/",
    accessToken,
    {},
  );
  const data = response.data;
  const maxDuration = data?.max_video_post_duration_sec;
  if (
    !data ||
    typeof data.creator_username !== "string" ||
    typeof data.creator_nickname !== "string" ||
    !Array.isArray(data.privacy_level_options) ||
    typeof data.comment_disabled !== "boolean" ||
    typeof data.duet_disabled !== "boolean" ||
    typeof data.stitch_disabled !== "boolean" ||
    typeof maxDuration !== "number" ||
    !Number.isFinite(maxDuration)
  ) {
    throw new Error("TikTok returned malformed creator info");
  }
  const privacyLevelOptions = data.privacy_level_options.filter(
    (value): value is TikTokPrivacyLevel => PRIVACY_LEVELS.includes(value as TikTokPrivacyLevel),
  );
  if (privacyLevelOptions.length === 0) {
    throw new Error("TikTok creator has no supported privacy choices");
  }
  return {
    username: data.creator_username,
    nickname: data.creator_nickname,
    avatarUrl: typeof data.creator_avatar_url === "string" ? data.creator_avatar_url : null,
    privacyLevelOptions,
    commentDisabled: data.comment_disabled,
    duetDisabled: data.duet_disabled,
    stitchDisabled: data.stitch_disabled,
    maxVideoPostDurationSeconds: maxDuration,
  };
}
