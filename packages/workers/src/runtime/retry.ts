import type { ErrorEnvelope } from "@repurpose/contracts";

/**
 * Exponential backoff with full jitter. `Retry-After` (seconds) always wins if
 * the provider supplied one — otherwise we compute `base * 2^attempt` capped at
 * `maxDelayMs`, and scale by a random factor in [0.5, 1.0] to spread retries
 * across workers.
 */
export interface RetryPolicy {
  baseDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
  jitter?: () => number;
}

export function computeBackoffMs(
  policy: RetryPolicy,
  attempt: number,
  retryAfterSeconds?: number,
): number {
  if (retryAfterSeconds !== undefined && retryAfterSeconds >= 0) {
    return Math.min(policy.maxDelayMs, retryAfterSeconds * 1000);
  }
  const jitter = policy.jitter ?? Math.random;
  const exp = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attempt);
  const factor = 0.5 + jitter() * 0.5;
  return Math.max(policy.baseDelayMs, Math.floor(exp * factor));
}

export function isTerminalAttempt(policy: RetryPolicy, attempt: number): boolean {
  return attempt + 1 >= policy.maxAttempts;
}

/** Read the normalized provider Retry-After field with a bounded fallback. */
export function retryAfterSecondsFromEnvelope(
  error: ErrorEnvelope | null | undefined,
  fallbackSeconds: number,
  maxSeconds = 5 * 60,
): number {
  if (!Number.isInteger(fallbackSeconds) || fallbackSeconds < 0) {
    throw new Error("retry fallback must be a non-negative integer");
  }
  if (!Number.isInteger(maxSeconds) || maxSeconds < 1) {
    throw new Error("retry maximum must be a positive integer");
  }
  const value = error?.fields?.retryAfterSeconds;
  if (value === undefined || !/^\d+$/.test(value)) {
    return Math.min(fallbackSeconds, maxSeconds);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return Math.min(fallbackSeconds, maxSeconds);
  return Math.min(parsed, maxSeconds);
}

export const defaultRetryPolicy: RetryPolicy = {
  baseDelayMs: 1000,
  maxDelayMs: 5 * 60_000,
  maxAttempts: 6,
};
