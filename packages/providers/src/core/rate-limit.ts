import { makeError, type ErrorEnvelope, type ProviderId } from "@repurpose/contracts";

import type { Provider } from "./types";

/**
 * In-process token bucket. Providers get one shared bucket per (provider,
 * account) key. This is intentionally single-process — production adds a
 * Postgres-advisory-lock fallback once workers scale horizontally.
 */
export interface TokenBucketConfig {
  capacity: number;
  refillPerSecond: number;
  now?: () => number;
}

export interface TokenBucket {
  tryConsume(cost?: number): boolean;
  waitTimeMs(cost?: number): number;
}

export function createTokenBucket(cfg: TokenBucketConfig): TokenBucket {
  assertBucketConfig(cfg);
  const now = cfg.now ?? (() => Date.now());
  let tokens = cfg.capacity;
  let lastRefill = now();

  function refill(): void {
    const t = now();
    const elapsedSeconds = (t - lastRefill) / 1000;
    if (elapsedSeconds > 0) {
      tokens = Math.min(cfg.capacity, tokens + elapsedSeconds * cfg.refillPerSecond);
      lastRefill = t;
    }
  }

  return {
    tryConsume(cost = 1) {
      assertCost(cost, cfg.capacity);
      refill();
      if (tokens >= cost) {
        tokens -= cost;
        return true;
      }
      return false;
    },
    waitTimeMs(cost = 1) {
      assertCost(cost, cfg.capacity);
      refill();
      if (tokens >= cost) return 0;
      const needed = cost - tokens;
      return Math.ceil((needed / cfg.refillPerSecond) * 1000);
    },
  };
}

export interface ProviderRateLimitPolicy {
  provider: Readonly<Record<ProviderId, Omit<TokenBucketConfig, "now">>>;
  account: Readonly<Record<ProviderId, Omit<TokenBucketConfig, "now">>>;
  /** Bounds attacker-controlled account identities retained in process memory. */
  maxTrackedAccounts?: number;
  now?: () => number;
}

export interface ProviderRateLimiter {
  assertAllowed(provider: ProviderId, accountExternalId?: string): void;
}

/**
 * Conservative local burst guard. Provider response headers remain
 * authoritative and workers separately honor their Retry-After value.
 */
export const DEFAULT_PROVIDER_RATE_LIMIT_POLICY: ProviderRateLimitPolicy = {
  provider: {
    instagram: { capacity: 20, refillPerSecond: 5 },
    facebook: { capacity: 20, refillPerSecond: 5 },
    tiktok: { capacity: 10, refillPerSecond: 2 },
  },
  account: {
    instagram: { capacity: 5, refillPerSecond: 1 },
    facebook: { capacity: 5, refillPerSecond: 1 },
    tiktok: { capacity: 3, refillPerSecond: 0.5 },
  },
  maxTrackedAccounts: 10_000,
};

export function createProviderRateLimiter(policy: ProviderRateLimitPolicy): ProviderRateLimiter {
  const now = policy.now ?? (() => Date.now());
  const maxTrackedAccounts = policy.maxTrackedAccounts ?? 10_000;
  if (!Number.isInteger(maxTrackedAccounts) || maxTrackedAccounts < 1) {
    throw new Error("maxTrackedAccounts must be a positive integer");
  }
  const providerBuckets = new Map<ProviderId, TokenBucket>();
  const accountBuckets = new Map<string, TokenBucket>();

  return {
    assertAllowed(provider, accountExternalId) {
      const providerBucket = bucketForProvider(provider);
      const accountBucket = accountExternalId
        ? bucketForAccount(provider, accountExternalId)
        : null;
      const waitTimeMs = Math.max(
        providerBucket.waitTimeMs(),
        accountBucket?.waitTimeMs() ?? 0,
      );
      if (waitTimeMs > 0) throw rateLimitError(provider, waitTimeMs);

      // These calls are synchronous, so no other request can consume between
      // the availability check and the paired debit.
      if (!providerBucket.tryConsume() || (accountBucket && !accountBucket.tryConsume())) {
        throw rateLimitError(provider, 1_000);
      }
    },
  };

  function bucketForProvider(provider: ProviderId): TokenBucket {
    let bucket = providerBuckets.get(provider);
    if (!bucket) {
      bucket = createTokenBucket({ ...policy.provider[provider], now });
      providerBuckets.set(provider, bucket);
    }
    return bucket;
  }

  function bucketForAccount(provider: ProviderId, externalId: string): TokenBucket {
    if (externalId.length === 0 || externalId.length > 512) {
      throw new Error("provider account identity is invalid");
    }
    const key = `${provider}:${externalId}`;
    let bucket = accountBuckets.get(key);
    if (bucket) {
      // Refresh insertion order so eviction approximates least-recently used.
      accountBuckets.delete(key);
      accountBuckets.set(key, bucket);
      return bucket;
    }
    if (accountBuckets.size >= maxTrackedAccounts) {
      const oldest = accountBuckets.keys().next().value as string | undefined;
      if (oldest) accountBuckets.delete(oldest);
    }
    bucket = createTokenBucket({ ...policy.account[provider], now });
    accountBuckets.set(key, bucket);
    return bucket;
  }
}

/** Apply one shared limiter to every Provider-port operation. */
export function withProviderRateLimit(
  provider: Provider,
  limiter: ProviderRateLimiter,
): Provider {
  const limit = (accountExternalId?: string) =>
    limiter.assertAllowed(provider.id, accountExternalId);
  const wrapped: Provider = {
    id: provider.id,
    describeCapabilities: () => provider.describeCapabilities(),
    async startAuthorization(input) {
      limit();
      return provider.startAuthorization(input);
    },
    async completeAuthorization(input) {
      limit();
      return provider.completeAuthorization(input);
    },
    async describeGrantedScopes(credential) {
      limit(credential.externalId);
      return provider.describeGrantedScopes(credential);
    },
    async discoverIdentities(credential) {
      limit(credential.externalId);
      return provider.discoverIdentities(credential);
    },
    async verifyConnection(account, credential) {
      limit(account.externalId);
      return provider.verifyConnection(account, credential);
    },
    async revoke(credential) {
      limit(credential.externalId);
      return provider.revoke(credential);
    },
    async listSourceContent(credential, query) {
      limit(credential.externalId);
      return provider.listSourceContent(credential, query);
    },
    async fetchSourceAsset(credential, externalPostId) {
      limit(credential.externalId);
      return provider.fetchSourceAsset(credential, externalPostId);
    },
    async validateDestination(destination) {
      limit();
      return provider.validateDestination(destination);
    },
    async initializePublication(input) {
      limit(input.credential.externalId);
      return provider.initializePublication(input);
    },
    async publish(input) {
      limit(input.credential.externalId);
      return provider.publish(input);
    },
    async getPublicationStatus(credential, containerOrPostId) {
      limit(credential.externalId);
      return provider.getPublicationStatus(credential, containerOrPostId);
    },
    async handleWebhookEvent(input) {
      limit();
      return provider.handleWebhookEvent(input);
    },
  };
  if (provider.uploadMedia) {
    wrapped.uploadMedia = async (input) => {
      limit(input.credential.externalId);
      return provider.uploadMedia!(input);
    };
  }
  if (provider.postFirstComment) {
    wrapped.postFirstComment = async (input) => {
      limit(input.credential.externalId);
      return provider.postFirstComment!(input);
    };
  }
  return wrapped;
}

function assertBucketConfig(cfg: TokenBucketConfig): void {
  if (!Number.isFinite(cfg.capacity) || cfg.capacity <= 0) {
    throw new Error("token bucket capacity must be positive");
  }
  if (!Number.isFinite(cfg.refillPerSecond) || cfg.refillPerSecond <= 0) {
    throw new Error("token bucket refill rate must be positive");
  }
}

function assertCost(cost: number, capacity: number): void {
  if (!Number.isFinite(cost) || cost <= 0 || cost > capacity) {
    throw new Error("token bucket cost must be positive and within capacity");
  }
}

function rateLimitError(provider: ProviderId, waitTimeMs: number): Error {
  const retryAfterSeconds = Math.max(1, Math.ceil(waitTimeMs / 1_000));
  const envelope = makeError("rate_limited", `${provider} local rate limit reached`, {
    userMessage: "Provider traffic is busy. We'll retry automatically.",
    retryable: true,
    fields: { retryAfterSeconds: String(retryAfterSeconds) },
  });
  const error = new Error(envelope.message) as Error & { envelope: ErrorEnvelope };
  error.envelope = envelope;
  return error;
}
