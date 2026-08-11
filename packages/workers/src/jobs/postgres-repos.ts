import {
  makeError,
  type AspectRatio,
  type ConnectedAccount,
  type ConnectedAccountId,
  type ConnectionStatus,
  type DestinationBinding,
  type DestinationSettings,
  type ErrorEnvelope,
  type MediaAsset,
  type MediaAssetId,
  type MediaKind,
  type ProviderId,
  type Publication,
  type PublicationId,
  type PublicationState,
  type ScheduleRule,
  type SourceBinding,
  type SourceContent,
  type SourceContentId,
  type Workflow,
  type WorkflowId,
  type WorkspaceId,
} from "@repurpose/contracts";
import type { Provider, ProviderCredentialRef } from "@repurpose/providers";

import type { PublicationMediaCompletion } from "../media/job-service";
import type { MediaAssetStore } from "../media/pipeline";
import {
  isRecord,
  requireDatabaseData,
  type DatabaseClient,
} from "../runtime/postgres-client";
import type {
  AssetUrlSigner,
  JobDependencies,
  MediaTransformJobPort,
  PublishGate,
  WorkflowTriggerRepo,
} from "./ports";

export interface PostgresJobDependencies extends JobDependencies {
  readCursor(connectedAccountId: ConnectedAccountId): Promise<string | null>;
  writeCursor(input: {
    connectedAccountId: ConnectedAccountId;
    cursor: string | null;
  }): Promise<void>;
}

export interface PostgresJobDependenciesConfig {
  database: DatabaseClient;
  providers: Readonly<Record<string, Provider>>;
  signer: AssetUrlSigner;
  mediaTransforms?: MediaTransformJobPort;
  publishGate?: PublishGate;
  clock?: () => Date;
}

/** Concrete migration-0001/0005 adapters for the worker job ports. */
export function createPostgresJobDependencies(
  cfg: PostgresJobDependenciesConfig,
): PostgresJobDependencies {
  const db = cfg.database;
  const clock = cfg.clock ?? (() => new Date());

  const publications = {
    async get(id: PublicationId): Promise<Publication | null> {
      const result = await db.from("publications").select("*").eq("id", id).maybeSingle();
      const data = requireDatabaseData(result, "publications.get");
      return data === null ? null : mapPublication(expectRecord(data, "publication"));
    },

    async updateState(input: {
      id: PublicationId;
      expected: PublicationState;
      next: PublicationState;
      providerPostId?: string | null;
      publishedAt?: string | null;
      lastError?: ErrorEnvelope | null;
      incrementAttempts?: boolean;
    }): Promise<Publication> {
      const current = await this.get(input.id);
      if (!current) throw new Error("publications.updateState: publication not found");
      const patch: Record<string, unknown> = {
        state: input.next,
        updated_at: clock().toISOString(),
      };
      if (input.providerPostId !== undefined) patch.provider_post_id = input.providerPostId;
      if (input.publishedAt !== undefined) patch.published_at = input.publishedAt;
      if (input.lastError !== undefined) patch.last_error = input.lastError;
      if (input.incrementAttempts) patch.attempts = current.attempts + 1;

      const result = await db
        .from("publications")
        .update(patch)
        .eq("id", input.id)
        .eq("state", input.expected)
        .select("*")
        .maybeSingle();
      const data = requireDatabaseData(result, "publications.updateState");
      if (data === null) {
        throw new Error("publications.updateState failed: concurrent state transition");
      }
      return mapPublication(expectRecord(data, "publication"));
    },

    async setContainerId(input: { id: PublicationId; containerId: string }): Promise<void> {
      const result = await db
        .from("publications")
        .update({ provider_container_id: input.containerId, updated_at: clock().toISOString() })
        .eq("id", input.id)
        .select("id")
        .maybeSingle();
      const data = requireDatabaseData(result, "publications.setContainerId");
      if (data === null) throw new Error("publications.setContainerId: publication not found");
    },

    async getContainerId(id: PublicationId): Promise<string | null> {
      // This intentionally executes before provider initialization. Until the
      // requested migration 0006 adds the column, publishing fails closed with
      // no outbound provider side effect.
      const result = await db
        .from("publications")
        .select("provider_container_id")
        .eq("id", id)
        .maybeSingle();
      const data = requireDatabaseData(result, "publications.getContainerId");
      if (data === null) return null;
      return nullableString(expectRecord(data, "publication").provider_container_id);
    },

    async getMediaAssetId(id: PublicationId): Promise<MediaAssetId | null> {
      // Read before any provider side effect. Until A's CP4 migration adds the
      // column, transformed publication dispatch fails closed.
      const result = await db
        .from("publications")
        .select("media_asset_id")
        .eq("id", id)
        .maybeSingle();
      const data = requireDatabaseData(result, "publications.getMediaAssetId");
      if (data === null) return null;
      return nullableString(expectRecord(data, "publication").media_asset_id) as MediaAssetId | null;
    },
  };

  const workflows = {
    async get(id: WorkflowId): Promise<Workflow | null> {
      const workflowResult = await db.from("workflows").select("*").eq("id", id).maybeSingle();
      const workflowData = requireDatabaseData(workflowResult, "workflows.get");
      if (workflowData === null) return null;

      const destinationsResult = await db
        .from("workflow_destinations")
        .select("*")
        .eq("workflow_id", id)
        .order("created_at", { ascending: true });
      const destinationData = requireDatabaseData(destinationsResult, "workflow_destinations.list");
      const destinationRows = expectArray(destinationData, "workflow destinations")
        .map((item) => expectRecord(item, "workflow destination"));
      return mapWorkflow(expectRecord(workflowData, "workflow"), destinationRows);
    },
  };

  const accounts = {
    async get(id: ConnectedAccountId): Promise<ConnectedAccount | null> {
      const result = await db.from("connected_accounts").select("*").eq("id", id).maybeSingle();
      const data = requireDatabaseData(result, "connected_accounts.get");
      return data === null ? null : mapConnectedAccount(expectRecord(data, "connected account"));
    },

    async getCredential(id: ConnectedAccountId): Promise<ProviderCredentialRef | null> {
      const result = await db
        .from("connected_accounts")
        .select("external_id,handle,display_name,avatar_url,scopes,expires_at,token_vault_ref")
        .eq("id", id)
        .maybeSingle();
      const data = requireDatabaseData(result, "connected_accounts.getCredential");
      if (data === null) return null;
      const row = expectRecord(data, "connected account credential");
      return {
        vaultRef: requiredString(row.token_vault_ref, "token_vault_ref") as ProviderCredentialRef["vaultRef"],
        externalId: requiredString(row.external_id, "external_id"),
        handle: requiredString(row.handle, "handle"),
        displayName: nullableString(row.display_name),
        avatarUrl: nullableString(row.avatar_url),
        grantedScopes: stringArray(row.scopes, "scopes"),
        expiresAt: nullableString(row.expires_at),
      };
    },

    async markVerification(input: {
      id: ConnectedAccountId;
      workspaceId: WorkspaceId;
      verifiedAt: string;
      needsReauth: boolean;
    }): Promise<void> {
      const result = await db
        .from("connected_accounts")
        .update({
          status: input.needsReauth ? "needs_reauth" : "active",
          needs_reauth: input.needsReauth,
          last_verified_at: input.verifiedAt,
        })
        .eq("id", input.id)
        .eq("workspace_id", input.workspaceId);
      requireDatabaseData(result, "connected_accounts.markVerification");
    },
  };

  const sources = {
    async get(id: SourceContentId): Promise<SourceContent | null> {
      const result = await db.from("source_contents").select("*").eq("id", id).maybeSingle();
      const data = requireDatabaseData(result, "source_contents.get");
      return data === null ? null : mapSourceContent(expectRecord(data, "source content"));
    },

    async ingestProviderPage(input: {
      account: ConnectedAccount;
      items: readonly SourceContent[];
      nextCursor: string | null;
      checkpointAt: string;
    }): Promise<{ sourceContentIds: readonly SourceContentId[] }> {
      const items = input.items.map((item) => {
        if (
          item.workspaceId !== input.account.workspaceId ||
          item.origin.kind !== "provider" ||
          item.origin.provider !== input.account.provider
        ) {
          throw new Error("source ingest item binding mismatch");
        }
        return {
          external_post_id: item.origin.externalPostId,
          origin_url: item.origin.url,
          title: item.title,
          caption: item.caption,
          media_kind: item.mediaKind,
          primary_asset_id: item.primaryAssetId,
          ingested_at: item.ingestedAt,
          created_at: item.createdAt,
        };
      });
      const result = await db.rpc("ingest_provider_source_page", {
        p_workspace_id: input.account.workspaceId,
        p_connected_account_id: input.account.id,
        p_provider: input.account.provider,
        p_items: items,
        p_next_cursor: input.nextCursor,
        p_checkpoint_at: input.checkpointAt,
      });
      const data = requireDatabaseData(result, "ingest_provider_source_page");
      const rows = expectArray(data, "provider source ingest result");
      return {
        sourceContentIds: rows.map((value) => {
          if (typeof value === "string") return value as SourceContentId;
          const row = expectRecord(value, "provider source ingest row");
          return requiredString(row.source_content_id ?? row.id, "source_content_id") as SourceContentId;
        }),
      };
    },
  };

  const assets = {
    async get(id: MediaAssetId): Promise<MediaAsset | null> {
      const result = await db.from("media_assets").select("*").eq("id", id).maybeSingle();
      const data = requireDatabaseData(result, "media_assets.get");
      return data === null ? null : mapMediaAsset(expectRecord(data, "media asset"));
    },
  };

  const attempts = {
    async claim(input: {
      workspaceId: WorkspaceId;
      publicationId: PublicationId;
      attemptNo: number;
      idempotencyKey: string;
      startedAt: string;
    }): Promise<boolean> {
      const result = await db.from("publication_attempts").insert({
        workspace_id: input.workspaceId,
        publication_id: input.publicationId,
        attempt_no: input.attemptNo,
        idempotency_key: input.idempotencyKey,
        started_at: input.startedAt,
      });
      if (result.error?.code === "23505") return false;
      requireDatabaseData(result, "publication_attempts.claim");
      return true;
    },

    async markOutcome(input: {
      idempotencyKey: string;
      finishedAt: string;
      outcome: "succeeded" | "failed" | "retry";
      error?: ErrorEnvelope | null;
    }): Promise<void> {
      const result = await db
        .from("publication_attempts")
        .update({
          finished_at: input.finishedAt,
          outcome: input.outcome === "retry" ? "unknown" : input.outcome,
          error: input.error ?? null,
        })
        .eq("idempotency_key", input.idempotencyKey);
      requireDatabaseData(result, "publication_attempts.markOutcome");
    },
  };

  const workflowTriggers: WorkflowTriggerRepo = {
    async trigger(input) {
      const result = await db.rpc("create_workflow_publications_and_outbox", {
        p_workspace_id: input.workspaceId,
        p_workflow_id: input.workflow.id,
        p_source_content_id: input.source.id,
        p_scheduled_for: input.scheduledFor,
        p_idempotency_key: input.idempotencyKey,
        p_media_recipe_hashes: input.mediaRecipeHashes,
      });
      const data = requireDatabaseData(result, "create_workflow_publications_and_outbox");
      const rows = expectArray(data, "workflow trigger result");
      const publicationIds = rows.map((item) => {
        if (typeof item === "string") return item as PublicationId;
        const row = expectRecord(item, "workflow trigger row");
        return requiredString(row.publication_id ?? row.id, "publication_id") as PublicationId;
      });
      return { publicationIds };
    },
  };

  return {
    publications,
    workflows,
    accounts,
    sources,
    assets,
    attempts,
    workflowTriggers,
    signer: cfg.signer,
    providers: cfg.providers,
    mediaTransforms: cfg.mediaTransforms,
    publishGate: cfg.publishGate,
    clock,

    async readCursor(connectedAccountId) {
      const result = await db
        .from("ingest_cursors")
        .select("cursor")
        .eq("connected_account_id", connectedAccountId)
        .maybeSingle();
      const data = requireDatabaseData(result, "ingest_cursors.read");
      return data === null ? null : nullableString(expectRecord(data, "ingest cursor").cursor);
    },

    async writeCursor(input) {
      const account = await accounts.get(input.connectedAccountId);
      if (!account) throw new Error("ingest_cursors.write: connected account not found");
      const result = await db.from("ingest_cursors").upsert(
        {
          connected_account_id: input.connectedAccountId,
          workspace_id: account.workspaceId,
          cursor: input.cursor,
          checkpoint_at: clock().toISOString(),
        },
        { onConflict: "connected_account_id" },
      );
      requireDatabaseData(result, "ingest_cursors.write");
    },
  };
}

export function createPostgresMediaAssetStore(
  database: DatabaseClient,
  clock: () => Date = () => new Date(),
): MediaAssetStore {
  const findAsset = async (column: string, value: string, workspaceId: WorkspaceId) => {
    const result = await database
      .from("media_assets")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq(column, value)
      .maybeSingle();
    const data = requireDatabaseData(result, `media_assets.findBy.${column}`);
    return data === null ? null : mapMediaAsset(expectRecord(data, "media asset"));
  };
  return {
    async findByRecipeHash(workspaceId, recipeHash) {
      const result = await database
        .from("media_asset_variants")
        .select("media_asset_id")
        .eq("workspace_id", workspaceId)
        .eq("recipe_hash", recipeHash)
        .maybeSingle();
      const data = requireDatabaseData(result, "media_asset_variants.find");
      if (data === null) return null;
      const assetId = requiredString(
        expectRecord(data, "media asset variant").media_asset_id,
        "media_asset_id",
      );
      return findAsset("id", assetId, workspaceId);
    },

    findByStorageKey(workspaceId, storageKey) {
      return findAsset("storage_key", storageKey, workspaceId);
    },

    findByChecksum(workspaceId, checksum) {
      return findAsset("checksum", checksum, workspaceId);
    },

    async create(input) {
      const result = await database.from("media_assets").insert({
        workspace_id: input.workspaceId,
        source_content_id: input.sourceContentId,
        kind: input.kind,
        storage_key: input.storageKey,
        mime_type: input.mimeType,
        bytes: input.bytes,
        width: input.width,
        height: input.height,
        duration_ms: input.durationMs,
        aspect_ratio: input.aspectRatio,
        checksum: input.checksum,
        created_at: clock().toISOString(),
      }).select("*").single();
      if (result.error?.code === "23505") {
        const replay = await findAsset("checksum", input.checksum, input.workspaceId);
        if (replay) return replay;
      }
      const data = requireDatabaseData(result, "media_assets.create");
      return mapMediaAsset(expectRecord(data, "media asset"));
    },

    async linkRecipe(input) {
      const result = await database.from("media_asset_variants").insert({
        workspace_id: input.workspaceId,
        recipe_hash: input.recipeHash,
        media_asset_id: input.assetId,
        created_at: clock().toISOString(),
      });
      if (result.error?.code !== "23505") {
        requireDatabaseData(result, "media_asset_variants.link");
        return;
      }
      const existing = await database
        .from("media_asset_variants")
        .select("media_asset_id")
        .eq("workspace_id", input.workspaceId)
        .eq("recipe_hash", input.recipeHash)
        .maybeSingle();
      const data = requireDatabaseData(existing, "media_asset_variants.replay");
      const existingId = data === null
        ? null
        : nullableString(expectRecord(data, "media asset variant").media_asset_id);
      if (existingId !== input.assetId) {
        throw new Error("media recipe is already linked to a different asset");
      }
    },
  };
}

export function createPostgresPublicationMediaCompletion(
  database: DatabaseClient,
): PublicationMediaCompletion {
  return {
    async complete(input) {
      const result = await database.rpc("complete_publication_media_transform", {
        p_workspace_id: input.workspaceId,
        p_publication_id: input.publicationId,
        p_media_asset_id: input.mediaAssetId,
        p_recipe_hash: input.recipeHash,
        p_idempotency_key: input.idempotencyKey,
      });
      requireDatabaseData(result, "complete_publication_media_transform");
    },
  };
}

function mapWorkflow(
  row: Record<string, unknown>,
  destinations: readonly Record<string, unknown>[],
): Workflow {
  return {
    id: requiredString(row.id, "workflow.id") as WorkflowId,
    workspaceId: requiredString(row.workspace_id, "workflow.workspace_id") as WorkspaceId,
    name: requiredString(row.name, "workflow.name"),
    enabled: requiredBoolean(row.enabled, "workflow.enabled"),
    source: parseSourceBinding(row.source),
    destinations: destinations.map(mapDestination),
    schedule: parseSchedule(row.schedule),
    createdAt: requiredString(row.created_at, "workflow.created_at"),
    updatedAt: requiredString(row.updated_at, "workflow.updated_at"),
  };
}

function mapDestination(row: Record<string, unknown>): DestinationBinding {
  const provider = parseProvider(row.provider);
  const settings = parseDestinationSettings(row.settings);
  if (settings.provider !== provider) {
    throw new Error("workflow destination provider does not match settings");
  }
  return {
    connectedAccountId: requiredString(row.connected_account_id, "connected_account_id") as ConnectedAccountId,
    provider,
    settings,
  };
}

function mapPublication(row: Record<string, unknown>): Publication {
  return {
    id: requiredString(row.id, "publication.id") as PublicationId,
    workspaceId: requiredString(row.workspace_id, "publication.workspace_id") as WorkspaceId,
    workflowId: requiredString(row.workflow_id, "publication.workflow_id") as WorkflowId,
    connectedAccountId: requiredString(row.connected_account_id, "publication.connected_account_id") as ConnectedAccountId,
    sourceContentId: requiredString(row.source_content_id, "publication.source_content_id") as SourceContentId,
    state: enumValue(row.state, PUBLICATION_STATES, "publication.state"),
    providerPostId: nullableString(row.provider_post_id),
    scheduledFor: nullableString(row.scheduled_for),
    publishedAt: nullableString(row.published_at),
    attempts: requiredNumber(row.attempts, "publication.attempts"),
    lastError: parseErrorEnvelope(row.last_error),
    createdAt: requiredString(row.created_at, "publication.created_at"),
    updatedAt: requiredString(row.updated_at, "publication.updated_at"),
  };
}

function mapConnectedAccount(row: Record<string, unknown>): ConnectedAccount {
  return {
    id: requiredString(row.id, "connected_account.id") as ConnectedAccountId,
    workspaceId: requiredString(row.workspace_id, "connected_account.workspace_id") as WorkspaceId,
    provider: parseProvider(row.provider),
    externalId: requiredString(row.external_id, "connected_account.external_id"),
    handle: requiredString(row.handle, "connected_account.handle"),
    displayName: nullableString(row.display_name),
    avatarUrl: nullableString(row.avatar_url),
    scopes: stringArray(row.scopes, "connected_account.scopes"),
    status: enumValue(row.status, CONNECTION_STATUSES, "connected_account.status"),
    expiresAt: nullableString(row.expires_at),
    needsReauth: requiredBoolean(row.needs_reauth, "connected_account.needs_reauth"),
    lastVerifiedAt: nullableString(row.last_verified_at),
    createdAt: requiredString(row.created_at, "connected_account.created_at"),
  };
}

function mapSourceContent(row: Record<string, unknown>): SourceContent {
  const originKind = requiredString(row.origin_kind, "source_content.origin_kind");
  const origin = originKind === "upload"
    ? ({ kind: "upload" } as const)
    : {
        kind: "provider" as const,
        provider: parseProvider(row.origin_provider),
        externalPostId: requiredString(row.origin_external_id, "origin_external_id"),
        url: requiredString(row.origin_url, "origin_url"),
      };
  return {
    id: requiredString(row.id, "source_content.id") as SourceContentId,
    workspaceId: requiredString(row.workspace_id, "source_content.workspace_id") as WorkspaceId,
    origin,
    title: nullableString(row.title),
    caption: nullableString(row.caption),
    mediaKind: enumValue(row.media_kind, MEDIA_KINDS, "source_content.media_kind"),
    primaryAssetId: nullableString(row.primary_asset_id) as MediaAssetId | null,
    ingestedAt: requiredString(row.ingested_at, "source_content.ingested_at"),
    createdAt: requiredString(row.created_at, "source_content.created_at"),
  };
}

function mapMediaAsset(row: Record<string, unknown>): MediaAsset {
  const kind = enumValue(row.kind, ["image", "video"] as const, "media_asset.kind");
  return {
    id: requiredString(row.id, "media_asset.id") as MediaAssetId,
    workspaceId: requiredString(row.workspace_id, "media_asset.workspace_id") as WorkspaceId,
    sourceContentId: nullableString(row.source_content_id) as SourceContentId | null,
    kind,
    storageKey: requiredString(row.storage_key, "media_asset.storage_key"),
    mimeType: requiredString(row.mime_type, "media_asset.mime_type"),
    bytes: requiredNumber(row.bytes, "media_asset.bytes"),
    width: nullableNumber(row.width, "media_asset.width"),
    height: nullableNumber(row.height, "media_asset.height"),
    durationMs: nullableNumber(row.duration_ms, "media_asset.duration_ms"),
    aspectRatio: nullableEnumValue(row.aspect_ratio, ASPECT_RATIOS, "media_asset.aspect_ratio"),
    checksum: requiredString(row.checksum, "media_asset.checksum"),
    createdAt: requiredString(row.created_at, "media_asset.created_at"),
  };
}

function parseSourceBinding(value: unknown): SourceBinding {
  const row = expectRecord(value, "workflow.source");
  const kind = requiredString(row.kind, "workflow.source.kind");
  if (kind === "manual_upload") return { kind };
  if (kind === "connected_account") {
    return {
      kind,
      connectedAccountId: requiredString(row.connectedAccountId, "workflow.source.connectedAccountId") as ConnectedAccountId,
    };
  }
  throw new Error(`unknown workflow source kind: ${kind}`);
}

function parseSchedule(value: unknown): ScheduleRule {
  const row = expectRecord(value, "workflow.schedule");
  const kind = requiredString(row.kind, "workflow.schedule.kind");
  if (kind === "immediate") return { kind };
  if (kind === "at") {
    return {
      kind,
      runAt: requiredString(row.runAt, "workflow.schedule.runAt"),
      timezone: requiredString(row.timezone, "workflow.schedule.timezone"),
    };
  }
  if (kind === "recurring") {
    return {
      kind,
      cron: requiredString(row.cron, "workflow.schedule.cron"),
      timezone: requiredString(row.timezone, "workflow.schedule.timezone"),
      startAt: nullableString(row.startAt),
      endAt: nullableString(row.endAt),
    };
  }
  throw new Error(`unknown workflow schedule kind: ${kind}`);
}

function parseDestinationSettings(value: unknown): DestinationSettings {
  const row = expectRecord(value, "workflow destination settings");
  const provider = parseProvider(row.provider);
  const templateId = nullableString(row.templateId) as DestinationSettings["templateId"];
  if (provider === "instagram") {
    return {
      provider,
      publishAs: enumValue(row.publishAs, ["feed", "reel", "story"] as const, "instagram.publishAs"),
      firstComment: nullableString(row.firstComment),
      templateId,
    };
  }
  if (provider === "facebook") {
    return {
      provider,
      publishAs: enumValue(row.publishAs, ["feed", "reel"] as const, "facebook.publishAs"),
      pageId: requiredString(row.pageId, "facebook.pageId"),
      templateId,
    };
  }
  return {
    provider,
    privacyLevel: enumValue(
      row.privacyLevel,
      ["public_to_everyone", "mutual_follow_friends", "self_only"] as const,
      "tiktok.privacyLevel",
    ),
    allowComments: requiredBoolean(row.allowComments, "tiktok.allowComments"),
    allowDuet: requiredBoolean(row.allowDuet, "tiktok.allowDuet"),
    allowStitch: requiredBoolean(row.allowStitch, "tiktok.allowStitch"),
    templateId,
  };
}

function parseErrorEnvelope(value: unknown): ErrorEnvelope | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value) || typeof value.code !== "string" || typeof value.message !== "string") {
    return makeError("provider_error", "Stored provider error was malformed");
  }
  const retryable = typeof value.retryable === "boolean" ? value.retryable : false;
  const userMessage = typeof value.userMessage === "string" ? value.userMessage : value.message;
  const providerHint = typeof value.providerHint === "string" ? value.providerHint : null;
  const code = (ERROR_CODES as readonly string[]).includes(value.code)
    ? value.code as ErrorEnvelope["code"]
    : "provider_error";
  return makeError(code, value.message, {
    retryable,
    userMessage,
    providerHint,
  });
}

function parseProvider(value: unknown): ProviderId {
  return enumValue(value, PROVIDERS, "provider");
}

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  return value;
}

function expectArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${label} must be a string`);
  return value;
}

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error("nullable value must be a string");
  return value;
}

function requiredBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} must be a boolean`);
  return value;
}

function requiredNumber(value: unknown, label: string): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) throw new Error(`${label} must be a number`);
  return parsed;
}

function nullableNumber(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  return requiredNumber(value, label);
}

function stringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${label} must be a string array`);
  }
  return value;
}

function enumValue<const T extends readonly string[]>(
  value: unknown,
  choices: T,
  label: string,
): T[number] {
  if (typeof value !== "string" || !choices.includes(value)) {
    throw new Error(`${label} has an unsupported value`);
  }
  return value as T[number];
}

function nullableEnumValue<const T extends readonly string[]>(
  value: unknown,
  choices: T,
  label: string,
): T[number] | null {
  if (value === null || value === undefined) return null;
  return enumValue(value, choices, label);
}

const PROVIDERS = ["instagram", "facebook", "tiktok"] as const satisfies readonly ProviderId[];
const MEDIA_KINDS = ["image", "video", "carousel", "text"] as const satisfies readonly MediaKind[];
const ASPECT_RATIOS = ["1:1", "4:5", "9:16", "16:9"] as const satisfies readonly AspectRatio[];
const CONNECTION_STATUSES = ["active", "needs_reauth", "revoked", "expired"] as const satisfies readonly ConnectionStatus[];
const PUBLICATION_STATES = [
  "pending",
  "uploading",
  "processing",
  "scheduled",
  "published",
  "failed",
  "cancelled",
] as const satisfies readonly PublicationState[];
const ERROR_CODES = [
  "unauthorized",
  "forbidden",
  "not_found",
  "validation_failed",
  "conflict",
  "rate_limited",
  "provider_error",
  "connection_needs_reauth",
  "publish_disabled",
  "publish_not_allowlisted",
  "quota_exceeded",
  "internal_error",
  "not_implemented",
] as const satisfies readonly ErrorEnvelope["code"][];
