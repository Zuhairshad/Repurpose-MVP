export type ProviderId = "instagram" | "facebook" | "tiktok";

export type MediaKind = "image" | "video" | "carousel" | "text";

export type AspectRatio = "1:1" | "4:5" | "9:16" | "16:9";

export interface ProviderCapability {
  provider: ProviderId;
  media: readonly MediaKind[];
  maxVideoSeconds: number;
  minVideoSeconds: number;
  aspectRatios: readonly AspectRatio[];
  captionMaxLength: number;
  hashtagsMax: number;
  supportsScheduling: boolean;
  supportsComments: boolean;
  supportsFirstComment: boolean;
  supportsStories: boolean;
  supportsReels: boolean;
}

export const PROVIDER_CAPABILITIES: Readonly<Record<ProviderId, ProviderCapability>> = {
  instagram: {
    provider: "instagram",
    media: ["image", "video", "carousel"],
    maxVideoSeconds: 90,
    minVideoSeconds: 3,
    aspectRatios: ["1:1", "4:5", "9:16"],
    captionMaxLength: 2200,
    hashtagsMax: 30,
    supportsScheduling: true,
    supportsComments: true,
    supportsFirstComment: true,
    supportsStories: true,
    supportsReels: true,
  },
  facebook: {
    provider: "facebook",
    media: ["image", "video", "text", "carousel"],
    maxVideoSeconds: 240,
    minVideoSeconds: 1,
    aspectRatios: ["1:1", "4:5", "9:16", "16:9"],
    captionMaxLength: 63206,
    hashtagsMax: 30,
    supportsScheduling: true,
    supportsComments: true,
    supportsFirstComment: false,
    supportsStories: false,
    supportsReels: true,
  },
  tiktok: {
    provider: "tiktok",
    media: ["video"],
    maxVideoSeconds: 600,
    minVideoSeconds: 3,
    aspectRatios: ["9:16"],
    captionMaxLength: 2200,
    hashtagsMax: 30,
    supportsScheduling: true,
    supportsComments: true,
    supportsFirstComment: false,
    supportsStories: false,
    supportsReels: false,
  },
};

export function getCapability(provider: ProviderId): ProviderCapability {
  return PROVIDER_CAPABILITIES[provider];
}
