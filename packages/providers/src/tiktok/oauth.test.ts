import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type { WorkspaceId } from "@repurpose/contracts";
import { createInMemoryVault } from "@repurpose/token-vault";

import { createFakeTikTokHttp } from "./fake-http";
import {
  freshTikTokToken,
  parseTikTokToken,
  serializeTikTokToken,
  type TikTokTokenEnvelope,
} from "./oauth";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/tiktok");
const oauth = JSON.parse(readFileSync(join(FIXTURES, "oauth.json"), "utf8")) as unknown;
const NOW = new Date("2026-08-11T11:30:00.000Z");
const APP = {
  clientKey: "CLIENT-KEY",
  clientSecret: "CLIENT-SECRET",
  redirectUri: "https://app.local/api/oauth/tiktok/callback",
};

test("freshTikTokToken rotates an expired access token under the vault lock", async () => {
  const vault = createInMemoryVault("a".repeat(64));
  const expired: TikTokTokenEnvelope = {
    accessToken: "expired-access",
    refreshToken: "valid-refresh",
    accessTokenExpiresAt: "2026-08-11T11:29:00.000Z",
    refreshTokenExpiresAt: "2027-08-11T11:30:00.000Z",
    openId: "open-id-fixture-001",
    scopes: ["user.info.basic"],
  };
  const stored = await vault.put(serializeTikTokToken(expired), {
    workspaceId: "workspace-fixture" as WorkspaceId,
  });
  const fake = createFakeTikTokHttp([
    { method: "POST", path: "/v2/oauth/token/", body: oauth },
  ]);

  const refreshed = await freshTikTokToken({
    vault,
    vaultRef: stored.ref,
    http: fake.http,
    app: APP,
    now: () => NOW,
  });

  assert.equal(refreshed.accessToken, "act.tiktok.fixture.access");
  assert.equal(fake.calls.length, 1);
  assert.match(fake.calls[0]!.body ?? "", /grant_type=refresh_token/);
  assert.doesNotMatch(fake.calls[0]!.url, /valid-refresh|expired-access/);
  assert.equal(
    parseTikTokToken(await vault.get(stored.ref)).accessToken,
    "act.tiktok.fixture.access",
  );
});

test("parseTikTokToken rejects plaintext and malformed envelopes", () => {
  assert.throws(() => parseTikTokToken("plaintext-token"), /invalid TikTok token envelope/);
  assert.throws(
    () => parseTikTokToken(JSON.stringify({ accessToken: "only-one-field" })),
    /invalid TikTok token envelope/,
  );
});
