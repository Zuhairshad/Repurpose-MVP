import { test } from "node:test";
import assert from "node:assert/strict";
import { PublishBlockedError } from "@repurpose/config";
import {
  makeError,
  type ConnectedAccount,
  type ConnectedAccountId,
  type MediaAsset,
  type MediaAssetId,
  type Publication,
  type PublicationId,
  type PublicationState,
  type SourceContent,
  type SourceContentId,
  type Workflow,
  type WorkflowId,
  type WorkspaceId,
} from "@repurpose/contracts";
import {
  createMockProvider,
  type Provider,
  type ProviderCredentialRef,
} from "@repurpose/providers";

import { makePublicationDispatchHandler } from "./publication.dispatch";
import type { JobDependencies, PublicationRepo } from "./ports";

const workspaceId = "00000000-0000-4000-8000-000000000101" as WorkspaceId;
const workflowId = "00000000-0000-4000-8000-000000000102" as WorkflowId;
const sourceContentId = "00000000-0000-4000-8000-000000000103" as SourceContentId;
const facebookAccountId = "00000000-0000-4000-8000-000000000104" as ConnectedAccountId;
const instagramAccountId = "00000000-0000-4000-8000-000000000105" as ConnectedAccountId;
const facebookPublicationId = "00000000-0000-4000-8000-000000000106" as PublicationId;
const instagramPublicationId = "00000000-0000-4000-8000-000000000107" as PublicationId;
const now = new Date("2027-04-05T06:07:08.000Z");

test("destination failures remain independent: Facebook publishes while Instagram fails", async () => {
  const rows = new Map<PublicationId, Publication>([
    [facebookPublicationId, publication(facebookPublicationId, facebookAccountId)],
    [instagramPublicationId, publication(instagramPublicationId, instagramAccountId)],
  ]);
  const containers = new Map<PublicationId, string>();
  const deps = dependencies(rows, containers);
  const handler = makePublicationDispatchHandler(deps);

  const [facebookResult, instagramResult] = await Promise.all([
    handler(request(facebookPublicationId, "fb-attempt")),
    handler(request(instagramPublicationId, "ig-attempt")),
  ]);

  assert.equal(facebookResult.outcome, "succeeded");
  assert.equal(instagramResult.outcome, "failed");
  assert.equal(rows.get(facebookPublicationId)?.state, "published");
  assert.equal(rows.get(instagramPublicationId)?.state, "failed");
  assert.match(rows.get(facebookPublicationId)?.providerPostId ?? "", /^mock-post-/);
  assert.equal(rows.get(instagramPublicationId)?.lastError?.code, "provider_error");
});

test("processing containers are reconciled instead of publishing twice", async () => {
  const existing = publication(facebookPublicationId, facebookAccountId);
  const rows = new Map<PublicationId, Publication>([[
    facebookPublicationId,
    { ...existing, state: "processing" },
  ]]);
  const containers = new Map<PublicationId, string>([[facebookPublicationId, "container-existing"]]);
  const base = dependencies(rows, containers);
  let publishCalls = 0;
  const provider = createMockProvider({ id: "facebook" });
  const deps: JobDependencies = {
    ...base,
    providers: {
      facebook: {
        ...provider,
        async publish(input) {
          publishCalls++;
          return provider.publish(input);
        },
      },
    },
  };

  const result = await makePublicationDispatchHandler(deps)(
    request(facebookPublicationId, "ambiguous-delivery"),
  );

  assert.equal(result.outcome, "succeeded");
  assert.equal(publishCalls, 0);
  assert.equal(rows.get(facebookPublicationId)?.state, "processing");
});

test("a confirmed retry receives a new attempt number and idempotency key", async () => {
  const rows = new Map<PublicationId, Publication>([[
    instagramPublicationId,
    publication(instagramPublicationId, instagramAccountId),
  ]]);
  const containers = new Map<PublicationId, string>();
  const base = dependencies(rows, containers);
  const mock = createMockProvider({ id: "instagram", nextExternalId: () => "retry" });
  let initializeCalls = 0;
  const claims: Array<{ attemptNo: number; idempotencyKey: string }> = [];
  const flaky: Provider = {
    ...mock,
    async initializePublication(input) {
      initializeCalls++;
      if (initializeCalls === 1) {
        const envelope = makeError("rate_limited", "temporary failure", {
          retryable: true,
          fields: { retryAfterSeconds: "42" },
        });
        const error = new Error(envelope.message) as Error & { envelope: typeof envelope };
        error.envelope = envelope;
        throw error;
      }
      return mock.initializePublication(input);
    },
  };
  const deps: JobDependencies = {
    ...base,
    attempts: {
      claim: async (input) => {
        claims.push({ attemptNo: input.attemptNo, idempotencyKey: input.idempotencyKey });
        return true;
      },
      markOutcome: async () => undefined,
    },
    providers: { instagram: flaky },
  };
  const handler = makePublicationDispatchHandler(deps);

  const first = await handler(request(instagramPublicationId, "delivery", 0));
  assert.equal(first.outcome, "retry");
  assert.equal(first.retryAfterSeconds, 42);
  assert.equal((await handler(request(instagramPublicationId, "delivery", 1))).outcome, "succeeded");
  assert.deepEqual(claims.map((claim) => claim.attemptNo), [1, 2]);
  assert.notEqual(claims[0]?.idempotencyKey, claims[1]?.idempotencyKey);
  assert.equal(rows.get(instagramPublicationId)?.state, "published");
});

test("dispatch prefers the publication-specific transformed asset", async () => {
  const rows = new Map<PublicationId, Publication>([[
    facebookPublicationId,
    publication(facebookPublicationId, facebookAccountId),
  ]]);
  const deps = dependencies(rows, new Map());
  const transformedId = "00000000-0000-4000-8000-000000000108" as MediaAssetId;
  const originalId = "00000000-0000-4000-8000-000000000109" as MediaAssetId;
  const transformed: MediaAsset = {
    id: transformedId,
    workspaceId,
    sourceContentId,
    kind: "video",
    storageKey: "media/transformed.mp4",
    mimeType: "video/mp4",
    bytes: 100,
    width: 1080,
    height: 1920,
    durationMs: 10_000,
    aspectRatio: "9:16",
    checksum: "a".repeat(64),
    createdAt: now.toISOString(),
  };
  deps.publications.getMediaAssetId = async () => transformedId;
  deps.sources.get = async () => ({ ...source, primaryAssetId: originalId });
  deps.assets.get = async (id) => id === transformedId ? transformed : null;
  let signedStorageKey: string | null = null;
  deps.signer = {
    async signAssetUrl(input) {
      signedStorageKey = input.storageKey;
      return { url: "https://storage.example/transformed", expiresAt: now.toISOString() };
    },
  };

  const result = await makePublicationDispatchHandler(deps)(
    request(facebookPublicationId, "transformed-asset"),
  );
  assert.equal(result.outcome, "succeeded");
  assert.equal(signedStorageKey, "media/transformed.mp4");
});

test("central publishGate blocks provider I/O even when the adapter would allow it", async () => {
  const rows = new Map<PublicationId, Publication>([[
    facebookPublicationId,
    publication(facebookPublicationId, facebookAccountId),
  ]]);
  const base = dependencies(rows, new Map());
  const ungated = createMockProvider({ id: "facebook" });
  let initializeCalls = 0;
  let publishCalls = 0;
  const provider: Provider = {
    ...ungated,
    async initializePublication(input) {
      initializeCalls++;
      return ungated.initializePublication(input);
    },
    async publish(input) {
      publishCalls++;
      return ungated.publish(input);
    },
  };
  const blockedEnvelope = makeError(
    "publish_disabled",
    "Publishing is disabled (mode=disabled); refused to send to facebook:facebook_handle",
    { userMessage: "Publishing is disabled in this environment." },
  );

  const result = await makePublicationDispatchHandler({
    ...base,
    providers: { facebook: provider },
    publishGate: async () => {
      throw new PublishBlockedError(blockedEnvelope);
    },
  })(request(facebookPublicationId, "gated-dispatch"));

  assert.equal(result.outcome, "failed");
  assert.equal(result.error?.code, "publish_disabled");
  assert.equal(initializeCalls, 0);
  assert.equal(publishCalls, 0);
  assert.equal(rows.get(facebookPublicationId)?.state, "pending");
});

test("dispatch forwards the rendered caption to both provider phases", async () => {
  const rows = new Map<PublicationId, Publication>([[
    facebookPublicationId,
    publication(facebookPublicationId, facebookAccountId),
  ]]);
  const base = dependencies(rows, new Map());
  const mock = createMockProvider({ id: "facebook" });
  const captions: Array<string | null | undefined> = [];
  const provider: Provider = {
    ...mock,
    async initializePublication(input) {
      captions.push(input.caption);
      return mock.initializePublication(input);
    },
    async publish(input) {
      captions.push(input.caption);
      return mock.publish(input);
    },
  };

  const result = await makePublicationDispatchHandler({
    ...base,
    providers: { facebook: provider },
  })(request(facebookPublicationId, "caption-forwarding"));

  assert.equal(result.outcome, "succeeded");
  assert.deepEqual(captions, [source.caption, source.caption]);
});

function dependencies(
  rows: Map<PublicationId, Publication>,
  containers: Map<PublicationId, string>,
): JobDependencies {
  const publicationRepo: PublicationRepo = {
    async get(id) { return rows.get(id) ?? null; },
    async updateState(input) {
      const current = rows.get(input.id);
      if (!current) throw new Error("publication missing");
      if (current.state !== input.expected) throw new Error("stale publication state");
      const updated: Publication = {
        ...current,
        state: input.next,
        providerPostId: input.providerPostId === undefined
          ? current.providerPostId
          : input.providerPostId,
        publishedAt: input.publishedAt === undefined
          ? current.publishedAt
          : input.publishedAt,
        lastError: input.lastError === undefined ? current.lastError : input.lastError,
        attempts: current.attempts + (input.incrementAttempts ? 1 : 0),
        updatedAt: now.toISOString(),
      };
      rows.set(input.id, updated);
      return updated;
    },
    async setContainerId(input) { containers.set(input.id, input.containerId); },
    async getContainerId(id) { return containers.get(id) ?? null; },
  };

  const success = createMockProvider({ id: "facebook", nextExternalId: () => "facebook" });
  const baseFailure = createMockProvider({ id: "instagram" });
  const failure: Provider = {
    ...baseFailure,
    async initializePublication() {
      const envelope = makeError("provider_error", "synthetic Instagram failure");
      const error = new Error(envelope.message) as Error & { envelope: typeof envelope };
      error.envelope = envelope;
      throw error;
    },
  };

  return {
    publications: publicationRepo,
    workflows: { get: async (id) => id === workflowId ? workflow : null },
    accounts: {
      get: async (id) => account(id),
      getCredential: async (id) => credential(id),
    },
    sources: { get: async (id) => id === sourceContentId ? source : null },
    assets: { get: async () => null },
    attempts: {
      claim: async () => true,
      markOutcome: async () => undefined,
    },
    workflowTriggers: missingDependency(),
    signer: missingDependency(),
    providers: { facebook: success, instagram: failure },
    clock: () => now,
  };
}

const workflow: Workflow = {
  id: workflowId,
  workspaceId,
  name: "Independent destinations",
  enabled: true,
  source: { kind: "manual_upload" },
  destinations: [
    {
      connectedAccountId: facebookAccountId,
      provider: "facebook",
      settings: {
        provider: "facebook",
        publishAs: "feed",
        pageId: "page-1",
        templateId: null,
      },
    },
    {
      connectedAccountId: instagramAccountId,
      provider: "instagram",
      settings: {
        provider: "instagram",
        publishAs: "reel",
        firstComment: null,
        templateId: null,
      },
    },
  ],
  schedule: { kind: "immediate" },
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
};

const source: SourceContent = {
  id: sourceContentId,
  workspaceId,
  origin: { kind: "upload" },
  title: null,
  caption: "Partial success",
  mediaKind: "video",
  primaryAssetId: null,
  ingestedAt: now.toISOString(),
  createdAt: now.toISOString(),
};

function publication(id: PublicationId, connectedAccountId: ConnectedAccountId): Publication {
  return {
    id,
    workspaceId,
    workflowId,
    connectedAccountId,
    sourceContentId,
    state: "pending",
    providerPostId: null,
    scheduledFor: null,
    publishedAt: null,
    attempts: 0,
    lastError: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

function account(id: ConnectedAccountId): ConnectedAccount | null {
  if (id !== facebookAccountId && id !== instagramAccountId) return null;
  const provider = id === facebookAccountId ? "facebook" : "instagram";
  return {
    id,
    workspaceId,
    provider,
    externalId: `${provider}-external`,
    handle: `${provider}_handle`,
    displayName: provider,
    avatarUrl: null,
    scopes: [],
    status: "active",
    expiresAt: null,
    needsReauth: false,
    lastVerifiedAt: now.toISOString(),
    createdAt: now.toISOString(),
  };
}

function credential(id: ConnectedAccountId): ProviderCredentialRef | null {
  const linked = account(id);
  if (!linked) return null;
  return {
    vaultRef: `vault-${id}` as ProviderCredentialRef["vaultRef"],
    externalId: linked.externalId,
    handle: linked.handle,
    displayName: linked.displayName,
    avatarUrl: null,
    grantedScopes: [],
    expiresAt: null,
  };
}

function request(publicationId: PublicationId, idempotencyKey: string, attempt = 0) {
  return {
    name: "publication.dispatch" as const,
    workspaceId,
    payload: { publicationId },
    attempt,
    idempotencyKey,
  };
}

function missingDependency<T>(): T {
  return new Proxy({}, {
    get() { throw new Error("unexpected dependency access"); },
  }) as T;
}
