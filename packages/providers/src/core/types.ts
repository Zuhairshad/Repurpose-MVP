import type {
  ProviderId,
  ProviderCapability,
  ConnectedAccount,
  ConnectedAccountId,
  WorkspaceId,
  UserId,
  SourceContent,
  MediaAsset,
  DestinationSettings,
  ErrorEnvelope,
} from "@repurpose/contracts";
import type { VaultRef } from "@repurpose/token-vault";

/**
 * Opaque handle a Provider hands back after authorization succeeds. The vault
 * stores the actual token envelope; only the ref lives in Postgres.
 */
export interface ProviderCredentialRef {
  vaultRef: VaultRef;
  externalId: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  grantedScopes: readonly string[];
  expiresAt: string | null;
}

export interface AuthorizationStartInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  returnTo: string;
  redirectUri: string;
}

export interface AuthorizationStartResult {
  authorizeUrl: string;
  state: string;
}

export interface AuthorizationCallbackInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  state: string;
  code: string;
  redirectUri: string;
}

export interface DiscoveredIdentity {
  externalId: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: string | null;
}

export interface SourceListQuery {
  /** Workspace context required to construct workspace-bound SourceContent rows. */
  workspaceId: WorkspaceId;
  cursor: string | null;
  limit: number;
  since: string | null;
}

export interface SourceListPage {
  items: readonly SourceContent[];
  nextCursor: string | null;
}

export interface FetchedSourceAsset {
  descriptor: {
    url: string;
    expiresAt: string | null;
    contentType: string | null;
    bytes: number | null;
  };
}

export interface PublicationInitInput {
  workspaceId: WorkspaceId;
  credential: ProviderCredentialRef;
  source: SourceContent;
  primaryAsset: MediaAsset | null;
  /**
   * Publicly-accessible HTTPS URL of `primaryAsset`. The worker signs the
   * storage-facade URL just before calling `initializePublication` — provider
   * adapters never touch storage directly. Meta/TikTok both require a URL they
   * can fetch from their own servers, so `null` is only valid for direct-upload
   * flows (currently unused; CP6 TikTok upload will use a different code path).
   */
  assetUrl: string | null;
  destination: DestinationSettings;
  idempotencyKey: string;
  /** Rendered caption per template — providers apply verbatim. */
  caption?: string | null;
}

export interface PublicationInitResult {
  containerId: string;
  requiresUpload: boolean;
}

export interface PublicationPublishInput {
  workspaceId: WorkspaceId;
  credential: ProviderCredentialRef;
  containerId: string;
  destination: DestinationSettings;
  idempotencyKey: string;
  /** Rendered caption needed by providers that apply text at finalization. */
  caption?: string | null;
}

export interface PublicationPublishResult {
  providerPostId: string | null;
  state: "processing" | "published";
}

export interface PublicationStatusResult {
  providerPostId: string | null;
  state: "processing" | "published" | "failed";
  error: ErrorEnvelope | null;
}

export interface WebhookEventInput {
  rawBody: Uint8Array;
  headers: Readonly<Record<string, string>>;
}

export interface WebhookEventResult {
  dedupeKey: string;
  /** Database account ids are resolved only after parsing via service-role lookup. */
  affectedAccountIds: readonly ConnectedAccountId[];
  affectedExternalIds: readonly string[];
}

/**
 * The Provider port. Meta and TikTok adapters implement this. Route handlers
 * never talk to a provider client directly — they go through here so the
 * behavior is uniform, testable, and safe-publish-gated.
 */
export interface Provider {
  readonly id: ProviderId;
  describeCapabilities(): ProviderCapability;

  // OAuth
  startAuthorization(input: AuthorizationStartInput): Promise<AuthorizationStartResult>;
  completeAuthorization(
    input: AuthorizationCallbackInput,
  ): Promise<ProviderCredentialRef>;
  describeGrantedScopes(credential: ProviderCredentialRef): Promise<readonly string[]>;
  discoverIdentities(
    credential: ProviderCredentialRef,
  ): Promise<readonly DiscoveredIdentity[]>;
  verifyConnection(
    account: ConnectedAccount,
    credential: ProviderCredentialRef,
  ): Promise<{ ok: true } | { ok: false; error: ErrorEnvelope }>;
  revoke(credential: ProviderCredentialRef): Promise<void>;

  // Source content
  listSourceContent(
    credential: ProviderCredentialRef,
    query: SourceListQuery,
  ): Promise<SourceListPage>;
  fetchSourceAsset(
    credential: ProviderCredentialRef,
    externalPostId: string,
  ): Promise<FetchedSourceAsset>;

  // Publication
  validateDestination(destination: DestinationSettings): Promise<void>;
  initializePublication(input: PublicationInitInput): Promise<PublicationInitResult>;
  uploadMedia?(input: {
    credential: ProviderCredentialRef;
    containerId: string;
    bytes: Uint8Array | ReadableStream<Uint8Array>;
    contentType: string;
  }): Promise<void>;
  publish(input: PublicationPublishInput): Promise<PublicationPublishResult>;
  postFirstComment?(input: {
    credential: ProviderCredentialRef;
    providerPostId: string;
    text: string;
  }): Promise<void>;
  getPublicationStatus(
    credential: ProviderCredentialRef,
    containerOrPostId: string,
  ): Promise<PublicationStatusResult>;

  // Webhooks
  handleWebhookEvent(input: WebhookEventInput): Promise<WebhookEventResult>;
}
