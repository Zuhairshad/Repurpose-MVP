import assert from "node:assert/strict";
import test from "node:test";

import type {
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

import type { JobRequest } from "../runtime/envelope";
import { makeMediaTransformHandler } from "./media.transform";
import type { JobDependencies } from "./ports";

const workspaceId = "11111111-1111-4111-8111-111111111111" as WorkspaceId;

test("validates workspace ownership and delegates a pending publication transform", async () => {
  let calls = 0;
  const handler = makeMediaTransformHandler(dependencies({
    async transformAndEnqueue(input) {
      calls += 1;
      assert.equal(input.sourceUrl, "https://storage.example/source");
      assert.equal(input.expectedRecipeHash, "a".repeat(64));
      return { asset, recipeHash: input.expectedRecipeHash, reused: false };
    },
  }));
  assert.deepEqual(await handler(request()), { outcome: "succeeded" });
  assert.equal(calls, 1);
});

test("missing production media dependencies fail retryably without signing", async () => {
  let signed = false;
  const deps = dependencies(undefined);
  deps.signer = {
    async signAssetUrl() {
      signed = true;
      throw new Error("should not sign");
    },
  };
  const result = await makeMediaTransformHandler(deps)(request());
  assert.equal(result.outcome, "retry");
  assert.equal(result.error?.code, "internal_error");
  assert.equal(signed, false);
});

test("cross-workspace publication is hidden and does not transform", async () => {
  let calls = 0;
  const deps = dependencies({
    async transformAndEnqueue() {
      calls += 1;
      return { asset, recipeHash: "a".repeat(64), reused: false };
    },
  });
  deps.publications.get = async () => ({ ...publication, workspaceId: "other" as WorkspaceId });
  const result = await makeMediaTransformHandler(deps)(request());
  assert.equal(result.error?.code, "not_found");
  assert.equal(calls, 0);
});

function request(): JobRequest<"media.transform"> {
  return {
    name: "media.transform",
    workspaceId,
    payload: { publicationId: publication.id, recipeHash: "a".repeat(64) },
    attempt: 0,
    idempotencyKey: "media-job-1",
  };
}

function dependencies(mediaTransforms: JobDependencies["mediaTransforms"]): JobDependencies {
  return {
    publications: {
      get: async () => publication,
      updateState: async () => publication,
      setContainerId: async () => undefined,
      getContainerId: async () => null,
    },
    workflows: { get: async () => workflow },
    accounts: {
      get: async () => account,
      getCredential: async () => null,
    },
    sources: { get: async () => source },
    assets: { get: async () => asset },
    attempts: {
      claim: async () => false,
      markOutcome: async () => undefined,
    },
    workflowTriggers: { trigger: async () => ({ publicationIds: [] }) },
    signer: {
      signAssetUrl: async () => ({
        url: "https://storage.example/source",
        expiresAt: "2026-08-11T00:15:00.000Z",
      }),
    },
    providers: {},
    mediaTransforms,
    clock: () => new Date("2026-08-11T00:00:00.000Z"),
  };
}

const publication: Publication = {
  id: "publication-1" as PublicationId,
  workspaceId,
  workflowId: "workflow-1" as WorkflowId,
  connectedAccountId: "account-1" as ConnectedAccountId,
  sourceContentId: "source-1" as SourceContentId,
  state: "pending",
  providerPostId: null,
  scheduledFor: null,
  publishedAt: null,
  attempts: 0,
  lastError: null,
  createdAt: "2026-08-11T00:00:00.000Z",
  updatedAt: "2026-08-11T00:00:00.000Z",
};

const workflow: Workflow = {
  id: publication.workflowId,
  workspaceId,
  name: "Route",
  enabled: true,
  source: { kind: "manual_upload" },
  destinations: [{
    connectedAccountId: publication.connectedAccountId,
    provider: "instagram",
    settings: { provider: "instagram", publishAs: "reel", firstComment: null, templateId: null },
  }],
  schedule: { kind: "immediate" },
  createdAt: publication.createdAt,
  updatedAt: publication.updatedAt,
};

const source: SourceContent = {
  id: publication.sourceContentId,
  workspaceId,
  origin: { kind: "upload" },
  title: null,
  caption: null,
  mediaKind: "video",
  primaryAssetId: "asset-1" as MediaAssetId,
  ingestedAt: publication.createdAt,
  createdAt: publication.createdAt,
};

const asset: MediaAsset = {
  id: source.primaryAssetId!,
  workspaceId,
  sourceContentId: source.id,
  kind: "video",
  storageKey: "media/source.mp4",
  mimeType: "video/mp4",
  bytes: 100,
  width: 1920,
  height: 1080,
  durationMs: 10_000,
  aspectRatio: "16:9",
  checksum: "b".repeat(64),
  createdAt: publication.createdAt,
};

const account: ConnectedAccount = {
  id: publication.connectedAccountId,
  workspaceId,
  provider: "instagram",
  externalId: "external-1",
  handle: "creator",
  displayName: "Creator",
  avatarUrl: null,
  scopes: [],
  status: "active",
  expiresAt: null,
  needsReauth: false,
  lastVerifiedAt: null,
  createdAt: publication.createdAt,
};
