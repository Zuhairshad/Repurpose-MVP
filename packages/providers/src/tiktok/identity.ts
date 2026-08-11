import type { HttpClient } from "@repurpose/config";

import { tiktokGet } from "./http";

export interface TikTokUser {
  openId: string;
  displayName: string | null;
  avatarUrl: string | null;
}

interface UserInfoResponse {
  data?: {
    user?: {
      open_id?: string;
      display_name?: string;
      avatar_url?: string;
    };
  };
}

export async function fetchTikTokUser(
  http: HttpClient,
  accessToken: string,
): Promise<TikTokUser> {
  const response = await tiktokGet<UserInfoResponse>(
    http,
    "/v2/user/info/?fields=open_id,avatar_url,display_name",
    accessToken,
  );
  const user = response.data?.user;
  if (!user || typeof user.open_id !== "string") {
    throw new Error("TikTok returned malformed user info");
  }
  return {
    openId: user.open_id,
    displayName: typeof user.display_name === "string" ? user.display_name : null,
    avatarUrl: typeof user.avatar_url === "string" ? user.avatar_url : null,
  };
}
