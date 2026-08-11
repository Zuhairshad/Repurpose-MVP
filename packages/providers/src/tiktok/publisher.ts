import type { HttpClient } from "@repurpose/config";
import { makeError, type ErrorEnvelope, type TikTokDestinationSettings } from "@repurpose/contracts";

import type { MediaAsset } from "@repurpose/contracts";
import type { TikTokPostSafety } from "./config";
import type { TikTokCreatorInfo, TikTokPrivacyLevel } from "./creator-info";
import { tiktokPostJson } from "./http";

interface PublishInitResponse {
  data?: {
    publish_id?: string;
    upload_url?: string;
  };
}

interface PublishStatusResponse {
  data?: {
    status?: string;
    fail_reason?: string;
    publicaly_available_post_id?: readonly string[];
  };
}

export interface TikTokPublishStatus {
  status:
    | "PROCESSING_UPLOAD"
    | "PROCESSING_DOWNLOAD"
    | "SEND_TO_USER_INBOX"
    | "PUBLISH_COMPLETE"
    | "FAILED";
  failReason: string | null;
  publicPostIds: readonly string[];
}

export async function initializeTikTokDirectPost(input: {
  http: HttpClient;
  accessToken: string;
  assetUrl: string;
  asset: MediaAsset;
  caption: string | null;
  destination: TikTokDestinationSettings;
  creator: TikTokCreatorInfo;
  safety: TikTokPostSafety;
  audited: boolean;
  verifiedMediaUrlPrefixes: readonly string[];
}): Promise<{ publishId: string }> {
  validateDirectPost(input);
  const privacyLevel = toApiPrivacy(input.destination.privacyLevel);
  const disclosure = disclosureToggles(input.safety.commercialContent);
  const response = await tiktokPostJson<PublishInitResponse>(
    input.http,
    "/v2/post/publish/video/init/",
    input.accessToken,
    {
      post_info: {
        title: input.caption ?? "",
        privacy_level: privacyLevel,
        disable_duet: !input.destination.allowDuet,
        disable_comment: !input.destination.allowComments,
        disable_stitch: !input.destination.allowStitch,
        brand_content_toggle: disclosure.brandContent,
        brand_organic_toggle: disclosure.brandOrganic,
        is_aigc: input.safety.isAiGenerated,
      },
      source_info: {
        source: "PULL_FROM_URL",
        video_url: input.assetUrl,
      },
    },
  );
  const publishId = response.data?.publish_id;
  if (typeof publishId !== "string" || publishId.length === 0) {
    throw new Error("TikTok returned malformed publish init response");
  }
  return { publishId };
}

/**
 * Initialize TikTok's user-inbox upload flow. The current Provider adapter
 * uses Direct Post, but this documents and tests the alternate official init
 * surface without adding a second publication behavior to the worker port.
 */
export async function initializeTikTokUpload(input: {
  http: HttpClient;
  accessToken: string;
  assetUrl: string;
  verifiedMediaUrlPrefixes: readonly string[];
}): Promise<{ publishId: string }> {
  assertVerifiedPullUrl(input.assetUrl, input.verifiedMediaUrlPrefixes);
  const response = await tiktokPostJson<PublishInitResponse>(
    input.http,
    "/v2/post/publish/inbox/video/init/",
    input.accessToken,
    { source_info: { source: "PULL_FROM_URL", video_url: input.assetUrl } },
  );
  const publishId = response.data?.publish_id;
  if (typeof publishId !== "string" || publishId.length === 0) {
    throw new Error("TikTok returned malformed upload init response");
  }
  return { publishId };
}

export async function fetchTikTokPublishStatus(
  http: HttpClient,
  accessToken: string,
  publishId: string,
): Promise<TikTokPublishStatus> {
  const response = await tiktokPostJson<PublishStatusResponse>(
    http,
    "/v2/post/publish/status/fetch/",
    accessToken,
    { publish_id: publishId },
  );
  const status = response.data?.status;
  if (!isPublishStatus(status)) {
    throw new Error("TikTok returned malformed publish status");
  }
  const publicPostIds = response.data?.publicaly_available_post_id;
  return {
    status,
    failReason:
      typeof response.data?.fail_reason === "string" ? response.data.fail_reason : null,
    publicPostIds:
      Array.isArray(publicPostIds) && publicPostIds.every((value) => typeof value === "string")
        ? publicPostIds
        : [],
  };
}

export function assertVerifiedPullUrl(
  candidateValue: string,
  verifiedPrefixes: readonly string[],
): void {
  let candidate: URL;
  try {
    candidate = new URL(candidateValue);
  } catch {
    throw validationError("TikTok media URL is invalid");
  }
  if (
    candidate.protocol !== "https:" ||
    (candidate.port !== "" && candidate.port !== "443") ||
    candidate.username !== "" ||
    candidate.password !== "" ||
    candidate.hash !== ""
  ) {
    throw validationError("TikTok media URL must be credential-free HTTPS on port 443");
  }

  const allowed = verifiedPrefixes.some((prefixValue) => {
    let prefix: URL;
    try {
      prefix = new URL(prefixValue);
    } catch {
      return false;
    }
    if (
      prefix.protocol !== "https:" ||
      (prefix.port !== "" && prefix.port !== "443") ||
      prefix.username !== "" ||
      prefix.password !== "" ||
      prefix.search !== "" ||
      prefix.hash !== "" ||
      candidate.origin !== prefix.origin
    ) {
      return false;
    }
    if (prefix.pathname.endsWith("/")) return candidate.pathname.startsWith(prefix.pathname);
    return (
      candidate.pathname === prefix.pathname ||
      candidate.pathname.startsWith(`${prefix.pathname}/`)
    );
  });
  if (!allowed) {
    throw validationError("TikTok media URL is outside the ownership-verified prefix");
  }
}

function validateDirectPost(input: {
  assetUrl: string;
  asset: MediaAsset;
  caption: string | null;
  destination: TikTokDestinationSettings;
  creator: TikTokCreatorInfo;
  safety: TikTokPostSafety;
  audited: boolean;
  verifiedMediaUrlPrefixes: readonly string[];
}): void {
  if (input.asset.kind !== "video") throw validationError("TikTok Direct Post requires video");
  if (input.safety.contentPostingConsentAcknowledged !== true) {
    throw validationError("TikTok creator consent is required");
  }
  if ((input.caption ?? "").length > 2_200) {
    throw validationError("TikTok title exceeds 2200 UTF-16 code units");
  }
  const privacy = toApiPrivacy(input.destination.privacyLevel);
  if (!input.audited && privacy !== "SELF_ONLY") {
    throw validationError("Unaudited TikTok clients may publish only to SELF_ONLY");
  }
  if (!input.creator.privacyLevelOptions.includes(privacy)) {
    throw validationError("Selected TikTok privacy is not available for this creator");
  }
  if (input.destination.allowComments && input.creator.commentDisabled) {
    throw validationError("Comments are disabled for this TikTok creator");
  }
  if (input.destination.allowDuet && input.creator.duetDisabled) {
    throw validationError("Duet is disabled for this TikTok creator");
  }
  if (input.destination.allowStitch && input.creator.stitchDisabled) {
    throw validationError("Stitch is disabled for this TikTok creator");
  }
  if (
    input.asset.durationMs !== null &&
    input.asset.durationMs > input.creator.maxVideoPostDurationSeconds * 1_000
  ) {
    throw validationError("Video exceeds this TikTok creator's duration limit");
  }
  assertVerifiedPullUrl(input.assetUrl, input.verifiedMediaUrlPrefixes);
}

function toApiPrivacy(
  value: TikTokDestinationSettings["privacyLevel"],
): TikTokPrivacyLevel {
  if (value === "public_to_everyone") return "PUBLIC_TO_EVERYONE";
  if (value === "mutual_follow_friends") return "MUTUAL_FOLLOW_FRIENDS";
  return "SELF_ONLY";
}

function disclosureToggles(
  value: TikTokPostSafety["commercialContent"],
): { brandContent: boolean; brandOrganic: boolean } {
  return {
    brandContent: value === "branded" || value === "own_and_branded",
    brandOrganic: value === "own_brand" || value === "own_and_branded",
  };
}

function isPublishStatus(value: unknown): value is TikTokPublishStatus["status"] {
  return (
    value === "PROCESSING_UPLOAD" ||
    value === "PROCESSING_DOWNLOAD" ||
    value === "SEND_TO_USER_INBOX" ||
    value === "PUBLISH_COMPLETE" ||
    value === "FAILED"
  );
}

function validationError(message: string): Error & { envelope: ErrorEnvelope } {
  const envelope = makeError("validation_failed", message, {
    userMessage: message,
    retryable: false,
  });
  const error = new Error(message) as Error & { envelope: ErrorEnvelope };
  error.envelope = envelope;
  return error;
}
