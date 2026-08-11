import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  AnyEvent,
  ConnectedAccount,
  ConnectedAccountId,
  MediaAsset,
  MediaAssetId,
  Publication,
  PublicationId,
  SourceContent,
  SourceContentId,
  Workflow,
  WorkflowId,
  WorkspaceId,
} from "@repurpose/contracts";
import {
  createMockProvider,
  type ProviderCredentialRef,
} from "@repurpose/providers";

import { makeMediaTransformHandler } from "./jobs/media.transform";
import type {
  JobDependencies,
  PublicationRepo,
} from "./jobs/ports";
import { makePublicationDispatchHandler } from "./jobs/publication.dispatch";
import { makeSourceIngestHandler } from "./jobs/source.ingest";
import { createInMemoryWorkflowTriggerRepo } from "./jobs/workflow-trigger.in-memory";
import { makeWorkflowTriggerHandler } from "./jobs/workflow.trigger";
import type { AnyJobRequest, JobRequest } from "./runtime/envelope";

const workspaceId = "00000000-0000-4000-8000-000000000501" as WorkspaceId;
const accountId = "00000000-0000-4000-8000-000000000502" as ConnectedAccountId;
const workflowId = "00000000-0000-4000-8000-000000000503" as WorkflowId;
const sourceId = "00000000-0000-4000-8000-000000000504" as SourceContentId;
const originalAssetId = "00000000-0000-4000-8000-000000000505" as MediaAssetId;
const transformedAssetId = "00000000-0000-4000-8000-000000000506" as MediaAssetId;
const now = new Date("2026-08-11T12:00:00.000Z");

test("mock pipeline ingests, transforms, publishes, and emits publication.succeeded", async () => {
  // Create workspace, link one sandbox account, and create its exact route.
  const workspaces = new Set<WorkspaceId>([workspaceId]);
  const accounts = new Map<ConnectedAccountId, ConnectedAccount>([[accountId, account]]);
  const workflows = new Map<WorkflowId, Workflow>([[workflowId, workflow]]);
  assert.ok(workspaces.has(workspaceId));
  assert.equal(accounts.get(accountId)?.handle, "sandbox_creator");

  const sources = new Map<SourceContentId, SourceContent>();
  const assets = new Map<MediaAssetId, MediaAsset>([[originalAssetId, originalAsset]]);
  const publications = new Map<PublicationId, Publication>();
  const publicationAssets = new Map<PublicationId, MediaAssetId>();
  const containers = new Map<PublicationId, string>();
  const events: AnyEvent[] = [];
  const queue: AnyJobRequest[] = [];
  const attempts = new Set<string>();
  const credential = sandboxCredential();
  const baseProvider = createMockProvider({
    id: "instagram",
    now: () => now,
    nextExternalId: () => "fixture",
  });
  const provider = {
    ...baseProvider,
    async listSourceContent() {
      return { items: [sourceFixture], nextCursor: "fixture-cursor" };
    },
    async initializePublication(input: Parameters<typeof baseProvider.initializePublication>[0]) {
      assert.equal(input.primaryAsset?.id, transformedAssetId);
      assert.match(input.assetUrl ?? "", /media\/transformed\.mp4$/);
      return baseProvider.initializePublication(input);
    },
  };
  const publicationRepo = eventedPublicationRepo(
    publications,
    publicationAssets,
    containers,
    events,
  );
  const triggerRepo = createInMemoryWorkflowTriggerRepo({
    id: deterministicIds(),
    now: () => now,
  });

  const dependencies: JobDependencies = {
    publications: publicationRepo,
    workflows: { get: async (id) => workflows.get(id) ?? null },
    accounts: {
      get: async (id) => accounts.get(id) ?? null,
      getCredential: async (id) => id === accountId ? credential : null,
    },
    sources: {
      get: async (id) => sources.get(id) ?? null,
      async ingestProviderPage(input) {
        for (const item of input.items) {
          // The deterministic fixture models media captured by the secure
          // ingest boundary; downstream transformation still runs through its
          // real job handler.
          sources.set(item.id, item);
          for (const candidate of workflows.values()) {
            if (
              candidate.enabled &&
              candidate.source.kind === "connected_account" &&
              candidate.source.connectedAccountId === input.account.id
            ) {
              queue.push({
                name: "workflow.trigger",
                workspaceId: input.account.workspaceId,
                payload: { workflowId: candidate.id, sourceContentId: item.id },
                attempt: 0,
                idempotencyKey: `ingest:${input.account.id}:${item.id}`,
              });
            }
          }
        }
        return { sourceContentIds: input.items.map((item) => item.id) };
      },
    },
    assets: { get: async (id) => assets.get(id) ?? null },
    attempts: {
      async claim(input) {
        if (attempts.has(input.idempotencyKey)) return false;
        attempts.add(input.idempotencyKey);
        return true;
      },
      markOutcome: async () => undefined,
    },
    workflowTriggers: triggerRepo,
    signer: {
      async signAssetUrl(input) {
        return {
          url: `https://storage.example.test/${input.workspaceId}/${input.storageKey}`,
          expiresAt: new Date(now.getTime() + input.ttlSeconds * 1_000).toISOString(),
        };
      },
    },
    providers: { instagram: provider },
    mediaTransforms: {
      async transformAndEnqueue(input) {
        assert.equal(input.sourceAsset.id, originalAssetId);
        assets.set(transformedAssetId, transformedAsset);
        publicationAssets.set(input.publication.id, transformedAssetId);
        queue.push({
          name: "publication.dispatch",
          workspaceId: input.workspaceId,
          payload: { publicationId: input.publication.id },
          attempt: 0,
          idempotencyKey: `dispatch:${input.publication.id}`,
        });
        return {
          asset: transformedAsset,
          recipeHash: input.expectedRecipeHash,
          reused: false,
        };
      },
    },
    clock: () => now,
  };

  const ingestResult = await makeSourceIngestHandler({
    ...dependencies,
    readCursor: async () => null,
  })({
    name: "source.ingest",
    workspaceId,
    payload: { connectedAccountId: accountId, cursor: null },
    attempt: 0,
    idempotencyKey: "ingest-fixture",
  });
  assert.equal(ingestResult.outcome, "succeeded");
  assert.equal(sources.get(sourceId)?.caption, "Fixture caption");

  const triggerJob = takeJob(queue, "workflow.trigger");
  assert.equal(
    (await makeWorkflowTriggerHandler(dependencies)(triggerJob)).outcome,
    "succeeded",
  );
  for (const row of triggerRepo.publications.values()) publications.set(row.id, row);
  const transformRecord = [...triggerRepo.outbox.values()][0];
  assert.equal(transformRecord?.topic, "media.transform");
  const publicationId = requiredString(transformRecord?.payload.publicationId) as PublicationId;
  const transformJob: JobRequest<"media.transform"> = {
    name: "media.transform",
    workspaceId,
    payload: {
      publicationId,
      recipeHash: requiredString(transformRecord?.payload.recipeHash),
    },
    attempt: 0,
    idempotencyKey: `transform:${publicationId}`,
  };
  assert.equal(
    (await makeMediaTransformHandler(dependencies)(transformJob)).outcome,
    "succeeded",
  );
  assert.equal(publicationAssets.get(publicationId), transformedAssetId);

  const dispatchJob = takeJob(queue, "publication.dispatch");
  assert.equal(
    (await makePublicationDispatchHandler(dependencies)(dispatchJob)).outcome,
    "succeeded",
  );

  const published = publications.get(publicationId);
  assert.equal(published?.state, "published");
  assert.match(published?.providerPostId ?? "", /^mock-post-/);
  assert.deepEqual(events, [{
    name: "publication.succeeded",
    workspaceId,
    emittedAt: now.toISOString(),
    payload: {
      publicationId,
      providerPostId: published?.providerPostId,
    },
  }]);
});

function eventedPublicationRepo(
  rows: Map<PublicationId, Publication>,
  media: Map<PublicationId, MediaAssetId>,
  containerIds: Map<PublicationId, string>,
  events: AnyEvent[],
): PublicationRepo {
  return {
    get: async (id) => rows.get(id) ?? null,
    async updateState(input) {
      const current = rows.get(input.id);
      if (!current || current.state !== input.expected) {
        throw new Error("stale publication transition");
      }
      const updated: Publication = {
        ...current,
        state: input.next,
        providerPostId:
          input.providerPostId === undefined ? current.providerPostId : input.providerPostId,
        publishedAt:
          input.publishedAt === undefined ? current.publishedAt : input.publishedAt,
        lastError: input.lastError === undefined ? current.lastError : input.lastError,
        attempts: current.attempts + (input.incrementAttempts ? 1 : 0),
        updatedAt: now.toISOString(),
      };
      rows.set(input.id, updated);
      if (input.next === "published") {
        if (!updated.providerPostId) throw new Error("published event requires provider post id");
        events.push({
          name: "publication.succeeded",
          workspaceId: updated.workspaceId,
          emittedAt: now.toISOString(),
          payload: {
            publicationId: updated.id,
            providerPostId: updated.providerPostId,
          },
        });
      }
      return updated;
    },
    async setContainerId(input) {
      containerIds.set(input.id, input.containerId);
    },
    async getContainerId(id) {
      return containerIds.get(id) ?? null;
    },
    async getMediaAssetId(id) {
      return media.get(id) ?? null;
    },
  };
}

function takeJob<N extends AnyJobRequest["name"]>(
  queue: AnyJobRequest[],
  name: N,
): Extract<AnyJobRequest, { name: N }> {
  const index = queue.findIndex((job) => job.name === name);
  if (index < 0) throw new Error(`missing ${name} job`);
  return queue.splice(index, 1)[0] as Extract<AnyJobRequest, { name: N }>;
}

function deterministicIds(): () => string {
  let value = 600;
  return () => `00000000-0000-4000-8000-${String(++value).padStart(12, "0")}`;
}

function sandboxCredential(): ProviderCredentialRef {
  return {
    vaultRef: "vault:sandbox" as ProviderCredentialRef["vaultRef"],
    externalId: account.externalId,
    handle: account.handle,
    displayName: account.displayName,
    avatarUrl: null,
    grantedScopes: ["instagram_content_publish"],
    expiresAt: null,
  };
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) throw new Error("expected string");
  return value;
}

const account: ConnectedAccount = {
  id: accountId,
  workspaceId,
  provider: "instagram",
  externalId: "sandbox-external-id",
  handle: "sandbox_creator",
  displayName: "Sandbox creator",
  avatarUrl: null,
  scopes: ["instagram_content_publish"],
  status: "active",
  expiresAt: null,
  needsReauth: false,
  lastVerifiedAt: now.toISOString(),
  createdAt: now.toISOString(),
};
const workflow: Workflow = {
  id: workflowId,
  workspaceId,
  name: "Sandbox IG route",
  enabled: true,
  source: { kind: "connected_account", connectedAccountId: accountId },
  destinations: [{
    connectedAccountId: accountId,
    provider: "instagram",
    settings: {
      provider: "instagram",
      publishAs: "reel",
      firstComment: null,
      templateId: null,
    },
  }],
  schedule: { kind: "immediate" },
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
};
const sourceFixture: SourceContent = {
  id: sourceId,
  workspaceId,
  origin: {
    kind: "provider",
    provider: "instagram",
    externalPostId: "fixture-post",
    url: "https://www.instagram.com/reel/FIXTURE/",
  },
  title: null,
  caption: "Fixture caption",
  mediaKind: "video",
  primaryAssetId: originalAssetId,
  ingestedAt: now.toISOString(),
  createdAt: now.toISOString(),
};
const originalAsset: MediaAsset = {
  id: originalAssetId,
  workspaceId,
  sourceContentId: sourceId,
  kind: "video",
  storageKey: "media/original.mp4",
  mimeType: "video/mp4",
  bytes: 1_000,
  width: 1920,
  height: 1080,
  durationMs: 10_000,
  aspectRatio: "16:9",
  checksum: "a".repeat(64),
  createdAt: now.toISOString(),
};
const transformedAsset: MediaAsset = {
  ...originalAsset,
  id: transformedAssetId,
  storageKey: "media/transformed.mp4",
  width: 1080,
  height: 1920,
  aspectRatio: "9:16",
  checksum: "b".repeat(64),
};
