import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type {
  ConnectedAccount,
  ConnectedAccountId,
  MediaAsset,
  MediaAssetId,
  SourceContent,
  SourceContentId,
  UserId,
  WorkspaceId,
} from "@repurpose/contracts";
import { createInMemoryVault } from "@repurpose/token-vault";

import { createInMemoryOAuthStore } from "../core/oauth-state";
import type { ProviderCredentialRef } from "../core/types";
import { createFakeTikTokHttp, type FakeTikTokRoute } from "./fake-http";
import { serializeTikTokToken, type TikTokTokenEnvelope } from "./oauth";
import { createTikTokProvider } from "./provider";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/tiktok");
const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;
const oauth = fixture<unknown>("oauth.json");
const me = fixture<unknown>("me.json");
const creatorInfo = fixture<unknown>("creator_info.json");
const publishInit = fixture<{ direct_post: unknown }>("publish_init.json");
const publishStatus = fixture<{ published: unknown; failed: unknown }>("publish_status.json");
const videosList = fixture<unknown>("videos_list.json");

const KEY_HEX = "a".repeat(64);
const WS = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const USER = "00000000-0000-0000-0000-000000000010" as UserId;
const REDIRECT = "https://app.local/api/oauth/tiktok/callback";
const NOW = new Date("2026-08-11T11:30:00.000Z");
const APP = { clientKey: "CLIENT-KEY", clientSecret: "CLIENT-SECRET", redirectUri: REDIRECT };
const TOKEN: TikTokTokenEnvelope = {
  accessToken: "fixture-access",
  refreshToken: "fixture-refresh",
  accessTokenExpiresAt: "2026-08-12T11:30:00.000Z",
  refreshTokenExpiresAt: "2027-08-11T11:30:00.000Z",
  openId: "open-id-fixture-001",
  scopes: ["user.info.basic", "video.list", "video.publish", "video.upload"],
};

test("Login Kit state is bound server-side and token exchange never puts secrets in URLs", async () => {
  const fake = createFakeTikTokHttp([
    { method: "POST", path: "/v2/oauth/token/", body: oauth },
    {
      method: "GET",
      path: "/v2/user/info/?fields=open_id,avatar_url,display_name",
      body: me,
    },
  ]);
  const vault = createInMemoryVault(KEY_HEX);
  const store = createInMemoryOAuthStore(() => NOW);
  const provider = createTikTokProvider({
    app: APP,
    store,
    vault,
    http: fake.http,
    now: () => NOW,
  });

  const started = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/connections",
    redirectUri: REDIRECT,
  });
  const authorizeUrl = new URL(started.authorizeUrl);
  assert.equal(authorizeUrl.hostname, "www.tiktok.com");
  assert.equal(authorizeUrl.searchParams.get("state"), started.state);
  assert.equal(authorizeUrl.searchParams.get("client_key"), APP.clientKey);
  assert.equal(authorizeUrl.searchParams.get("code_challenge"), null);
  assert.match(authorizeUrl.searchParams.get("scope") ?? "", /video\.publish/);

  const credential = await provider.completeAuthorization({
    workspaceId: WS,
    userId: USER,
    state: started.state,
    code: "fixture-code",
    redirectUri: REDIRECT,
  });
  assert.equal(credential.externalId, "open-id-fixture-001");
  assert.equal(credential.handle, "Fixture Creator");
  assert.deepEqual(credential.grantedScopes, TOKEN.scopes);
  assert.doesNotMatch(fake.calls[0]!.url, /fixture-code|CLIENT-SECRET/);
  assert.match(fake.calls[0]!.body ?? "", /grant_type=authorization_code/);
  const sealedEnvelope = await vault.get(credential.vaultRef);
  assert.match(sealedEnvelope, /act\.tiktok\.fixture\.access/);
  assert.notEqual(sealedEnvelope, "act.tiktok.fixture.access");
});

test("callback rejects a redirect URI that differs from the stored exact URI", async () => {
  const fake = createFakeTikTokHttp([]);
  const provider = createTikTokProvider({
    app: APP,
    store: createInMemoryOAuthStore(() => NOW),
    vault: createInMemoryVault(KEY_HEX),
    http: fake.http,
    now: () => NOW,
  });
  const started = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/",
    redirectUri: REDIRECT,
  });
  await assert.rejects(
    () =>
      provider.completeAuthorization({
        workspaceId: WS,
        userId: USER,
        state: started.state,
        code: "fixture-code",
        redirectUri: `${REDIRECT}/wrong`,
      }),
    (error: unknown) => envelopeCode(error) === "forbidden",
  );
  assert.equal(fake.calls.length, 0);
});

test("missing TikTok disclosure resolver fails before vault or network access", async () => {
  const { provider, credential, calls } = await providerWithCredential([]);
  await assert.rejects(
    () => provider.initializePublication(publicationInput(credential)),
    (error: unknown) => envelopeCode(error) === "not_implemented",
  );
  assert.equal(calls.length, 0);
});

test("publish-mode gate runs before disclosure, credential, creator-info, or init", async () => {
  const fake = createFakeTikTokHttp([]);
  const vault = createInMemoryVault(KEY_HEX);
  const stored = await vault.put(serializeTikTokToken(TOKEN), { workspaceId: WS });
  const credential = credentialFrom(stored.ref);
  const provider = createTikTokProvider({
    app: APP,
    store: createInMemoryOAuthStore(() => NOW),
    vault,
    http: fake.http,
    now: () => NOW,
    resolvePostSafety: async () => ({
      commercialContent: "none",
      isAiGenerated: false,
      contentPostingConsentAcknowledged: true,
    }),
    assertCanPublish: () => {
      throw envelopeError("publish_disabled");
    },
  });
  await assert.rejects(
    () => provider.initializePublication(publicationInput(credential)),
    (error: unknown) => envelopeCode(error) === "publish_disabled",
  );
  assert.equal(fake.calls.length, 0);
});

test("Direct Post queries creator-info immediately before init and reconciles status", async () => {
  const { provider, credential, calls } = await providerWithCredential(
    [
      {
        method: "POST",
        path: "/v2/post/publish/creator_info/query/",
        body: creatorInfo,
      },
      {
        method: "POST",
        path: "/v2/post/publish/video/init/",
        body: publishInit.direct_post,
      },
      {
        method: "POST",
        path: "/v2/post/publish/status/fetch/",
        body: publishStatus.published,
      },
    ],
    true,
  );
  const initialized = await provider.initializePublication(publicationInput(credential));
  assert.equal(initialized.containerId, "v_pub_file~v2.123456789");
  assert.deepEqual(
    calls.map((call) => new URL(call.url).pathname),
    ["/v2/post/publish/creator_info/query/", "/v2/post/publish/video/init/"],
  );
  const published = await provider.publish({
    workspaceId: WS,
    credential,
    containerId: initialized.containerId,
    destination: publicationInput(credential).destination,
    idempotencyKey: "publish-fixture",
  });
  assert.equal(published.state, "processing");
  assert.equal(calls.length, 2, "publish must not repeat TikTok Direct Post init");

  const status = await provider.getPublicationStatus(credential, initialized.containerId);
  assert.equal(status.state, "published");
  assert.equal(status.providerPostId, "7412345678901234567");
});

test("failed publish status does not retain the raw provider reason", async () => {
  const { provider, credential } = await providerWithCredential([{
    method: "POST",
    path: "/v2/post/publish/status/fetch/",
    body: publishStatus.failed,
  }]);

  const status = await provider.getPublicationStatus(credential, "v_pub_file~v2.failed");
  assert.equal(status.state, "failed");
  assert.equal(status.error?.code, "provider_error");
  assert.doesNotMatch(JSON.stringify(status.error), /video_pull_failed/);
});

test("source listing maps cursor and provider metadata into workspace-bound content", async () => {
  const fields = "id,create_time,cover_image_url,share_url,video_description,duration,height,width,title";
  const { provider, credential, calls } = await providerWithCredential([
    { method: "POST", path: `/v2/video/list/?fields=${fields}`, body: videosList },
  ]);
  const page = await provider.listSourceContent(credential, {
    workspaceId: WS,
    cursor: null,
    limit: 50,
    since: "2026-08-11T00:00:00.000Z",
  });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]!.workspaceId, WS);
  assert.equal(page.items[0]!.origin.kind, "provider");
  assert.equal(page.nextCursor, "1786447800000");
  const body = JSON.parse(calls[0]!.body ?? "null") as { max_count?: number };
  assert.equal(body.max_count, 20);
});

test("connection verification rejects a different TikTok identity", async () => {
  const { provider, credential } = await providerWithCredential([
    {
      method: "GET",
      path: "/v2/user/info/?fields=open_id,avatar_url,display_name",
      body: me,
    },
  ]);
  const account: ConnectedAccount = {
    id: "account-tiktok" as ConnectedAccountId,
    workspaceId: WS,
    provider: "tiktok",
    externalId: "other-open-id",
    handle: "other",
    displayName: "Other",
    avatarUrl: null,
    scopes: TOKEN.scopes,
    status: "active",
    expiresAt: TOKEN.accessTokenExpiresAt,
    needsReauth: false,
    lastVerifiedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
  };
  const result = await provider.verifyConnection(account, credential);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "conflict");
});

async function providerWithCredential(
  routes: readonly FakeTikTokRoute[],
  withSafety = false,
) {
  const fake = createFakeTikTokHttp(routes);
  const vault = createInMemoryVault(KEY_HEX);
  const stored = await vault.put(serializeTikTokToken(TOKEN), { workspaceId: WS });
  const provider = createTikTokProvider({
    app: APP,
    store: createInMemoryOAuthStore(() => NOW),
    vault,
    http: fake.http,
    now: () => NOW,
    audited: false,
    verifiedMediaUrlPrefixes: ["https://media.example.test/tiktok/"],
    resolvePostSafety: withSafety
      ? async () => ({
          commercialContent: "none",
          isAiGenerated: false,
          contentPostingConsentAcknowledged: true,
        })
      : undefined,
    assertCanPublish: () => {},
  });
  return { provider, credential: credentialFrom(stored.ref), calls: fake.calls };
}

function credentialFrom(vaultRef: ProviderCredentialRef["vaultRef"]): ProviderCredentialRef {
  return {
    vaultRef,
    externalId: TOKEN.openId,
    handle: "fixture_creator",
    displayName: "Fixture Creator",
    avatarUrl: null,
    grantedScopes: TOKEN.scopes,
    expiresAt: TOKEN.accessTokenExpiresAt,
  };
}

function publicationInput(credential: ProviderCredentialRef) {
  const source: SourceContent = {
    id: "source-tiktok" as SourceContentId,
    workspaceId: WS,
    origin: { kind: "upload" },
    title: "Fixture",
    caption: "Fixture caption",
    mediaKind: "video",
    primaryAssetId: null,
    ingestedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
  };
  const asset: MediaAsset = {
    id: "asset-tiktok" as MediaAssetId,
    workspaceId: WS,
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
    createdAt: NOW.toISOString(),
  };
  return {
    workspaceId: WS,
    credential,
    source,
    primaryAsset: asset,
    assetUrl: "https://media.example.test/tiktok/signed/video.mp4?token=fixture",
    destination: {
      provider: "tiktok" as const,
      privacyLevel: "self_only" as const,
      allowComments: true,
      allowDuet: true,
      allowStitch: true,
      templateId: null,
    },
    idempotencyKey: "init-fixture",
    caption: "Fixture caption",
  };
}

function envelopeError(code: string): Error & { envelope: { code: string } } {
  const error = new Error(code) as Error & { envelope: { code: string } };
  error.envelope = { code };
  return error;
}

function envelopeCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const envelope = Reflect.get(error, "envelope");
  if (!envelope || typeof envelope !== "object") return undefined;
  const code = Reflect.get(envelope, "code");
  return typeof code === "string" ? code : undefined;
}
