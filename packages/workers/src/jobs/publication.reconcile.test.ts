import assert from "node:assert/strict";
import { test } from "node:test";

import {
  makeError,
  type ConnectedAccount,
  type ConnectedAccountId,
  type Publication,
  type PublicationId,
  type Workflow,
  type WorkflowId,
  type WorkspaceId,
} from "@repurpose/contracts";
import {
  createMockProvider,
  type ProviderCredentialRef,
} from "@repurpose/providers";

import { makePublicationReconcileHandler } from "./publication.reconcile";
import type { JobDependencies } from "./ports";

const workspaceId = "00000000-0000-4000-8000-000000000401" as WorkspaceId;
const accountId = "00000000-0000-4000-8000-000000000402" as ConnectedAccountId;
const workflowId = "00000000-0000-4000-8000-000000000403" as WorkflowId;
const publicationId = "00000000-0000-4000-8000-000000000404" as PublicationId;
const timestamp = "2026-08-11T00:00:00.000Z";

test("reconciliation honors provider Retry-After without failing the publication", async () => {
  const rateLimit = makeError("rate_limited", "provider busy", {
    retryable: true,
    fields: { retryAfterSeconds: "23" },
  });
  const base = createMockProvider({ id: "instagram" });
  const provider = {
    ...base,
    async getPublicationStatus() {
      return { providerPostId: null, state: "failed" as const, error: rateLimit };
    },
  };
  let updateCalls = 0;
  const dependencies = deps();
  dependencies.providers = { instagram: provider };
  dependencies.publications.updateState = async () => {
    updateCalls++;
    return publication;
  };

  const result = await makePublicationReconcileHandler(dependencies)({
    name: "publication.reconcile",
    workspaceId,
    payload: { publicationId, attempt: 0 },
    attempt: 0,
    idempotencyKey: "reconcile-rate-limit",
  });
  assert.equal(result.outcome, "retry");
  assert.equal(result.retryAfterSeconds, 23);
  assert.equal(updateCalls, 0);
});

function deps(): JobDependencies {
  return {
    publications: {
      get: async () => publication,
      updateState: async () => publication,
      setContainerId: async () => undefined,
      getContainerId: async () => "container-1",
    },
    workflows: { get: async () => workflow },
    accounts: {
      get: async () => account,
      getCredential: async () => credential,
    },
    sources: unused(),
    assets: unused(),
    attempts: unused(),
    workflowTriggers: unused(),
    signer: unused(),
    providers: {},
    clock: () => new Date(timestamp),
  };
}

const publication: Publication = {
  id: publicationId,
  workspaceId,
  workflowId,
  connectedAccountId: accountId,
  sourceContentId: "00000000-0000-4000-8000-000000000405" as Publication["sourceContentId"],
  state: "processing",
  providerPostId: null,
  scheduledFor: null,
  publishedAt: null,
  attempts: 0,
  lastError: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const workflow: Workflow = {
  id: workflowId,
  workspaceId,
  name: "IG route",
  enabled: true,
  source: { kind: "manual_upload" },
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
  createdAt: timestamp,
  updatedAt: timestamp,
};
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
  createdAt: timestamp,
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

function unused<T>(): T {
  return new Proxy({}, {
    get() {
      throw new Error("unexpected dependency access");
    },
  }) as T;
}
