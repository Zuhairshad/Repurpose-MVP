import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import type { UserId, WorkspaceId, ConnectedAccount, ConnectedAccountId } from "@repurpose/contracts";
import { createInMemoryVault } from "@repurpose/token-vault";

import { createInMemoryOAuthStore } from "../core/oauth-state";
import { createMetaProvider } from "./provider";
import { createFakeMetaHttp } from "./fake-http";

const KEY_HEX = "a".repeat(64);
const WS = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const USER = "00000000-0000-0000-0000-000000000010" as UserId;
const REDIRECT = "https://app.local/api/oauth/instagram/callback";

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/meta");
function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8"));
}

const oauth = loadFixture("oauth.json") as {
  shortLivedToken: unknown;
  longLivedToken: unknown;
  authError_badCode: unknown;
};
const me = loadFixture("me.json") as { id: string; name: string };
const permsGranted = loadFixture("permissions.granted.json");
const permsMissing = loadFixture("permissions.missing_publish.json");
const accounts = loadFixture("accounts.json") as {
  data: Array<{ id: string; name: string; instagram_business_account?: { id: string } }>;
};

function happyRoutes() {
  return [
    // Short-lived exchange (no grant_type param)
    {
      method: "GET" as const,
      pathIncludes: "/oauth/access_token",
      queryIncludes: "code=",
      body: oauth.shortLivedToken,
    },
    // Long-lived exchange
    {
      method: "GET" as const,
      pathIncludes: "/oauth/access_token",
      queryIncludes: "grant_type=fb_exchange_token",
      body: oauth.longLivedToken,
    },
    { method: "GET" as const, pathIncludes: "/me/permissions", body: permsGranted },
    { method: "GET" as const, pathIncludes: "/me/accounts", body: accounts },
    { method: "GET" as const, pathIncludes: "/me", body: me },
  ];
}

function makeStack(routes = happyRoutes()) {
  const { http, calls } = createFakeMetaHttp(routes);
  const store = createInMemoryOAuthStore();
  const vault = createInMemoryVault(KEY_HEX);
  const provider = createMetaProvider({
    provider: "instagram",
    app: { appId: "APP-ID", appSecret: "APP-SECRET", redirectUri: REDIRECT },
    store,
    vault,
    http,
  });
  return { provider, store, vault, http, calls };
}

test("startAuthorization writes state to store and returns dialog URL with PKCE + scope", async () => {
  const { provider, store } = makeStack();
  const r = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/settings",
    redirectUri: REDIRECT,
  });
  const url = new URL(r.authorizeUrl);
  assert.equal(url.hostname, "www.facebook.com");
  assert.equal(url.pathname, "/v22.0/dialog/oauth");
  assert.equal(url.searchParams.get("state"), r.state);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.ok(url.searchParams.get("scope")?.includes("instagram_content_publish"));
  // State must be retrievable+consumable exactly once
  const consumed = await store.consume(r.state);
  assert.equal(consumed.workspaceId, WS);
  assert.equal(consumed.userId, USER);
  assert.equal(consumed.provider, "instagram");
});

test("completeAuthorization exchanges code, seals long-lived token, returns credential", async () => {
  const { provider, vault } = makeStack();
  const start = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/settings",
    redirectUri: REDIRECT,
  });
  const cred = await provider.completeAuthorization({
    workspaceId: WS,
    userId: USER,
    state: start.state,
    code: "OAUTH-CALLBACK-CODE",
    redirectUri: REDIRECT,
  });
  assert.equal(cred.externalId, me.id);
  assert.equal(cred.handle, me.name);
  assert.ok(cred.grantedScopes.includes("instagram_content_publish"));
  const raw = await vault.get(cred.vaultRef);
  assert.equal(raw, "LONG-USER-TOKEN-fixture");
});

test("completeAuthorization rejects wrong-user callback (state bound to different user)", async () => {
  const { provider } = makeStack();
  const start = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/",
    redirectUri: REDIRECT,
  });
  await assert.rejects(
    () =>
      provider.completeAuthorization({
        workspaceId: WS,
        userId: "00000000-0000-0000-0000-000000000099" as UserId,
        state: start.state,
        code: "OAUTH-CALLBACK-CODE",
        redirectUri: REDIRECT,
      }),
    (err: unknown) => {
      const e = err as Error & { envelope?: { code?: string } };
      return e.envelope?.code === "forbidden";
    },
  );
});

test("completeAuthorization refuses replayed state", async () => {
  const { provider } = makeStack();
  const start = await provider.startAuthorization({
    workspaceId: WS,
    userId: USER,
    returnTo: "/",
    redirectUri: REDIRECT,
  });
  await provider.completeAuthorization({
    workspaceId: WS,
    userId: USER,
    state: start.state,
    code: "CODE1",
    redirectUri: REDIRECT,
  });
  await assert.rejects(() =>
    provider.completeAuthorization({
      workspaceId: WS,
      userId: USER,
      state: start.state,
      code: "CODE2",
      redirectUri: REDIRECT,
    }),
  );
});

test("describeGrantedScopes surfaces declined scopes as missing", async () => {
  const routes = happyRoutes().map((r) =>
    r.pathIncludes === "/me/permissions" ? { ...r, body: permsMissing } : r,
  );
  const { provider } = makeStack(routes);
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
    code: "CODE",
    redirectUri: REDIRECT,
  });
  assert.ok(!cred.grantedScopes.includes("instagram_content_publish"));
  // grantedScopes is populated at completeAuthorization time; describeGrantedScopes
  // returns the cached list on the credential.
  const scopes = await provider.describeGrantedScopes(cred);
  assert.ok(!scopes.includes("instagram_content_publish"));
});

test("discoverIdentities (instagram) only returns Pages with IG business link", async () => {
  const { provider } = makeStack();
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
    code: "CODE",
    redirectUri: REDIRECT,
  });
  const ids = await provider.discoverIdentities(cred);
  assert.equal(ids.length, 1);
  assert.equal(ids[0]!.externalId, "17841400000000001");
  assert.equal(ids[0]!.role, "IG_BUSINESS_LINK");
});

test("discoverIdentities (facebook) returns every Page", async () => {
  const { http } = createFakeMetaHttp(happyRoutes());
  const provider = createMetaProvider({
    provider: "facebook",
    app: { appId: "A", appSecret: "S", redirectUri: REDIRECT },
    store: createInMemoryOAuthStore(),
    vault: createInMemoryVault(KEY_HEX),
    http,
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
    code: "CODE",
    redirectUri: REDIRECT,
  });
  const ids = await provider.discoverIdentities(cred);
  assert.equal(ids.length, 2);
  assert.deepEqual(
    ids.map((i) => i.externalId).sort(),
    ["1111111111", "2222222222"],
  );
});

test("verifyConnection ok when /me responds", async () => {
  const { provider } = makeStack();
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
    code: "CODE",
    redirectUri: REDIRECT,
  });
  const account: ConnectedAccount = {
    id: "acc-1" as ConnectedAccountId,
    workspaceId: WS,
    provider: "instagram",
    externalId: cred.externalId,
    handle: cred.handle,
    displayName: cred.displayName,
    avatarUrl: null,
    scopes: cred.grantedScopes,
    status: "active",
    expiresAt: cred.expiresAt,
    needsReauth: false,
    lastVerifiedAt: null,
    createdAt: new Date().toISOString(),
  };
  const r = await provider.verifyConnection(account, cred);
  assert.equal(r.ok, true);
});

test("completeAuthorization normalizes graph OAuthException code 100 into ErrorEnvelope", async () => {
  const routes = [
    {
      method: "GET" as const,
      pathIncludes: "/oauth/access_token",
      queryIncludes: "code=",
      status: 400,
      body: oauth.authError_badCode,
    },
  ];
  const { provider } = makeStack(routes);
  const start = await provider.startAuthorization({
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
        state: start.state,
        code: "bad",
        redirectUri: REDIRECT,
      }),
    (err: unknown) => {
      const e = err as Error & { envelope?: { code?: string } };
      return typeof e.envelope?.code === "string";
    },
  );
});
