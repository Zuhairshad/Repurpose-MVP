import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ProviderId, UserId, WorkspaceId } from "@repurpose/contracts";

/**
 * Server-side OAuth state binding. Each start records the workspace, user,
 * provider, and PKCE verifier under a random `state` id. Callback flow reads
 * back by `state` and enforces single-use consumption.
 */
export interface OAuthTransaction {
  state: string;
  workspaceId: WorkspaceId;
  userId: UserId;
  provider: ProviderId;
  codeVerifier: string;
  redirectUri: string;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

export interface OAuthStore {
  put(tx: Omit<OAuthTransaction, "createdAt" | "consumedAt">): Promise<void>;
  consume(state: string): Promise<OAuthTransaction>;
}

export class OAuthStateNotFoundError extends Error {
  constructor(public readonly state: string) {
    super(`oauth state not found: ${state}`);
    this.name = "OAuthStateNotFoundError";
  }
}

export class OAuthStateReusedError extends Error {
  constructor(public readonly state: string) {
    super(`oauth state already consumed: ${state}`);
    this.name = "OAuthStateReusedError";
  }
}

export class OAuthStateExpiredError extends Error {
  constructor(public readonly state: string) {
    super(`oauth state expired: ${state}`);
    this.name = "OAuthStateExpiredError";
  }
}

/**
 * In-memory store for tests / dev. Production paths use the Postgres-backed
 * store keyed on migration 0005's `oauth_transactions` table.
 */
export function createInMemoryOAuthStore(now: () => Date = () => new Date()): OAuthStore {
  const map = new Map<string, OAuthTransaction>();
  return {
    async put(tx) {
      map.set(tx.state, {
        ...tx,
        createdAt: now().toISOString(),
        consumedAt: null,
      });
    },
    async consume(state) {
      const found = map.get(state);
      if (!found) throw new OAuthStateNotFoundError(state);
      // Report expiry ahead of reuse so a replay of an expired-and-consumed
      // state does not leak whether it was ever consumed.
      if (Date.parse(found.expiresAt) < now().getTime()) {
        throw new OAuthStateExpiredError(state);
      }
      if (found.consumedAt !== null) throw new OAuthStateReusedError(state);
      const consumed: OAuthTransaction = { ...found, consumedAt: now().toISOString() };
      map.set(state, consumed);
      return consumed;
    },
  };
}

/**
 * Build a new state id and its HMAC binding. The HMAC is not the state itself —
 * we return it so the caller can bind it into a signed cookie or the state
 * itself, allowing tamper detection before the store lookup.
 */
export function newOAuthStateId(): string {
  return randomBytes(24).toString("base64url");
}

export function signState(state: string, secret: string): string {
  return createHmac("sha256", secret).update(state).digest("base64url");
}

export function verifyStateSignature(state: string, signature: string, secret: string): boolean {
  const expected = signState(state, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
