/** TikTok Login Kit and Content Posting API server-side application config. */
export interface TikTokAppConfig {
  clientKey: string;
  clientSecret: string;
  /** Exact callback URL registered in the TikTok developer portal. */
  redirectUri: string;
}

export const TIKTOK_DEFAULT_SCOPES = [
  "user.info.basic",
  "video.list",
  "video.publish",
  "video.upload",
] as const;

export type TikTokScope = (typeof TIKTOK_DEFAULT_SCOPES)[number] | string;

/** Creator-owned disclosure choices required by TikTok Direct Post. */
export interface TikTokPostSafety {
  commercialContent: "none" | "own_brand" | "branded" | "own_and_branded";
  isAiGenerated: boolean;
  contentPostingConsentAcknowledged: true;
}
