import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProviderId, UserId, WorkspaceId } from "@repurpose/contracts";
import {
  createInMemoryOAuthStore,
  newOAuthStateId,
  signState,
  verifyStateSignature,
  OAuthStateNotFoundError,
  OAuthStateReusedError,
  OAuthStateExpiredError,
} from "./oauth-state";

function fixedNow(iso: string) {
  return () => new Date(iso);
}

function txPayload(state: string, expiresAt: string) {
  return {
    state,
    workspaceId: "ws-1" as WorkspaceId,
    userId: "user-1" as UserId,
    provider: "instagram" as ProviderId,
    codeVerifier: "verifier-1",
    redirectUri: "https://app.local/oauth/instagram/callback",
    expiresAt,
  };
}

test("newOAuthStateId returns url-safe base64 of at least 32 chars", () => {
  const s = newOAuthStateId();
  assert.ok(s.length >= 32);
  assert.match(s, /^[A-Za-z0-9\-_]+$/);
});

test("signature is stable and verifies", () => {
  const state = "state-abc";
  const sig = signState(state, "secret");
  assert.equal(sig, signState(state, "secret"));
  assert.ok(verifyStateSignature(state, sig, "secret"));
  assert.ok(!verifyStateSignature(state, sig, "other-secret"));
});

test("verifyStateSignature is length-safe", () => {
  const sig = signState("s", "secret");
  assert.ok(!verifyStateSignature("s", sig.slice(0, -2), "secret"));
});

test("consume() twice throws OAuthStateReusedError", async () => {
  const store = createInMemoryOAuthStore(fixedNow("2026-01-01T00:00:00Z"));
  const expiresAt = "2026-01-01T00:10:00Z";
  await store.put(txPayload("s1", expiresAt));
  await store.consume("s1");
  await assert.rejects(() => store.consume("s1"), OAuthStateReusedError);
});

test("consume() with unknown state throws OAuthStateNotFoundError", async () => {
  const store = createInMemoryOAuthStore();
  await assert.rejects(() => store.consume("nope"), OAuthStateNotFoundError);
});

test("consume() past expiry throws OAuthStateExpiredError", async () => {
  let t = new Date("2026-01-01T00:00:00Z").getTime();
  const store = createInMemoryOAuthStore(() => new Date(t));
  await store.put(txPayload("s1", "2026-01-01T00:00:30Z"));
  t += 60_000;
  await assert.rejects(() => store.consume("s1"), OAuthStateExpiredError);
});

test("replay of a consumed-and-expired state reports expiry, not reuse", async () => {
  let t = new Date("2026-01-01T00:00:00Z").getTime();
  const store = createInMemoryOAuthStore(() => new Date(t));
  await store.put(txPayload("s1", "2026-01-01T00:00:30Z"));
  await store.consume("s1");
  t += 60_000;
  await assert.rejects(() => store.consume("s1"), OAuthStateExpiredError);
});
