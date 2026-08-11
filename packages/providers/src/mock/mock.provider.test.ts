import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  ConnectedAccount,
  ConnectedAccountId,
  UserId,
  WorkspaceId,
  SourceContentId,
  DestinationSettings,
} from "@repurpose/contracts";
import { PROVIDER_CAPABILITIES } from "@repurpose/contracts";
import { createMockProvider, createNotImplementedProvider } from "./mock.provider";

const workspaceId = "ws-1" as WorkspaceId;
const userId = "user-1" as UserId;

test("mock.describeCapabilities matches shared matrix (never claims more)", () => {
  const p = createMockProvider({ id: "instagram" });
  assert.deepEqual(p.describeCapabilities(), PROVIDER_CAPABILITIES.instagram);
});

test("mock.startAuthorization returns a state and authorize URL", async () => {
  const p = createMockProvider();
  const r = await p.startAuthorization({
    workspaceId,
    userId,
    returnTo: "/settings",
    redirectUri: "https://app.local/oauth/instagram/callback",
  });
  assert.match(r.state, /^mock-state-/);
  assert.match(r.authorizeUrl, /^https:\/\/mock\.local\//);
});

test("mock.publish returns a synthetic providerPostId in published state", async () => {
  const p = createMockProvider();
  const cred = await p.completeAuthorization({
    workspaceId,
    userId,
    state: "s",
    code: "c",
    redirectUri: "https://app.local/oauth/instagram/callback",
  });
  const dest: DestinationSettings = {
    provider: "instagram",
    publishAs: "reel",
    firstComment: null,
    templateId: null,
  };
  const init = await p.initializePublication({
    workspaceId,
    credential: cred,
    source: {
      id: "src-1" as SourceContentId,
      workspaceId,
      origin: { kind: "upload" },
      title: null,
      caption: null,
      mediaKind: "video",
      primaryAssetId: null,
      ingestedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    } as never,
    primaryAsset: null,
    assetUrl: "https://cdn.local/mock.mp4",
    destination: dest,
    idempotencyKey: "idem-1",
  });
  const publish = await p.publish({
    workspaceId,
    credential: cred,
    containerId: init.containerId,
    destination: dest,
    idempotencyKey: "idem-1",
  });
  assert.equal(publish.state, "published");
  assert.match(publish.providerPostId ?? "", /^mock-post-/);
});

test("mock.verifyConnection returns ok", async () => {
  const p = createMockProvider();
  const account: ConnectedAccount = {
    id: "acc-1" as ConnectedAccountId,
    workspaceId,
    provider: "instagram",
    externalId: "ext",
    handle: "h",
    displayName: null,
    avatarUrl: null,
    scopes: [],
    status: "active",
    expiresAt: null,
    needsReauth: false,
    lastVerifiedAt: null,
    createdAt: new Date().toISOString(),
  };
  const cred = await p.completeAuthorization({
    workspaceId,
    userId,
    state: "s",
    code: "c",
    redirectUri: "https://app.local/oauth/instagram/callback",
  });
  const r = await p.verifyConnection(account, cred);
  assert.equal(r.ok, true);
});

test("mock.handleWebhookEvent builds a dedupe key from id header", async () => {
  const p = createMockProvider({ id: "instagram" });
  const r = await p.handleWebhookEvent({
    rawBody: new TextEncoder().encode("{}"),
    headers: { "x-delivery-id": "delivery-1" },
  });
  assert.equal(r.dedupeKey, "instagram:id:delivery-1");
});

test("not-implemented sentinel throws with envelope", async () => {
  const p = createNotImplementedProvider("tiktok");
  await assert.rejects(
    () =>
      p.startAuthorization({
        workspaceId,
        userId,
        returnTo: "/",
        redirectUri: "https://app.local/oauth/tiktok/callback",
      }),
    (err: unknown) => err instanceof Error && err.message.includes("not implemented"),
  );
});
