import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  MediaAsset,
  MediaAssetId,
  SourceContent,
  SourceContentId,
  WorkspaceId,
} from "@repurpose/contracts";
import { createInMemoryVault } from "@repurpose/token-vault";
import type { VaultRef } from "@repurpose/token-vault";

import type { ProviderCredentialRef } from "../core/types";
import { createInMemoryOAuthStore } from "../core/oauth-state";
import { createFakeMetaHttp, type FakeMetaRoute } from "./fake-http";
import { createMetaProvider } from "./provider";

const KEY_HEX = "b".repeat(64);
const WS = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const PAGE_ID = "1111111111";
const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/meta");
const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8")) as T;

const accounts = fixture("accounts.json");
const reelStart = fixture<{ video_id: string; upload_url: string }>(
  "facebook.reels_upload_start.json",
);
const reelFinish = fixture<{ success: boolean }>("facebook.reels_upload_finish.json");
const video = fixture<{ id: string }>("facebook.videos.json");
const feedPost = fixture<{ id: string }>("facebook.feed_post.json");
const processingStatus = fixture("facebook.video_status.json");

async function facebookProvider(
  routes: readonly FakeMetaRoute[],
  gate: () => void = () => {},
) {
  const { http, calls } = createFakeMetaHttp([
    ...routes,
    { method: "GET", pathIncludes: "/me/accounts", body: accounts },
  ]);
  const vault = createInMemoryVault(KEY_HEX);
  const sealed = await vault.put("LONG-USER-TOKEN-fixture", { workspaceId: WS });
  const credential: ProviderCredentialRef = {
    vaultRef: sealed.ref as VaultRef,
    externalId: "meta-user-42",
    handle: "Facebook operator",
    displayName: "Facebook operator",
    avatarUrl: null,
    grantedScopes: ["pages_manage_posts"],
    expiresAt: null,
  };
  const provider = createMetaProvider({
    provider: "facebook",
    app: { appId: "A", appSecret: "S", redirectUri: "https://app.local/callback" },
    store: createInMemoryOAuthStore(),
    vault,
    http,
    assertCanPublish: gate,
  });
  return { provider, credential, calls };
}

function source(kind: "video" | "image" | "text"): SourceContent {
  return {
    id: "source-facebook" as SourceContentId,
    workspaceId: WS,
    origin: { kind: "upload" },
    title: null,
    caption: null,
    mediaKind: kind,
    primaryAssetId: null,
    ingestedAt: "2026-08-11T00:00:00.000Z",
    createdAt: "2026-08-11T00:00:00.000Z",
  };
}

function asset(kind: "video" | "image"): MediaAsset {
  return {
    id: `asset-${kind}` as MediaAssetId,
    workspaceId: WS,
    sourceContentId: null,
    kind,
    storageKey: `media/${kind}`,
    mimeType: kind === "video" ? "video/mp4" : "image/jpeg",
    bytes: 10_000,
    width: 1080,
    height: 1920,
    durationMs: kind === "video" ? 10_000 : null,
    aspectRatio: "9:16",
    checksum: `sha256:${kind}`,
    createdAt: "2026-08-11T00:00:00.000Z",
  };
}

const destination = (publishAs: "feed" | "reel") => ({
  provider: "facebook" as const,
  publishAs,
  pageId: PAGE_ID,
  templateId: null,
});

test("Facebook Reel initialize resolves Page token, starts, and transfers hosted video", async () => {
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/video_reels`, body: reelStart },
    { method: "POST", pathIncludes: "/video-upload/v22.0/", body: reelFinish },
  ]);
  const result = await provider.initializePublication({
    workspaceId: WS,
    credential,
    source: source("video"),
    primaryAsset: asset("video"),
    assetUrl: "https://cdn.example.test/signed/reel.mp4",
    destination: destination("reel"),
    idempotencyKey: "fb-reel-init",
    caption: "A Reel caption",
  });

  assert.equal(result.containerId, `facebook:reel:${PAGE_ID}:${reelStart.video_id}`);
  assert.equal(result.requiresUpload, false);
  const start = calls.find((call) => call.url.includes(`/${PAGE_ID}/video_reels`));
  assert.match(start?.body ?? "", /upload_phase=start/);
  assert.match(start?.body ?? "", /access_token=PAGE-TOKEN-A-fixture/);
  const transfer = calls.find((call) => call.url.includes("rupload.facebook.com"));
  assert.equal(transfer?.headers.authorization, "OAuth PAGE-TOKEN-A-fixture");
  assert.equal(transfer?.headers.file_url, "https://cdn.example.test/signed/reel.mp4");
});

test("Facebook Reel publish finishes once and remains processing for reconciliation", async () => {
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/video_reels`, body: reelFinish },
  ]);
  const result = await provider.publish({
    workspaceId: WS,
    credential,
    containerId: `facebook:reel:${PAGE_ID}:${reelStart.video_id}`,
    destination: destination("reel"),
    idempotencyKey: "fb-reel-finish",
    caption: "A Reel caption",
  });

  assert.deepEqual(result, { providerPostId: null, state: "processing" });
  const finish = calls.find((call) => call.url.includes(`/${PAGE_ID}/video_reels`));
  assert.match(finish?.body ?? "", /upload_phase=finish/);
  assert.match(finish?.body ?? "", /description=A\+Reel\+caption/);
  assert.match(finish?.body ?? "", /access_token=PAGE-TOKEN-A-fixture/);
});

test("Facebook feed video posts to /videos and remains processing", async () => {
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/videos`, body: video },
  ]);
  const initialized = await provider.initializePublication({
    workspaceId: WS,
    credential,
    source: source("video"),
    primaryAsset: asset("video"),
    assetUrl: "https://cdn.example.test/signed/feed.mp4",
    destination: destination("feed"),
    idempotencyKey: "fb-video",
    caption: "Feed video",
  });
  const published = await provider.publish({
    workspaceId: WS,
    credential,
    containerId: initialized.containerId,
    destination: destination("feed"),
    idempotencyKey: "fb-video",
  });

  assert.equal(initialized.containerId, `facebook:video:${PAGE_ID}:${video.id}`);
  assert.deepEqual(published, { providerPostId: null, state: "processing" });
  const videoCall = calls.find((call) => call.url.includes(`/${PAGE_ID}/videos`));
  assert.match(videoCall?.body ?? "", /file_url=https%3A%2F%2Fcdn\.example\.test/);
  assert.equal(calls.filter((call) => call.url.includes(`/${PAGE_ID}/videos`)).length, 1);
});

test("Facebook text feed post publishes once and returns the provider post id", async () => {
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/feed`, body: feedPost },
  ]);
  const initialized = await provider.initializePublication({
    workspaceId: WS,
    credential,
    source: source("text"),
    primaryAsset: null,
    assetUrl: null,
    destination: destination("feed"),
    idempotencyKey: "fb-feed",
    caption: "A plain Page update",
  });
  const published = await provider.publish({
    workspaceId: WS,
    credential,
    containerId: initialized.containerId,
    destination: destination("feed"),
    idempotencyKey: "fb-feed",
  });

  assert.equal(initialized.containerId, `facebook:post:${PAGE_ID}:${feedPost.id}`);
  assert.deepEqual(published, { providerPostId: feedPost.id, state: "published" });
  const postCall = calls.find((call) => call.url.includes(`/${PAGE_ID}/feed`));
  assert.match(postCall?.body ?? "", /message=A\+plain\+Page\+update/);
  assert.equal(calls.filter((call) => call.url.includes(`/${PAGE_ID}/feed`)).length, 1);
});

test("Facebook image feed post sends the hosted asset as a link", async () => {
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/feed`, body: feedPost },
  ]);
  await provider.initializePublication({
    workspaceId: WS,
    credential,
    source: source("image"),
    primaryAsset: asset("image"),
    assetUrl: "https://cdn.example.test/signed/image.jpg",
    destination: destination("feed"),
    idempotencyKey: "fb-image",
    caption: "Image link",
  });

  const postCall = calls.find((call) => call.url.includes(`/${PAGE_ID}/feed`));
  assert.match(postCall?.body ?? "", /link=https%3A%2F%2Fcdn\.example\.test/);
});

test("Facebook rejects a Page absent from the connected user's managed Pages", async () => {
  const { provider, credential, calls } = await facebookProvider([]);
  await assert.rejects(
    () =>
      provider.initializePublication({
        workspaceId: WS,
        credential,
        source: source("text"),
        primaryAsset: null,
        assetUrl: null,
        destination: { ...destination("feed"), pageId: "9999999999" },
        idempotencyKey: "wrong-page",
        caption: "Should not publish",
      }),
    (error: unknown) =>
      error instanceof Error &&
      "envelope" in error &&
      error.envelope !== null &&
      typeof error.envelope === "object" &&
      "code" in error.envelope &&
      error.envelope.code === "forbidden",
  );
  assert.equal(calls.filter((call) => call.method === "POST").length, 0);
});

test("Facebook publish gate blocks before token lookup or provider HTTP", async () => {
  const { provider, credential, calls } = await facebookProvider([], () => {
    throw new Error("publish blocked");
  });
  await assert.rejects(
    () =>
      provider.initializePublication({
        workspaceId: WS,
        credential,
        source: source("video"),
        primaryAsset: asset("video"),
        assetUrl: "https://cdn.example.test/signed/reel.mp4",
        destination: destination("reel"),
        idempotencyKey: "blocked",
      }),
    /publish blocked/,
  );
  assert.equal(calls.length, 0);
});

test("Facebook video status remains processing while publishing has not started", async () => {
  const { provider, credential } = await facebookProvider([
    { method: "GET", pathIncludes: `/${reelStart.video_id}`, body: processingStatus },
  ]);
  const result = await provider.getPublicationStatus(
    credential,
    `facebook:reel:${PAGE_ID}:${reelStart.video_id}`,
  );
  assert.deepEqual(result, { providerPostId: null, state: "processing", error: null });
});

test("Facebook rejects an unexpected Reel upload host before transfer", async () => {
  const poisonedStart = {
    ...reelStart,
    upload_url: `https://attacker.example/video-upload/v22.0/${reelStart.video_id}`,
  };
  const { provider, credential, calls } = await facebookProvider([
    { method: "POST", pathIncludes: `/${PAGE_ID}/video_reels`, body: poisonedStart },
  ]);
  await assert.rejects(() =>
    provider.initializePublication({
      workspaceId: WS,
      credential,
      source: source("video"),
      primaryAsset: asset("video"),
      assetUrl: "https://cdn.example.test/signed/reel.mp4",
      destination: destination("reel"),
      idempotencyKey: "bad-upload-host",
    }),
  );
  assert.equal(calls.some((call) => call.url.includes("attacker.example")), false);
});
