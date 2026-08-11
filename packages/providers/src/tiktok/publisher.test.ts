import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type {
  MediaAsset,
  MediaAssetId,
  TikTokDestinationSettings,
  WorkspaceId,
} from "@repurpose/contracts";

import type { TikTokCreatorInfo } from "./creator-info";
import { createFakeTikTokHttp } from "./fake-http";
import {
  assertVerifiedPullUrl,
  fetchTikTokPublishStatus,
  initializeTikTokDirectPost,
  initializeTikTokUpload,
} from "./publisher";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/tiktok");
const publishInit = JSON.parse(readFileSync(join(FIXTURES, "publish_init.json"), "utf8")) as {
  direct_post: unknown;
  upload: unknown;
};
const publishStatus = JSON.parse(
  readFileSync(join(FIXTURES, "publish_status.json"), "utf8"),
) as { published: unknown; failed: unknown };

const destination: TikTokDestinationSettings = {
  provider: "tiktok",
  privacyLevel: "self_only",
  allowComments: true,
  allowDuet: true,
  allowStitch: true,
  templateId: null,
};
const creator: TikTokCreatorInfo = {
  username: "fixture_creator",
  nickname: "Fixture Creator",
  avatarUrl: null,
  privacyLevelOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: false,
  maxVideoPostDurationSeconds: 180,
};
const asset: MediaAsset = {
  id: "asset-tiktok" as MediaAssetId,
  workspaceId: "workspace-tiktok" as WorkspaceId,
  sourceContentId: null,
  kind: "video",
  storageKey: "workspace/video.mp4",
  mimeType: "video/mp4",
  bytes: 1_000_000,
  width: 1080,
  height: 1920,
  durationMs: 15_000,
  aspectRatio: "9:16",
  checksum: "sha256:fixture",
  createdAt: "2026-08-11T11:00:00.000Z",
};

test("Direct Post sends verified pull URL and explicit privacy/disclosure controls", async () => {
  const fake = createFakeTikTokHttp([
    {
      method: "POST",
      path: "/v2/post/publish/video/init/",
      body: publishInit.direct_post,
    },
  ]);
  const result = await initializeTikTokDirectPost({
    http: fake.http,
    accessToken: "fixture-access",
    assetUrl: "https://media.example.test/tiktok/signed/video.mp4?token=short-lived",
    asset,
    caption: "A fixture caption",
    destination,
    creator,
    safety: {
      commercialContent: "own_brand",
      isAiGenerated: true,
      contentPostingConsentAcknowledged: true,
    },
    audited: false,
    verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
  });

  assert.equal(result.publishId, "v_pub_file~v2.123456789");
  const body = JSON.parse(fake.calls[0]!.body ?? "null") as {
    post_info: Record<string, unknown>;
    source_info: Record<string, unknown>;
  };
  assert.equal(body.post_info.privacy_level, "SELF_ONLY");
  assert.equal(body.post_info.brand_content_toggle, false);
  assert.equal(body.post_info.brand_organic_toggle, true);
  assert.equal(body.post_info.is_aigc, true);
  assert.equal(body.source_info.source, "PULL_FROM_URL");
  assert.equal(fake.calls[0]!.headers.authorization, "Bearer fixture-access");
  assert.doesNotMatch(fake.calls[0]!.url, /fixture-access|short-lived/);
});

test("unaudited client rejects public privacy before TikTok init", async () => {
  const fake = createFakeTikTokHttp([]);
  await assert.rejects(
    () =>
      initializeTikTokDirectPost({
        http: fake.http,
        accessToken: "fixture-access",
        assetUrl: "https://media.example.test/tiktok/video.mp4",
        asset,
        caption: null,
        destination: { ...destination, privacyLevel: "public_to_everyone" },
        creator,
        safety: {
          commercialContent: "none",
          isAiGenerated: false,
          contentPostingConsentAcknowledged: true,
        },
        audited: false,
        verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
      }),
    (error: unknown) => envelopeCode(error) === "validation_failed",
  );
  assert.equal(fake.calls.length, 0);
});

test("creator-disabled interaction is rejected before init", async () => {
  const fake = createFakeTikTokHttp([]);
  await assert.rejects(
    () =>
      initializeTikTokDirectPost({
        http: fake.http,
        accessToken: "fixture-access",
        assetUrl: "https://media.example.test/tiktok/video.mp4",
        asset,
        caption: null,
        destination,
        creator: { ...creator, commentDisabled: true },
        safety: {
          commercialContent: "none",
          isAiGenerated: false,
          contentPostingConsentAcknowledged: true,
        },
        audited: false,
        verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
      }),
    /Comments are disabled/,
  );
  assert.equal(fake.calls.length, 0);
});

test("creator-specific video duration limit is rejected before init", async () => {
  const fake = createFakeTikTokHttp([]);
  await assert.rejects(
    () =>
      initializeTikTokDirectPost({
        http: fake.http,
        accessToken: "fixture-access",
        assetUrl: "https://media.example.test/tiktok/video.mp4",
        asset: { ...asset, durationMs: 181_000 },
        caption: null,
        destination,
        creator,
        safety: {
          commercialContent: "none",
          isAiGenerated: false,
          contentPostingConsentAcknowledged: true,
        },
        audited: false,
        verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
      }),
    /duration limit/,
  );
  assert.equal(fake.calls.length, 0);
});

test("verified URL matching rejects sibling prefixes, credentials, and non-HTTPS", () => {
  const prefixes = ["https://media.example.test/tiktok"];
  assert.doesNotThrow(() =>
    assertVerifiedPullUrl("https://media.example.test/tiktok/video.mp4?token=x", prefixes),
  );
  assert.throws(() =>
    assertVerifiedPullUrl("https://media.example.test/tiktok-evil/video.mp4", prefixes),
  );
  assert.throws(() =>
    assertVerifiedPullUrl("https://user@media.example.test/tiktok/video.mp4", prefixes),
  );
  assert.throws(() =>
    assertVerifiedPullUrl("http://media.example.test/tiktok/video.mp4", prefixes),
  );
});

test("user-inbox upload init uses the official inbox endpoint", async () => {
  const fake = createFakeTikTokHttp([
    {
      method: "POST",
      path: "/v2/post/publish/inbox/video/init/",
      body: publishInit.upload,
    },
  ]);
  const result = await initializeTikTokUpload({
    http: fake.http,
    accessToken: "fixture-access",
    assetUrl: "https://media.example.test/tiktok/video.mp4",
    verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
  });
  assert.equal(result.publishId, "v_inbox_file~v2.987654321");
});

test("publish status maps TikTok's documented public post id field and failures", async () => {
  const publishedFake = createFakeTikTokHttp([
    {
      method: "POST",
      path: "/v2/post/publish/status/fetch/",
      body: publishStatus.published,
    },
  ]);
  const published = await fetchTikTokPublishStatus(
    publishedFake.http,
    "fixture-access",
    "publish-id",
  );
  assert.equal(published.status, "PUBLISH_COMPLETE");
  assert.deepEqual(published.publicPostIds, ["7412345678901234567"]);

  const failedFake = createFakeTikTokHttp([
    {
      method: "POST",
      path: "/v2/post/publish/status/fetch/",
      body: publishStatus.failed,
    },
  ]);
  const failed = await fetchTikTokPublishStatus(
    failedFake.http,
    "fixture-access",
    "publish-id",
  );
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.failReason, "video_pull_failed");
});

function envelopeCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const envelope = Reflect.get(error, "envelope");
  if (!envelope || typeof envelope !== "object") return undefined;
  const code = Reflect.get(envelope, "code");
  return typeof code === "string" ? code : undefined;
}
