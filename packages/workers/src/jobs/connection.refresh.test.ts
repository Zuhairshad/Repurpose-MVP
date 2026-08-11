import assert from "node:assert/strict";
import { test } from "node:test";

import { makeError } from "@repurpose/contracts";
import type {
  ConnectedAccount,
  ConnectedAccountId,
  WorkspaceId,
} from "@repurpose/contracts";
import { createMockProvider } from "@repurpose/providers";
import type { ProviderCredentialRef } from "@repurpose/providers";

import type { ConnectedAccountRepo } from "./ports";
import { makeConnectionRefreshHandler } from "./connection.refresh";

const workspaceId = "00000000-0000-0000-0000-000000000001" as WorkspaceId;
const accountId = "00000000-0000-0000-0000-000000000010" as ConnectedAccountId;
const at = new Date("2026-08-11T12:00:00.000Z");
const account: ConnectedAccount = {
  id: accountId,
  workspaceId,
  provider: "instagram",
  externalId: "external",
  handle: "fixture",
  displayName: "Fixture",
  avatarUrl: null,
  scopes: [],
  status: "active",
  expiresAt: null,
  needsReauth: false,
  lastVerifiedAt: null,
  createdAt: at.toISOString(),
};

test("connection refresh persists healthy verification", async () => {
  const marks: Parameters<NonNullable<ConnectedAccountRepo["markVerification"]>>[0][] = [];
  const accounts = accountRepo(marks);
  const result = await makeConnectionRefreshHandler({
    accounts,
    providers: { instagram: createMockProvider({ id: "instagram" }) },
    clock: () => at,
  })(request());
  assert.equal(result.outcome, "succeeded");
  assert.deepEqual(marks, [{ id: accountId, workspaceId, verifiedAt: at.toISOString(), needsReauth: false }]);
});

test("connection refresh marks a rejected credential for reauthorization", async () => {
  const marks: Parameters<NonNullable<ConnectedAccountRepo["markVerification"]>>[0][] = [];
  const base = createMockProvider({ id: "instagram" });
  const provider = {
    ...base,
    async verifyConnection() {
      return {
        ok: false as const,
        error: makeError("connection_needs_reauth", "expired"),
      };
    },
  };
  const result = await makeConnectionRefreshHandler({
    accounts: accountRepo(marks),
    providers: { instagram: provider },
    clock: () => at,
  })(request());
  assert.equal(result.outcome, "succeeded");
  assert.equal(marks[0]!.needsReauth, true);
});

test("connection refresh retries transient provider failure without changing health", async () => {
  const marks: Parameters<NonNullable<ConnectedAccountRepo["markVerification"]>>[0][] = [];
  const base = createMockProvider({ id: "instagram" });
  const provider = {
    ...base,
    async verifyConnection() {
      return {
        ok: false as const,
        error: makeError("rate_limited", "temporary", {
          retryable: true,
          fields: { retryAfterSeconds: "42" },
        }),
      };
    },
  };
  const result = await makeConnectionRefreshHandler({
    accounts: accountRepo(marks),
    providers: { instagram: provider },
    clock: () => at,
  })(request());
  assert.equal(result.outcome, "retry");
  assert.equal(result.retryAfterSeconds, 42);
  assert.equal(marks.length, 0);
});

test("connection refresh converts a thrown local limiter error into a retry", async () => {
  const marks: Parameters<NonNullable<ConnectedAccountRepo["markVerification"]>>[0][] = [];
  const base = createMockProvider({ id: "instagram" });
  const envelope = makeError("rate_limited", "local burst limit", {
    retryable: true,
    fields: { retryAfterSeconds: "7" },
  });
  const provider = {
    ...base,
    async verifyConnection(): Promise<never> {
      const error = new Error(envelope.message) as Error & { envelope: typeof envelope };
      error.envelope = envelope;
      throw error;
    },
  };
  const result = await makeConnectionRefreshHandler({
    accounts: accountRepo(marks),
    providers: { instagram: provider },
    clock: () => at,
  })(request());
  assert.equal(result.outcome, "retry");
  assert.equal(result.retryAfterSeconds, 7);
  assert.equal(marks.length, 0);
});

function accountRepo(
  marks: Parameters<NonNullable<ConnectedAccountRepo["markVerification"]>>[0][],
): ConnectedAccountRepo {
  return {
    async get() {
      return account;
    },
    async getCredential() {
      return {
        vaultRef: "vault-ref" as ProviderCredentialRef["vaultRef"],
        externalId: account.externalId,
        handle: account.handle,
        displayName: account.displayName,
        avatarUrl: null,
        grantedScopes: [],
        expiresAt: null,
      };
    },
    async markVerification(input) {
      marks.push(input);
    },
  };
}

function request() {
  return {
    name: "connection.refresh" as const,
    workspaceId,
    payload: { connectedAccountId: accountId },
    attempt: 0,
    idempotencyKey: "connection-refresh",
  };
}
