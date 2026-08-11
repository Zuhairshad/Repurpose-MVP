import assert from "node:assert/strict";
import { test } from "node:test";

import {
  makeError,
  type ConnectedAccount,
  type ConnectedAccountId,
  type SourceContent,
  type SourceContentId,
  type WorkspaceId,
} from "@repurpose/contracts";
import {
  createMockProvider,
  type ProviderCredentialRef,
} from "@repurpose/providers";

import type { JobDependencies } from "./ports";
import { makeSourceIngestHandler } from "./source.ingest";

const workspaceId = "00000000-0000-4000-8000-000000000301" as WorkspaceId;
const accountId = "00000000-0000-4000-8000-000000000302" as ConnectedAccountId;
const account: ConnectedAccount = {
  id: accountId,
  workspaceId,
  provider: "instagram",
  externalId: "ig-account",
  handle: "ig_account",
  displayName: "IG account",
  avatarUrl: null,
  scopes: [],
  status: "active",
  expiresAt: null,
  needsReauth: false,
  lastVerifiedAt: null,
  createdAt: "2026-08-11T00:00:00.000Z",
};
const credential: ProviderCredentialRef = {
  vaultRef: "vault:ig-account" as ProviderCredentialRef["vaultRef"],
  externalId: account.externalId,
  handle: account.handle,
  displayName: account.displayName,
  avatarUrl: null,
  grantedScopes: [],
  expiresAt: null,
};

test("source ingest honors normalized provider Retry-After without advancing cursor", async () => {
  const base = createMockProvider({ id: "instagram" });
  const envelope = makeError("rate_limited", "provider busy", {
    retryable: true,
    fields: { retryAfterSeconds: "17" },
  });
  const provider = {
    ...base,
    async listSourceContent(): Promise<never> {
      const error = new Error(envelope.message) as Error & { envelope: typeof envelope };
      error.envelope = envelope;
      throw error;
    },
  };
  const handler = makeSourceIngestHandler({
    ...unusedDependencies(),
    accounts: {
      get: async () => account,
      getCredential: async () => credential,
    },
    providers: { instagram: provider },
    readCursor: async () => null,
  });

  const result = await handler({
    name: "source.ingest",
    workspaceId,
    payload: { connectedAccountId: accountId, cursor: null },
    attempt: 0,
    idempotencyKey: "source-rate-limit",
  });
  assert.equal(result.outcome, "retry");
  assert.equal(result.retryAfterSeconds, 17);
});

test("source ingest rejects a provider page bound to another workspace", async () => {
  const base = createMockProvider({ id: "instagram" });
  const provider = {
    ...base,
    async listSourceContent() {
      return {
        items: [{
          id: "00000000-0000-4000-8000-000000000303" as SourceContentId,
          workspaceId: "00000000-0000-4000-8000-000000000399" as WorkspaceId,
          origin: {
            kind: "provider" as const,
            provider: "instagram" as const,
            externalPostId: "foreign-post",
            url: "https://www.instagram.com/reel/FOREIGN/",
          },
          title: null,
          caption: null,
          mediaKind: "video" as const,
          primaryAssetId: null,
          ingestedAt: "2026-08-11T00:00:00.000Z",
          createdAt: "2026-08-11T00:00:00.000Z",
        } satisfies SourceContent],
        nextCursor: "next",
      };
    },
  };
  let persisted = false;
  const handler = makeSourceIngestHandler({
    ...unusedDependencies(),
    accounts: {
      get: async () => account,
      getCredential: async () => credential,
    },
    providers: { instagram: provider },
    sources: {
      get: async () => null,
      async ingestProviderPage() {
        persisted = true;
        return { sourceContentIds: [] };
      },
    },
    clock: () => new Date("2026-08-11T00:00:00.000Z"),
    readCursor: async () => null,
  });

  const result = await handler(request("source-binding"));
  assert.equal(result.outcome, "failed");
  assert.equal(result.error?.code, "validation_failed");
  assert.equal(persisted, false);
});

test("source ingest retries without advancing when atomic persistence is unavailable", async () => {
  const provider = createMockProvider({ id: "instagram" });
  const handler = makeSourceIngestHandler({
    ...unusedDependencies(),
    accounts: {
      get: async () => account,
      getCredential: async () => credential,
    },
    providers: { instagram: provider },
    sources: { get: async () => null },
    readCursor: async () => null,
  });

  const result = await handler(request("source-no-atomic-port"));
  assert.equal(result.outcome, "retry");
  assert.equal(result.error?.code, "not_implemented");
});

test("source ingest never persists or triggers assetless provider media", async () => {
  const base = createMockProvider({ id: "instagram" });
  const provider = {
    ...base,
    async listSourceContent() {
      return {
        items: [{
          id: "00000000-0000-4000-8000-000000000304" as SourceContentId,
          workspaceId,
          origin: {
            kind: "provider" as const,
            provider: "instagram" as const,
            externalPostId: "assetless-post",
            url: "https://www.instagram.com/reel/ASSETLESS/",
          },
          title: null,
          caption: null,
          mediaKind: "video" as const,
          primaryAssetId: null,
          ingestedAt: "2026-08-11T00:00:00.000Z",
          createdAt: "2026-08-11T00:00:00.000Z",
        } satisfies SourceContent],
        nextCursor: "next",
      };
    },
  };
  let persisted = false;
  const handler = makeSourceIngestHandler({
    ...unusedDependencies(),
    accounts: {
      get: async () => account,
      getCredential: async () => credential,
    },
    providers: { instagram: provider },
    sources: {
      get: async () => null,
      async ingestProviderPage() {
        persisted = true;
        return { sourceContentIds: [] };
      },
    },
    readCursor: async () => null,
  });

  const result = await handler(request("source-assetless"));
  assert.equal(result.outcome, "retry");
  assert.equal(result.error?.code, "not_implemented");
  assert.equal(persisted, false);
});

function request(idempotencyKey: string) {
  return {
    name: "source.ingest" as const,
    workspaceId,
    payload: { connectedAccountId: accountId, cursor: null },
    attempt: 0,
    idempotencyKey,
  };
}

function unusedDependencies(): JobDependencies {
  return new Proxy({}, {
    get() {
      throw new Error("unexpected dependency access");
    },
  }) as JobDependencies;
}
