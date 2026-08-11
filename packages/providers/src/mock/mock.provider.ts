import { PROVIDER_CAPABILITIES, makeError } from "@repurpose/contracts";
import type {
  ProviderCapability,
  ProviderId,
  ConnectedAccount,
  ErrorEnvelope,
} from "@repurpose/contracts";
import type { VaultRef } from "@repurpose/token-vault";

import type {
  Provider,
  ProviderCredentialRef,
  AuthorizationStartInput,
  AuthorizationStartResult,
  AuthorizationCallbackInput,
  DiscoveredIdentity,
  SourceListPage,
  SourceListQuery,
  FetchedSourceAsset,
  PublicationInitInput,
  PublicationInitResult,
  PublicationPublishInput,
  PublicationPublishResult,
  PublicationStatusResult,
  WebhookEventInput,
  WebhookEventResult,
} from "../core/types";
import { webhookDedupeKey } from "../core/webhook";

/**
 * A `Provider` implementation with no network calls. Used by:
 *   - CI/E2E tests that need to walk the full publish path with
 *     `PUBLISH_MODE=disabled` and assert the safe-publish gate throws.
 *   - Local dev when the operator has no provider credentials.
 *
 * Intentionally trivial: it never talks to a real API and never claims more
 * capabilities than the shared matrix. Any adapter shape change here signals
 * a Provider port contract drift.
 */
export interface MockProviderConfig {
  id?: ProviderId;
  now?: () => Date;
  nextExternalId?: () => string;
}

export function createMockProvider(cfg: MockProviderConfig = {}): Provider {
  const id: ProviderId = cfg.id ?? "instagram";
  const now = cfg.now ?? (() => new Date());
  let counter = 0;
  const nextId = cfg.nextExternalId ?? (() => `mock-${++counter}`);

  return {
    id,
    describeCapabilities(): ProviderCapability {
      return PROVIDER_CAPABILITIES[id];
    },

    async startAuthorization(input: AuthorizationStartInput): Promise<AuthorizationStartResult> {
      const state = `mock-state-${nextId()}`;
      const url = new URL(`https://mock.local/${id}/authorize`);
      url.searchParams.set("state", state);
      url.searchParams.set("redirect_uri", input.redirectUri);
      return { authorizeUrl: url.toString(), state };
    },

    async completeAuthorization(_input: AuthorizationCallbackInput): Promise<ProviderCredentialRef> {
      const externalId = nextId();
      const expiresAt = new Date(now().getTime() + 60 * 60_000).toISOString();
      return {
        vaultRef: `mock-vault-${externalId}` as VaultRef,
        externalId,
        handle: `mock_${externalId}`,
        displayName: `Mock ${externalId}`,
        avatarUrl: null,
        grantedScopes: [],
        expiresAt,
      };
    },

    async describeGrantedScopes(credential): Promise<readonly string[]> {
      return credential.grantedScopes;
    },

    async discoverIdentities(): Promise<readonly DiscoveredIdentity[]> {
      const externalId = nextId();
      return [
        {
          externalId,
          handle: `mock_${externalId}`,
          displayName: `Mock ${externalId}`,
          avatarUrl: null,
          role: "OWNER",
        },
      ];
    },

    async verifyConnection(_account: ConnectedAccount, _credential: ProviderCredentialRef): Promise<{ ok: true } | { ok: false; error: ErrorEnvelope }> {
      return { ok: true };
    },

    async revoke(): Promise<void> {
      /* no-op */
    },

    async listSourceContent(_credential, _query: SourceListQuery): Promise<SourceListPage> {
      return { items: [], nextCursor: null };
    },

    async fetchSourceAsset(_credential, externalPostId): Promise<FetchedSourceAsset> {
      return {
        descriptor: {
          url: `https://mock.local/${id}/media/${externalPostId}`,
          expiresAt: new Date(now().getTime() + 10 * 60_000).toISOString(),
          contentType: "video/mp4",
          bytes: null,
        },
      };
    },

    async validateDestination(): Promise<void> {
      /* mock accepts any destination */
    },

    async initializePublication(input: PublicationInitInput): Promise<PublicationInitResult> {
      void input.assetUrl; // accepted, ignored in mock
      return { containerId: `mock-container-${nextId()}`, requiresUpload: false };
    },

    async publish(input: PublicationPublishInput): Promise<PublicationPublishResult> {
      return {
        providerPostId: `mock-post-${input.containerId}`,
        state: "published",
      };
    },

    async getPublicationStatus(_credential, containerOrPostId): Promise<PublicationStatusResult> {
      return {
        providerPostId: containerOrPostId,
        state: "published",
        error: null,
      };
    },

    async handleWebhookEvent(input: WebhookEventInput): Promise<WebhookEventResult> {
      const dedupeKey = webhookDedupeKey({
        provider: id,
        deliveryId: input.headers["x-delivery-id"] ?? null,
        rawBody: input.rawBody,
      });
      return { dedupeKey, affectedAccountIds: [], affectedExternalIds: [] };
    },
  };
}

/**
 * Sentinel provider that always returns `not_implemented`. Useful for wiring
 * a queue route without pretending the real adapter exists yet.
 */
export function createNotImplementedProvider(id: ProviderId): Provider {
  const notImplemented = (op: string): never => {
    const env = makeError("not_implemented", `${id}.${op} not implemented`, {
      userMessage: "This provider action is not available yet.",
    });
    const err = new Error(env.message) as Error & { envelope: ErrorEnvelope };
    err.envelope = env;
    throw err;
  };

  return {
    id,
    describeCapabilities: () => PROVIDER_CAPABILITIES[id],
    startAuthorization: async () => notImplemented("startAuthorization"),
    completeAuthorization: async () => notImplemented("completeAuthorization"),
    describeGrantedScopes: async () => notImplemented("describeGrantedScopes"),
    discoverIdentities: async () => notImplemented("discoverIdentities"),
    verifyConnection: async () => notImplemented("verifyConnection"),
    revoke: async () => notImplemented("revoke"),
    listSourceContent: async () => notImplemented("listSourceContent"),
    fetchSourceAsset: async () => notImplemented("fetchSourceAsset"),
    validateDestination: async () => notImplemented("validateDestination"),
    initializePublication: async () => notImplemented("initializePublication"),
    publish: async () => notImplemented("publish"),
    getPublicationStatus: async () => notImplemented("getPublicationStatus"),
    handleWebhookEvent: async () => notImplemented("handleWebhookEvent"),
  };
}
