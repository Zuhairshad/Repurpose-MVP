import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import type {
  MediaAsset,
  MediaAssetId,
  SourceContent,
  SourceContentId,
  UserId,
  WorkspaceId,
} from "@repurpose/contracts";
import { createInMemoryVault } from "@repurpose/token-vault";
import type { VaultRef } from "@repurpose/token-vault";

import { createInMemoryOAuthStore } from "../core/oauth-state";
import { createMetaProvider } from "./provider";
import { createFakeMetaHttp } from "./fake-http";

const KEY_HEX = "a".repeat(64);
const WS = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const USER = "00000000-0000-0000-0000-000000000010" as UserId;
const REDIRECT = "https://app.local/api/oauth/instagram/callback";
const IG_USER_ID = "17841400000000001";

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/meta");
const fx = <T>(name: string): T =>
  JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8")) as T;

const oauth = fx<{ shortLivedToken: unknown; longLivedToken: unknown }>("oauth.json");
const me = fx<{ id: string; name: string }>("me.json");
const perms = fx("permissions.granted.json");
const accounts = fx("accounts.json");
const publish = fx<{
  createReelContainer: { id: string };
  createVideoFeedContainer: { id: string };
  createImageContainer: { id: string };
  containerInProgress: unknown;
  containerFinished: unknown;
  containerError: unknown;
  publishResult: { id: string };
  firstCommentResult: unknown;
}>("publish.json");
const mediaList = fx<{ data: unknown[]; paging?: unknown }>("media.list.json");
const mediaDetail = fx<{ id: string; media_url: string }>("media.detail.json");

function baseOauthRoutes() {
  return [
    { method: "GET" as const, pathIncludes: "/oauth/access_token", queryIncludes: "code=", body: oauth.shortLivedToken },
    { method: "GET" as const, pathIncludes: "/oauth/access_token", queryIncludes: "grant_type=fb_exchange_token", body: oauth.longLivedToken },
    { method: "GET" as const, pathIncludes: "/me/permissions", body: perms },
    { method: "GET" as const, pathIncludes: "/me/accounts", body: accounts },
    { method: "GET" as const, pathIncludes: "/me", body: me },
  ];
}

/** Build a provider preloaded with a valid credential (no explicit OAuth in each test). */
async function makeProviderWithCred(extraRoutes: unknown[] = []) {
  // extraRoutes first so more-specific test routes beat baseOauth's `/me` prefix
  // match (which is a substring of `/{ig-user-id}/media`).
  const routes = [...extraRoutes, ...baseOauthRoutes()];
  const { http, calls } = createFakeMetaHttp(routes as never);
  const store = createInMemoryOAuthStore();
  const vault = createInMemoryVault(KEY_HEX);
  const gate = () => {}; // publish gate disabled for tests
  const provider = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store,
    vault,
    http,
    containerPollIntervalMs: 0,
    containerPollMaxAttempts: 4,
    assertCanPublish: gate,
  });
  const start = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/",
    redirectUri: REDIRECT,
  });
  const cred = await provider.completeAuthorization({
    workspaceId: WS,
    userId: USER,
    state: start.state,
    code: "c",
    redirectUri: REDIRECT,
  });
  // Overwrite externalId to a real IG business account id for publish tests.
  const withIg = { ...cred, externalId: IG_USER_ID };
  return { provider, cred: withIg, calls };
}

function fakeSource(kind: "video" | "image" = "video"): SourceContent {
  return {
    id: "src-1" as SourceContentId,
    workspaceId: WS,
    origin: { kind: "upload" },
    title: null,
    caption: null,
    mediaKind: kind,
    primaryAssetId: null,
    ingestedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
}

function fakeAsset(kind: "video" | "image" = "video"): MediaAsset {
  return {
    id: "asset-1" as MediaAssetId,
    workspaceId: WS,
    sourceContentId: null,
    kind,
    storageKey: "transformed/reel-1.mp4",
    mimeType: kind === "video" ? "video/mp4" : "image/jpeg",
    bytes: 100_000,
    width: 1080,
    height: 1920,
    durationMs: 15_000,
    aspectRatio: "9:16",
    checksum: "sha256:deadbeef",
    createdAt: new Date().toISOString(),
  };
}

test("initializePublication (reel) POSTs REELS container and returns id", async () => {
  const { provider, cred, calls } = await makeProviderWithCred([
    { method: "POST", pathIncludes: `/${IG_USER_ID}/media`, body: publish.createReelContainer },
  ]);
  const result = await provider.initializePublication({
    workspaceId: WS,
    credential: cred,
    source: fakeSource("video"),
    primaryAsset: fakeAsset("video"),
    assetUrl: "https://cdn.local/signed/reel.mp4",
    destination: {
      provider: "instagram",
      publishAs: "reel",
      firstComment: null,
      templateId: null,
    },
    idempotencyKey: "idem-1",
    caption: "hello reel",
  });
  assert.equal(result.containerId, publish.createReelContainer.id);
  assert.equal(result.requiresUpload, false);
  const containerPost = calls.find(
    (c) => c.method === "POST" && c.url.includes(`/${IG_USER_ID}/media`),
  );
  assert.ok(containerPost, "should have POSTed to /media");
});

test("initializePublication (feed video) uses VIDEO media_type", async () => {
  const { provider, cred } = await makeProviderWithCred([
    { method: "POST", pathIncludes: `/${IG_USER_ID}/media`, body: publish.createVideoFeedContainer },
  ]);
  const result = await provider.initializePublication({
    workspaceId: WS,
    credential: cred,
    source: fakeSource("video"),
    primaryAsset: fakeAsset("video"),
    assetUrl: "https://cdn.local/signed/video.mp4",
    destination: {
      provider: "instagram",
      publishAs: "feed",
      firstComment: null,
      templateId: null,
    },
    idempotencyKey: "idem-2",
  });
  assert.equal(result.containerId, publish.createVideoFeedContainer.id);
});

test("initializePublication throws publish_disabled when gate rejects", async () => {
  const routes = [...baseOauthRoutes()];
  const { http } = createFakeMetaHttp(routes as never);
  const provider = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault: createInMemoryVault(KEY_HEX),
    http,
    containerPollIntervalMs: 0,
    assertCanPublish: () => {
      const err = new Error("publish blocked") as Error & { envelope?: { code: string } };
      err.envelope = { code: "publish_disabled" } as never;
      throw err;
    },
  });
  const start = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/",
    redirectUri: REDIRECT,
  });
  const cred = await provider.completeAuthorization({
    workspaceId: WS,
    userId: USER,
    state: start.state,
    code: "c",
    redirectUri: REDIRECT,
  });
  await assert.rejects(
    () =>
      provider.initializePublication({
        workspaceId: WS,
        credential: { ...cred, externalId: IG_USER_ID },
        source: fakeSource(),
        primaryAsset: fakeAsset(),
        assetUrl: "https://cdn.local/x.mp4",
        destination: {
          provider: "instagram",
          publishAs: "reel",
          firstComment: null,
          templateId: null,
        },
        idempotencyKey: "idem-x",
      }),
    /publish blocked|publish_disabled/,
  );
});

test("publish polls container until FINISHED then publishes and returns providerPostId", async () => {
  let statusCalls = 0;
  const { provider, cred } = await makeProviderWithCred([
    // status polls: first IN_PROGRESS, then FINISHED
    {
      method: "GET",
      pathIncludes: "/cont-777000000001",
      body: (() => publish.containerInProgress)(), // static — dispatcher uses same route
    },
  ]);
  // Rebuild with dynamic status: use a route that returns different bodies on each call.
  // Simpler: preload two matching routes; dispatcher picks first match every time — so we
  // instead build a custom http that returns IN_PROGRESS on first N calls then FINISHED.
  const dynamicHttp = async (input: string | URL, init?: { method?: string }) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "GET" && url.includes("/cont-777000000001")) {
      statusCalls++;
      const body = statusCalls === 1 ? publish.containerInProgress : publish.containerFinished;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (method === "POST" && url.includes(`/${IG_USER_ID}/media_publish`)) {
      return new Response(JSON.stringify(publish.publishResult), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: { message: "no route", code: 0 } }), {
      status: 599,
    });
  };
  const provider2 = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault: createInMemoryVault(KEY_HEX),
    http: dynamicHttp as never,
    containerPollIntervalMs: 0,
    containerPollMaxAttempts: 5,
    assertCanPublish: () => {},
  });
  // Manually seal a token in the provider's vault by using its OAuth flow —
  // simpler: reuse `cred` from the outer factory and hand the same vault instance in.
  // For this test we just call `publish` and trust the provider — but the vault
  // lookup uses cred.vaultRef which is bound to the OTHER vault. Rebuild:
  const vault = createInMemoryVault(KEY_HEX);
  const sealed = await vault.put("LONG-USER-TOKEN-fixture", { workspaceId: WS });
  const cred2 = {
    ...cred,
    vaultRef: sealed.ref as VaultRef,
  };
  const provider3 = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault,
    http: dynamicHttp as never,
    containerPollIntervalMs: 0,
    containerPollMaxAttempts: 5,
    assertCanPublish: () => {},
  });
  void provider2;

  const result = await provider3.publish({
    workspaceId: WS,
    credential: cred2,
    containerId: "cont-777000000001",
    destination: {
      provider: "instagram",
      publishAs: "reel",
      firstComment: null,
      templateId: null,
    },
    idempotencyKey: "idem-1",
  });
  assert.equal(result.state, "published");
  assert.equal(result.providerPostId, publish.publishResult.id);
  assert.equal(statusCalls, 2);
});

test("publish returns processing state when container never finishes within poll budget", async () => {
  const vault = createInMemoryVault(KEY_HEX);
  const sealed = await vault.put("t", { workspaceId: WS });
  const http = async () =>
    new Response(JSON.stringify(publish.containerInProgress), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  const provider = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault,
    http: http as never,
    containerPollIntervalMs: 0,
    containerPollMaxAttempts: 3,
    assertCanPublish: () => {},
  });
  const result = await provider.publish({
    workspaceId: WS,
    credential: {
      vaultRef: sealed.ref as VaultRef,
      externalId: IG_USER_ID,
      handle: "test",
      displayName: null,
      avatarUrl: null,
      grantedScopes: [],
      expiresAt: null,
    },
    containerId: "cont-x",
    destination: {
      provider: "instagram",
      publishAs: "reel",
      firstComment: null,
      templateId: null,
    },
    idempotencyKey: "idem-p",
  });
  assert.equal(result.state, "processing");
  assert.equal(result.providerPostId, null);
});

test("publish surfaces container ERROR as provider_error", async () => {
  const vault = createInMemoryVault(KEY_HEX);
  const sealed = await vault.put("t", { workspaceId: WS });
  const http = async () =>
    new Response(JSON.stringify(publish.containerError), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  const provider = createMetaProvider({
    provider: "instagram",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault,
    http: http as never,
    containerPollIntervalMs: 0,
    containerPollMaxAttempts: 3,
    assertCanPublish: () => {},
  });
  await assert.rejects(
    () =>
      provider.publish({
        workspaceId: WS,
        credential: {
          vaultRef: sealed.ref as VaultRef,
          externalId: IG_USER_ID,
          handle: "h",
          displayName: null,
          avatarUrl: null,
          grantedScopes: [],
          expiresAt: null,
        },
        containerId: "cont-x",
        destination: {
          provider: "instagram",
          publishAs: "reel",
          firstComment: null,
          templateId: null,
        },
        idempotencyKey: "idem-e",
    }),
    (err: unknown) => {
      const e = err as Error & { envelope?: { code?: string } };
      assert.equal(e.envelope?.code, "provider_error");
      assert.doesNotMatch(JSON.stringify(e.envelope), /Media upload failed/);
      return true;
    },
  );
});

test("listSourceContent (instagram) hits /{ig-user-id}/media with cursor", async () => {
  const { provider, cred, calls } = await makeProviderWithCred([
    { method: "GET", pathIncludes: `/${IG_USER_ID}/media`, body: mediaList },
  ]);
  const page = await provider.listSourceContent(cred, {
    workspaceId: WS,
    cursor: "OLD_CURSOR",
    limit: 10,
    since: null,
  });
  assert.equal(page.nextCursor, "MjU");
  assert.equal(page.items.length, 2);
  assert.deepEqual(page.items.map((item) => item.mediaKind), ["video", "image"]);
  assert.equal(page.items[0]?.workspaceId, WS);
  assert.equal(page.items[0]?.origin.kind, "provider");
  assert.doesNotMatch(JSON.stringify(page.items), /media_url|ttl=short/);
  const mediaCall = calls.find((c) => c.url.includes(`/${IG_USER_ID}/media`));
  assert.ok(mediaCall);
  assert.ok(mediaCall!.url.includes("after=OLD_CURSOR"));
});

test("fetchSourceAsset returns descriptor with fresh media_url and 5-min expiry", async () => {
  const { provider, cred } = await makeProviderWithCred([
    { method: "GET", pathIncludes: `/${mediaDetail.id}`, body: mediaDetail },
  ]);
  const asset = await provider.fetchSourceAsset(cred, mediaDetail.id);
  assert.equal(asset.descriptor.url, mediaDetail.media_url);
  assert.ok(asset.descriptor.expiresAt);
});

test("validateDestination throws on provider mismatch", async () => {
  const { provider } = await makeProviderWithCred();
  await assert.rejects(() =>
    provider.validateDestination({
      provider: "tiktok",
      privacyLevel: "self_only",
      allowComments: true,
      allowDuet: true,
      allowStitch: true,
      templateId: null,
    } as never),
  );
});
