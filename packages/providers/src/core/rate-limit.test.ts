import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProviderId } from "@repurpose/contracts";
import { createMockProvider } from "../mock/mock.provider";
import type { ProviderCredentialRef } from "./types";
import {
  createProviderRateLimiter,
  createTokenBucket,
  withProviderRateLimit,
  type ProviderRateLimitPolicy,
} from "./rate-limit";

function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

test("bucket allows up to capacity, then denies", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 3, refillPerSecond: 1, now: clock.now });
  assert.ok(b.tryConsume());
  assert.ok(b.tryConsume());
  assert.ok(b.tryConsume());
  assert.ok(!b.tryConsume());
});

test("bucket refills over time", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 2, refillPerSecond: 2, now: clock.now });
  b.tryConsume();
  b.tryConsume();
  assert.ok(!b.tryConsume());
  clock.advance(500);
  assert.ok(b.tryConsume());
});

test("waitTimeMs returns 0 when tokens available", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 1, refillPerSecond: 1, now: clock.now });
  assert.equal(b.waitTimeMs(), 0);
});

test("waitTimeMs returns bounded value when empty", () => {
  const clock = fakeClock();
  const b = createTokenBucket({ capacity: 1, refillPerSecond: 2, now: clock.now });
  b.tryConsume();
  assert.equal(b.waitTimeMs(), 500);
});

test("token bucket rejects invalid configuration and costs", () => {
  assert.throws(() => createTokenBucket({ capacity: 0, refillPerSecond: 1 }));
  assert.throws(() => createTokenBucket({ capacity: 1, refillPerSecond: 0 }));
  const bucket = createTokenBucket({ capacity: 1, refillPerSecond: 1 });
  assert.throws(() => bucket.tryConsume(0));
  assert.throws(() => bucket.waitTimeMs(2));
});

test("provider wrapper enforces an independent bucket per account", async () => {
  const clock = fakeClock();
  const provider = withProviderRateLimit(
    createMockProvider({ id: "instagram" }),
    createProviderRateLimiter(policy(clock.now, 10, 1)),
  );

  await provider.describeGrantedScopes(credential("account-a"));
  await assert.rejects(
    provider.describeGrantedScopes(credential("account-a")),
    (error: unknown) => {
      const envelope = (error as { envelope?: { code?: string; fields?: Record<string, string> } })
        .envelope;
      assert.equal(envelope?.code, "rate_limited");
      assert.equal(envelope?.fields?.retryAfterSeconds, "1");
      return true;
    },
  );
  await provider.describeGrantedScopes(credential("account-b"));
});

test("provider bucket caps aggregate traffic across accounts", async () => {
  const clock = fakeClock();
  const provider = withProviderRateLimit(
    createMockProvider({ id: "instagram" }),
    createProviderRateLimiter(policy(clock.now, 2, 10)),
  );

  await provider.describeGrantedScopes(credential("account-a"));
  await provider.describeGrantedScopes(credential("account-b"));
  await assert.rejects(provider.describeGrantedScopes(credential("account-c")));
  clock.advance(1_000);
  await provider.describeGrantedScopes(credential("account-c"));
});

test("tracked account buckets are bounded and evict the oldest identity", async () => {
  const clock = fakeClock();
  const limited = policy(clock.now, 10, 1);
  limited.maxTrackedAccounts = 1;
  const provider = withProviderRateLimit(
    createMockProvider({ id: "instagram" }),
    createProviderRateLimiter(limited),
  );

  await provider.describeGrantedScopes(credential("account-a"));
  await provider.describeGrantedScopes(credential("account-b"));
  await provider.describeGrantedScopes(credential("account-a"));
});

function policy(
  now: () => number,
  providerCapacity: number,
  accountCapacity: number,
): ProviderRateLimitPolicy {
  const provider = Object.fromEntries(
    (["instagram", "facebook", "tiktok"] as const).map((id) => [
      id,
      { capacity: providerCapacity, refillPerSecond: providerCapacity },
    ]),
  ) as Record<ProviderId, { capacity: number; refillPerSecond: number }>;
  const account = Object.fromEntries(
    (["instagram", "facebook", "tiktok"] as const).map((id) => [
      id,
      { capacity: accountCapacity, refillPerSecond: accountCapacity },
    ]),
  ) as Record<ProviderId, { capacity: number; refillPerSecond: number }>;
  return { provider, account, now };
}

function credential(externalId: string): ProviderCredentialRef {
  return {
    vaultRef: `vault:${externalId}` as ProviderCredentialRef["vaultRef"],
    externalId,
    handle: externalId,
    displayName: externalId,
    avatarUrl: null,
    grantedScopes: [],
    expiresAt: null,
  };
}
