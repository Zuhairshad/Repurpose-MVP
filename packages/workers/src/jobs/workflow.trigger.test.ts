import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  ConnectedAccountId,
  MediaAsset,
  MediaAssetId,
  SourceContent,
  SourceContentId,
  Workflow,
  WorkflowId,
  WorkspaceId,
} from "@repurpose/contracts";

import { makeWorkflowTriggerHandler } from "./workflow.trigger";
import { createInMemoryWorkflowTriggerRepo } from "./workflow-trigger.in-memory";
import type { JobDependencies } from "./ports";

const workspaceId = "00000000-0000-4000-8000-000000000001" as WorkspaceId;
const workflowId = "00000000-0000-4000-8000-000000000002" as WorkflowId;
const sourceContentId = "00000000-0000-4000-8000-000000000003" as SourceContentId;
const now = new Date("2027-02-03T04:05:00.000Z");

const workflow: Workflow = {
  id: workflowId,
  workspaceId,
  name: "Two destinations",
  enabled: true,
  source: { kind: "manual_upload" },
  destinations: [
    {
      connectedAccountId: "00000000-0000-4000-8000-000000000011" as ConnectedAccountId,
      provider: "facebook",
      settings: {
        provider: "facebook",
        publishAs: "feed",
        pageId: "page-1",
        templateId: null,
      },
    },
    {
      connectedAccountId: "00000000-0000-4000-8000-000000000012" as ConnectedAccountId,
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
  caption: "A source",
  mediaKind: "video",
  primaryAssetId: null,
  ingestedAt: now.toISOString(),
  createdAt: now.toISOString(),
};

function dependencies(triggerRepo: ReturnType<typeof createInMemoryWorkflowTriggerRepo>): JobDependencies {
  return {
    publications: missingDependency(),
    workflows: { get: async (id) => id === workflowId ? workflow : null },
    accounts: missingDependency(),
    sources: { get: async (id) => id === sourceContentId ? source : null },
    assets: missingDependency(),
    attempts: missingDependency(),
    workflowTriggers: triggerRepo,
    signer: missingDependency(),
    providers: {},
    clock: () => now,
  };
}

test("two destinations create two publications and two outbox rows", async () => {
  let sequence = 0;
  const repo = createInMemoryWorkflowTriggerRepo({
    id: () => `generated-${++sequence}`,
    now: () => now,
  });
  const handler = makeWorkflowTriggerHandler(dependencies(repo));

  const result = await handler(request("trigger-1"));

  assert.equal(result.outcome, "succeeded");
  assert.equal(repo.publications.size, 2);
  assert.equal(repo.outbox.size, 2);
  assert.deepEqual(
    [...repo.publications.values()].map((item) => item.connectedAccountId),
    workflow.destinations.map((item) => item.connectedAccountId),
  );
  assert.deepEqual(
    [...repo.outbox.values()].map((item) => item.topic),
    ["publication.dispatch", "publication.dispatch"],
  );
});

test("media-bearing publications route through deterministic transforms", async () => {
  let sequence = 0;
  const repo = createInMemoryWorkflowTriggerRepo({
    id: () => `media-${++sequence}`,
    now: () => now,
  });
  const deps = dependencies(repo);
  const assetId = "00000000-0000-4000-8000-000000000020" as MediaAssetId;
  const mediaAsset: MediaAsset = {
    id: assetId,
    workspaceId,
    sourceContentId,
    kind: "video",
    storageKey: "media/source.mp4",
    mimeType: "video/mp4",
    bytes: 100,
    width: 1920,
    height: 1080,
    durationMs: 10_000,
    aspectRatio: "16:9",
    checksum: "b".repeat(64),
    createdAt: now.toISOString(),
  };
  deps.sources.get = async () => ({ ...source, primaryAssetId: assetId });
  deps.assets = { get: async (id) => id === assetId ? mediaAsset : null };

  const result = await makeWorkflowTriggerHandler(deps)(request("media-trigger"));

  assert.equal(result.outcome, "succeeded");
  assert.deepEqual([...repo.outbox.values()].map((item) => item.topic), [
    "media.transform",
    "media.transform",
  ]);
  for (const row of repo.outbox.values()) {
    assert.match(String(row.payload.recipeHash), /^[a-f0-9]{64}$/);
  }
});

test("outbox failure rolls the publication batch back", async () => {
  const repo = createInMemoryWorkflowTriggerRepo({
    id: (() => { let sequence = 0; return () => `generated-${++sequence}`; })(),
    now: () => now,
    failOutboxAt: 1,
  });
  const handler = makeWorkflowTriggerHandler(dependencies(repo));

  const result = await handler(request("trigger-fails"));

  assert.equal(result.outcome, "retry");
  assert.equal(repo.publications.size, 0);
  assert.equal(repo.outbox.size, 0);
});

test("replaying the same trigger idempotency key does not duplicate rows", async () => {
  let sequence = 0;
  const repo = createInMemoryWorkflowTriggerRepo({
    id: () => `generated-${++sequence}`,
    now: () => now,
  });
  const handler = makeWorkflowTriggerHandler(dependencies(repo));

  assert.equal((await handler(request("same-trigger"))).outcome, "succeeded");
  assert.equal((await handler(request("same-trigger"))).outcome, "succeeded");
  assert.equal(repo.publications.size, 2);
  assert.equal(repo.outbox.size, 2);
});

function request(idempotencyKey: string) {
  return {
    name: "workflow.trigger" as const,
    workspaceId,
    payload: { workflowId, sourceContentId },
    attempt: 0,
    idempotencyKey,
  };
}

function missingDependency<T>(): T {
  return new Proxy({}, {
    get() {
      throw new Error("unexpected dependency access");
    },
  }) as T;
}
