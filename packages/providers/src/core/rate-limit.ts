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
      refill();
      if (tokens >= cost) {
        tokens -= cost;
        return true;
      }
      return false;
    },
    waitTimeMs(cost = 1) {
      refill();
      if (tokens >= cost) return 0;
      const needed = cost - tokens;
      return Math.ceil((needed / cfg.refillPerSecond) * 1000);
    },
  };
}
