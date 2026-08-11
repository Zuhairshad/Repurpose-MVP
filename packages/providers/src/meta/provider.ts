import { PROVIDER_CAPABILITIES, makeError } from "@repurpose/contracts";
import type {
  ConnectedAccount,
  ConnectedAccountId,
  ErrorEnvelope,
  ProviderId,
  UserId,
  WorkspaceId,
} from "@repurpose/contracts";
import type { TokenVault, VaultRef } from "@repurpose/token-vault";
import type { HttpClient } from "@repurpose/config";
import { assertCanPublish, type PublishMode } from "@repurpose/config";

import { createPkcePair } from "../core/pkce";
import { newOAuthStateId, type OAuthStore } from "../core/oauth-state";
import { webhookDedupeKey } from "../core/webhook";
import type {
  Provider,
  ProviderCredentialRef,
  AuthorizationStartInput,
  AuthorizationStartResult,
  AuthorizationCallbackInput,
  DiscoveredIdentity,
  PublicationInitInput,
  PublicationInitResult,
  PublicationPublishInput,
  PublicationPublishResult,
  PublicationStatusResult,
  SourceListPage,
  SourceListQuery,
  FetchedSourceAsset,
  WebhookEventInput,
  WebhookEventResult,
} from "../core/types";
import { createMetaHttp, normalizeMetaError } from "./http";
import {
  createImageContainer,
  createReelContainer,
  createStoryContainer,
  createVideoFeedContainer,
  getContainerStatus,
  publishContainer,
  postFirstComment as postFirstCommentApi,
  type MetaContainer,
} from "./publisher";
import { fetchMediaDetail, listUserMedia } from "./source";
import { parseMetaPayload, verifyMetaSignature } from "./webhooks";
import { META_DEFAULT_SCOPES, type MetaAppConfig, type MetaScope } from "./config";
import {
  buildAuthorizeUrl,
  exchangeCodeForAccessToken,
  exchangeToLongLivedToken,
  revokePermissions,
} from "./oauth";
import {
  fetchGrantedPermissions,
  fetchMe,
  fetchPagesWithInstagram,
} from "./discovery";

/**
 * Facebook/Instagram provider adapter (Facebook Login for Business).
 *
 * One factory covers both `provider: "instagram"` and `provider: "facebook"`.
 * `discoverIdentities` differs:
 *   - facebook: every Page the user manages
 *   - instagram: every Page that has an `instagram_business_account`
 *
 * CP1 scope = OAuth surface only: start / complete / describeGrantedScopes /
 * discoverIdentities / verifyConnection / revoke. Publication + source +
 * webhook methods throw `not_implemented` until CP2 wires the real Graph API
 * publishing flow.
 */
export interface CreateMetaProviderConfig {
  provider: Extract<ProviderId, "instagram" | "facebook">;
  app: MetaAppConfig;
  store: OAuthStore;
  vault: TokenVault;
  scopes?: readonly MetaScope[];
  http?: HttpClient;
  /** Injectable for tests / fake time. */
  now?: () => Date;
  /** OAuth transaction TTL. Default 10 minutes. */
  stateTtlSeconds?: number;
  /** Sleep between container status polls (ms). Default 2000. Tests inject 0. */
  containerPollIntervalMs?: number;
  /** Max container-status polls before returning `processing`. Default 15. */
  containerPollMaxAttempts?: number;
  /**
   * Publish-mode gate. Wire the real `assertCanPublish` from `@repurpose/config`;
   * tests can inject a no-op. If omitted, defaults to the real one — every
   * publish call is gated by `PUBLISH_MODE` / `SANDBOX_ALLOWLIST_HANDLES`.
   */
  assertCanPublish?: (target: { provider: ProviderId; handle: string }) => void;
}

export interface MetaCredentialAugmentations {
  metaUserId: string;
  longLivedToken: string;
}

export function createMetaProvider(cfg: CreateMetaProviderConfig): Provider {
  const provider = cfg.provider;
  const http = createMetaHttp({ fetch: cfg.http });
  const now = cfg.now ?? (() => new Date());
  const stateTtlSeconds = cfg.stateTtlSeconds ?? 600;
  const scopes = cfg.scopes ?? META_DEFAULT_SCOPES;
  const pollIntervalMs = cfg.containerPollIntervalMs ?? 2000;
  const pollMaxAttempts = cfg.containerPollMaxAttempts ?? 15;
  const publishGate = cfg.assertCanPublish ?? assertCanPublish;

  function envelopeFrom(err: unknown): ErrorEnvelope {
    return normalizeMetaError(err, provider);
  }

  async function sleep(ms: number): Promise<void> {
    if (ms <= 0) return;
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  return {
    id: provider,

    describeCapabilities() {
      return PROVIDER_CAPABILITIES[provider];
    },

    async startAuthorization(input: AuthorizationStartInput): Promise<AuthorizationStartResult> {
      const { verifier, challenge } = createPkcePair();
      const state = newOAuthStateId();
      const expiresAt = new Date(now().getTime() + stateTtlSeconds * 1000);

      await cfg.store.put({
        state,
        workspaceId: input.workspaceId,
        userId: input.userId,
        provider,
        codeVerifier: verifier,
        redirectUri: input.redirectUri,
        expiresAt: expiresAt.toISOString(),
      });

      const authorizeUrl = buildAuthorizeUrl({
        app: cfg.app,
        scopes,
        state,
        codeChallenge: challenge,
      });
      return { authorizeUrl, state };
    },

    async completeAuthorization(
      input: AuthorizationCallbackInput,
    ): Promise<ProviderCredentialRef> {
      const tx = await cfg.store.consume(input.state);

      // Bind check: the session identity that hit /callback MUST match the
      // one that initiated /start. Prevents cross-user linking via a stolen
      // state param.
      if (
        tx.workspaceId !== (input.workspaceId as WorkspaceId) ||
        tx.userId !== (input.userId as UserId) ||
        tx.provider !== provider
      ) {
        throw asError(
          makeError("forbidden", "oauth state does not belong to this session", {
            userMessage: "This connection request cannot be completed. Please try again.",
          }),
        );
      }

      try {
        const shortLived = await exchangeCodeForAccessToken({
          http,
          app: cfg.app,
          code: input.code,
          codeVerifier: tx.codeVerifier,
        });
        const longLived = await exchangeToLongLivedToken({
          http,
          app: cfg.app,
          shortLivedToken: shortLived.access_token,
        });
        const me = await fetchMe(http, longLived.access_token);
        const granted = await fetchGrantedPermissions(http, longLived.access_token);

        const sealed = await cfg.vault.put(longLived.access_token, {
          workspaceId: tx.workspaceId,
          hint: `meta:${provider}:${me.id}`,
        });

        const expiresAt = longLived.expires_in
          ? new Date(now().getTime() + longLived.expires_in * 1000).toISOString()
          : null;

        return {
          vaultRef: sealed.ref as VaultRef,
          externalId: me.id,
          handle: me.name ?? me.id,
          displayName: me.name,
          avatarUrl: null,
          grantedScopes: granted,
          expiresAt,
        };
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async describeGrantedScopes(credential): Promise<readonly string[]> {
      if (credential.grantedScopes.length > 0) return credential.grantedScopes;
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        return await fetchGrantedPermissions(http, token);
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async discoverIdentities(credential): Promise<readonly DiscoveredIdentity[]> {
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        const pages = await fetchPagesWithInstagram(http, token);

        if (provider === "facebook") {
          return pages.map((p) => ({
            externalId: p.id,
            handle: p.name,
            displayName: p.name,
            avatarUrl: null,
            role: (p.tasks ?? []).includes("MANAGE") ? "MANAGE" : (p.tasks ?? []).join(",") || null,
          }));
        }

        // instagram: only pages with an ig_business_account are useful
        return pages
          .filter((p): p is typeof p & { instagram_business_account: { id: string } } =>
            Boolean(p.instagram_business_account?.id),
          )
          .map((p) => ({
            externalId: p.instagram_business_account.id,
            handle: p.name,
            displayName: p.name,
            avatarUrl: null,
            role: "IG_BUSINESS_LINK",
          }));
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async verifyConnection(_account: ConnectedAccount, credential: ProviderCredentialRef) {
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        await fetchMe(http, token);
        return { ok: true as const };
      } catch (err) {
        return { ok: false as const, error: envelopeFrom(err) };
      }
    },

    async revoke(credential: ProviderCredentialRef): Promise<void> {
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        await revokePermissions({
          http,
          metaUserId: credential.externalId,
          accessToken: token,
        });
      } finally {
        await cfg.vault.revoke(credential.vaultRef);
      }
    },

    async listSourceContent(credential, query: SourceListQuery): Promise<SourceListPage> {
      if (provider === "facebook") {
        // Facebook Page source ingestion arrives with CP5.
        throw asError(notImplemented("listSourceContent[facebook]"));
      }
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        const page = await listUserMedia({
          http,
          igUserId: credential.externalId,
          accessToken: token,
          after: query.cursor,
          limit: query.limit,
        });
        return {
          items: [],
          nextCursor: page.paging?.cursors?.after ?? null,
        };
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async fetchSourceAsset(credential, externalPostId): Promise<FetchedSourceAsset> {
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        const detail = await fetchMediaDetail({
          http,
          mediaId: externalPostId,
          accessToken: token,
        });
        if (!detail.media_url) {
          throw asError(
            makeError("not_found", `${provider} media has no media_url`, {
              userMessage: "This source item does not expose a downloadable URL.",
            }),
          );
        }
        return {
          descriptor: {
            url: detail.media_url,
            // Meta signs media URLs with short (~minutes) TTL. We don't know
            // the exact expiry — mark ~5min as a safe worker-side cap.
            expiresAt: new Date(now().getTime() + 5 * 60_000).toISOString(),
            contentType:
              detail.media_type === "VIDEO" ? "video/mp4" : "image/jpeg",
            bytes: null,
          },
        };
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async validateDestination(destination): Promise<void> {
      const cap = PROVIDER_CAPABILITIES[provider];
      if (destination.provider !== provider) {
        throw asError(
          makeError(
            "validation_failed",
            `destination provider ${destination.provider} does not match adapter ${provider}`,
          ),
        );
      }
      if (provider === "instagram") {
        const d = destination as { provider: "instagram"; publishAs: string };
        if (d.publishAs === "story" && !cap.supportsStories) {
          throw asError(makeError("validation_failed", "stories not supported"));
        }
        if (d.publishAs === "reel" && !cap.supportsReels) {
          throw asError(makeError("validation_failed", "reels not supported"));
        }
      }
    },

    async initializePublication(input: PublicationInitInput): Promise<PublicationInitResult> {
      if (provider === "facebook") {
        // FB Reels via video_reels start-phase arrives with CP5.
        throw asError(notImplemented("initializePublication[facebook]"));
      }
      publishGate({ provider, handle: input.credential.handle });
      if (!input.assetUrl) {
        throw asError(
          makeError("validation_failed", "Meta requires assetUrl for initializePublication"),
        );
      }
      try {
        const token = await cfg.vault.get(input.credential.vaultRef);
        const dest = input.destination as {
          provider: "instagram";
          publishAs: "reel" | "feed" | "story";
        };
        const caption = input.caption ?? undefined;
        let container: MetaContainer;
        if (dest.publishAs === "reel") {
          container = await createReelContainer({
            http,
            igUserId: input.credential.externalId,
            accessToken: token,
            videoUrl: input.assetUrl,
            caption,
            shareToFeed: true,
          });
        } else if (dest.publishAs === "feed") {
          container = input.primaryAsset?.kind === "video"
            ? await createVideoFeedContainer({
                http,
                igUserId: input.credential.externalId,
                accessToken: token,
                videoUrl: input.assetUrl,
                caption,
              })
            : await createImageContainer({
                http,
                igUserId: input.credential.externalId,
                accessToken: token,
                imageUrl: input.assetUrl,
                caption,
              });
        } else {
          // story
          const isVideo = input.primaryAsset?.kind === "video";
          container = await createStoryContainer({
            http,
            igUserId: input.credential.externalId,
            accessToken: token,
            videoUrl: isVideo ? input.assetUrl : undefined,
            imageUrl: isVideo ? undefined : input.assetUrl,
          });
        }
        return { containerId: container.id, requiresUpload: false };
      } catch (err) {
        throw asError(envelopeFrom(err));
      }
    },

    async publish(input: PublicationPublishInput): Promise<PublicationPublishResult> {
      if (provider === "facebook") {
        throw asError(notImplemented("publish[facebook]"));
      }
      publishGate({ provider, handle: input.credential.handle });
      try {
        const token = await cfg.vault.get(input.credential.vaultRef);
        // Poll container status until FINISHED (or bounded).
        for (let attempt = 0; attempt < pollMaxAttempts; attempt++) {
          const status = await getContainerStatus({
            http,
            containerId: input.containerId,
            accessToken: token,
          });
          if (status.status_code === "FINISHED") break;
          if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
            throw asError(
              makeError("provider_error", `container ${status.status_code}: ${status.status ?? ""}`, {
                retryable: false,
              }),
            );
          }
          if (attempt === pollMaxAttempts - 1) {
            return { providerPostId: null, state: "processing" };
          }
          await sleep(pollIntervalMs);
        }
        const published = await publishContainer({
          http,
          igUserId: input.credential.externalId,
          containerId: input.containerId,
          accessToken: token,
        });

        // Optional first comment.
        const dest = input.destination as {
          provider: "instagram";
          firstComment: string | null;
        };
        if (dest.firstComment) {
          await postFirstCommentApi({
            http,
            mediaId: published.id,
            message: dest.firstComment,
            accessToken: token,
          }).catch(() => {
            // First-comment failure must not fail the publish — the post is
            // already live. Log path handled by worker.
          });
        }
        return { providerPostId: published.id, state: "published" };
      } catch (err) {
        if ((err as Error & { envelope?: { code?: string } }).envelope) throw err;
        throw asError(envelopeFrom(err));
      }
    },

    async getPublicationStatus(credential, containerOrPostId): Promise<PublicationStatusResult> {
      try {
        const token = await cfg.vault.get(credential.vaultRef);
        const status = await getContainerStatus({
          http,
          containerId: containerOrPostId,
          accessToken: token,
        });
        if (status.status_code === "FINISHED" || status.status_code === "PUBLISHED") {
          return { providerPostId: status.id, state: "published", error: null };
        }
        if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
          return {
            providerPostId: null,
            state: "failed",
            error: makeError("provider_error", `container ${status.status_code}`),
          };
        }
        return { providerPostId: null, state: "processing", error: null };
      } catch (err) {
        return {
          providerPostId: null,
          state: "failed",
          error: envelopeFrom(err),
        };
      }
    },

    async handleWebhookEvent(input: WebhookEventInput): Promise<WebhookEventResult> {
      // Route handler is responsible for signature verification via
      // `verifyMetaSignature` before calling us — this method parses the
      // payload and produces a dedupe key + affected accounts.
      const payload = parseMetaPayload(input.rawBody);
      const deliveryId = input.headers["x-hub-delivery-id"] ?? input.headers["x-delivery-id"] ?? null;
      const dedupeKey = webhookDedupeKey({
        provider,
        deliveryId,
        rawBody: input.rawBody,
      });
      const affected: ConnectedAccountId[] = [];
      if (payload) {
        for (const entry of payload.entry) {
          if (entry.id) affected.push(entry.id as ConnectedAccountId);
        }
      }
      return { dedupeKey, affectedAccountIds: affected };
    },
  };

  function notImplemented(op: string): ErrorEnvelope {
    return makeError("not_implemented", `${provider}.${op} not yet implemented`, {
      userMessage: "This provider action is not available yet.",
    });
  }
}

function asError(envelope: ErrorEnvelope): Error & { envelope: ErrorEnvelope } {
  const err = new Error(envelope.message) as Error & { envelope: ErrorEnvelope };
  err.envelope = envelope;
  return err;
}
