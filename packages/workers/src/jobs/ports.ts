import type {
  ConnectedAccount,
  ConnectedAccountId,
  DestinationSettings,
  ErrorEnvelope,
  MediaAsset,
  MediaAssetId,
  Publication,
  PublicationId,
  PublicationState,
  SourceContent,
  SourceContentId,
  Workflow,
  WorkflowId,
  WorkspaceId,
} from "@repurpose/contracts";
import type { Provider, ProviderCredentialRef } from "@repurpose/providers";

/**
 * Repository ports — jobs never touch @repurpose/db directly. Session A's
 * migration 0002 (oauth_transactions/webhook_deliveries/publication_attempts/
 * outbox/ingest_cursors) is the eventual backing store; until then, tests use
 * the in-memory adapters in `./in-memory-repo.ts` and the queue route wires a
 * DB-backed adapter once the tables land.
 */

export interface PublicationRepo {
  get(id: PublicationId): Promise<Publication | null>;
  updateState(input: {
    id: PublicationId;
    expected: PublicationState;
    next: PublicationState;
    providerPostId?: string | null;
    publishedAt?: string | null;
    lastError?: ErrorEnvelope | null;
    incrementAttempts?: boolean;
  }): Promise<Publication>;
  setContainerId(input: {
    id: PublicationId;
    containerId: string;
  }): Promise<void>;
  getContainerId(id: PublicationId): Promise<string | null>;
}

export interface WorkflowRepo {
  get(id: WorkflowId): Promise<Workflow | null>;
}

export interface ConnectedAccountRepo {
  get(id: ConnectedAccountId): Promise<ConnectedAccount | null>;
  getCredential(id: ConnectedAccountId): Promise<ProviderCredentialRef | null>;
}

export interface SourceContentRepo {
  get(id: SourceContentId): Promise<SourceContent | null>;
}

export interface MediaAssetRepo {
  get(id: MediaAssetId): Promise<MediaAsset | null>;
}

export interface PublicationAttemptRepo {
  /**
   * Insert a `publication_attempts` row keyed by `idempotencyKey`. Returns
   * `true` on insert, `false` if the key was already present (duplicate =
   * safe skip).
   */
  claim(input: {
    workspaceId: WorkspaceId;
    publicationId: PublicationId;
    attemptNo: number;
    idempotencyKey: string;
    startedAt: string;
  }): Promise<boolean>;
  markOutcome(input: {
    idempotencyKey: string;
    finishedAt: string;
    outcome: "succeeded" | "failed" | "retry";
    error?: ErrorEnvelope | null;
  }): Promise<void>;
}

/**
 * Atomic workflow fan-out boundary. Implementations MUST create every
 * publication and matching outbox row in one transaction. A retry with the
 * same idempotency key must return the original publication IDs.
 */
export interface WorkflowTriggerRepo {
  trigger(input: {
    workspaceId: WorkspaceId;
    workflow: Workflow;
    source: SourceContent;
    scheduledFor: string;
    idempotencyKey: string;
  }): Promise<{ publicationIds: readonly PublicationId[] }>;
}

/**
 * Storage facade port — worker signs an HTTPS URL Meta can fetch. Real impl
 * arrives with request `b-storage-facade.md`; tests use the in-memory adapter
 * which just returns a synthetic URL.
 */
export interface AssetUrlSigner {
  signAssetUrl(input: {
    workspaceId: string;
    storageKey: string;
    ttlSeconds: number;
  }): Promise<{ url: string; expiresAt: string }>;
}

/** Registry passed to every job handler. */
export interface JobDependencies {
  publications: PublicationRepo;
  workflows: WorkflowRepo;
  accounts: ConnectedAccountRepo;
  sources: SourceContentRepo;
  assets: MediaAssetRepo;
  attempts: PublicationAttemptRepo;
  workflowTriggers: WorkflowTriggerRepo;
  signer: AssetUrlSigner;
  providers: Readonly<Record<string, Provider>>;
  clock: () => Date;
}
