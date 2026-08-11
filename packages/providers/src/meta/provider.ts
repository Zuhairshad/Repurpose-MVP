import { PROVIDER_CAPABILITIES, makeError } from "@repurpose/contracts";
import type {
  ConnectedAccount,
  ErrorEnvelope,
  ProviderId,
  SourceContent,
  SourceContentId,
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
import {
  finishFacebookReel,
  getFacebookVideoStatus,
  initializeFacebookReel,
  publishFacebookFeedPost,
  publishFacebookFeedVideo,
} from "./facebook.publisher";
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
 * Credentials contain the sealed Meta user token. Facebook Page tokens are
 * selected from `/me/accounts` for the exact destination Page and live only
 * for the duration of a provider operation.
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
        const sinceMs = query.since === null ? null : Date.parse(query.since);
        if (sinceMs !== null && !Number.isFinite(sinceMs)) {
          throw asError(makeError("validation_failed", "invalid source-list since timestamp"));
        }
        const ingestedAt = now().toISOString();
        const items = page.data.flatMap((item): SourceContent[] => {
          if (!item.permalink) return [];
          const createdMs = item.timestamp ? Date.parse(item.timestamp) : Number.NaN;
          if (sinceMs !== null && Number.isFinite(createdMs) && createdMs < sinceMs) return [];
          return [{
            id: `${provider}:${credential.externalId}:${item.id}` as SourceContentId,
            workspaceId: query.workspaceId,
            origin: {
              kind: "provider",
              provider,
              externalPostId: item.id,
              url: item.permalink,
            },
            title: null,
            caption: item.caption ?? null,
            mediaKind:
              item.media_type === "IMAGE"
                ? "image"
                : item.media_type === "VIDEO"
                  ? "video"
                  : "carousel",
            primaryAssetId: null,
            ingestedAt,
            createdAt: Number.isFinite(createdMs)
              ? new Date(createdMs).toISOString()
              : ingestedAt,
          }];
        });
        return {
          items,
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
      } else {
        const d = destination as { provider: "facebook"; publishAs?: string; pageId?: string };
        if (d.publishAs !== "feed" && d.publishAs !== "reel") {
          throw asError(makeError("validation_failed", "unsupported Facebook publish target"));
        }
        if (!d.pageId?.trim()) {
          throw asError(makeError("validation_failed", "Facebook destination requires pageId"));
        }
      }
    },

    async initializePublication(input: PublicationInitInput): Promise<PublicationInitResult> {
      if (provider === "facebook") {
        publishGate({ provider, handle: input.credential.handle });
        const destination = facebookDestination(input.destination);
        validateFacebookInput(input, destination);
        try {
          const pageAccessToken = await resolveFacebookPageAccessToken(
            input.credential,
            destination.pageId,
          );
          const description = input.caption ?? undefined;
          if (destination.publishAs === "reel") {
            const reel = await initializeFacebookReel({
              http,
              pageId: destination.pageId,
              pageAccessToken,
              videoUrl: requiredAssetUrl(input, "Facebook Reel"),
            });
            return {
              containerId: encodeFacebookContainer({
                kind: "reel",
                pageId: destination.pageId,
                resourceId: reel.videoId,
              }),
              requiresUpload: false,
            };
          }
          if (input.primaryAsset?.kind === "video") {
            const video = await publishFacebookFeedVideo({
              http,
              pageId: destination.pageId,
              pageAccessToken,
              videoUrl: requiredAssetUrl(input, "Facebook feed video"),
              description,
            });
            return {
              containerId: encodeFacebookContainer({
                kind: "video",
                pageId: destination.pageId,
                resourceId: video.id,
              }),
              requiresUpload: false,
            };
          }
          const post = await publishFacebookFeedPost({
            http,
            pageId: destination.pageId,
            pageAccessToken,
            message: description,
            link: input.assetUrl ?? undefined,
          });
          return {
            containerId: encodeFacebookContainer({
              kind: "post",
              pageId: destination.pageId,
              resourceId: post.id,
            }),
            requiresUpload: false,
          };
        } catch (err) {
          if (hasEnvelope(err)) throw err;
          throw asError(envelopeFrom(err));
        }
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
        publishGate({ provider, handle: input.credential.handle });
        const destination = facebookDestination(input.destination);
        const container = decodeFacebookContainer(input.containerId);
        if (container.pageId !== destination.pageId) {
          throw asError(
            makeError("validation_failed", "Facebook container Page does not match destination"),
          );
        }
        if (destination.publishAs === "reel" && container.kind !== "reel") {
          throw asError(makeError("validation_failed", "Facebook Reel container kind mismatch"));
        }
        if (destination.publishAs === "feed" && container.kind === "reel") {
          throw asError(makeError("validation_failed", "Facebook feed container kind mismatch"));
        }
        if (container.kind === "post") {
          return { providerPostId: container.resourceId, state: "published" };
        }
        if (container.kind === "video") {
          // /{page-id}/videos already accepted and started publishing the
          // hosted video during initialization. Reconciliation observes its
          // processing state without issuing a duplicate POST.
          return { providerPostId: null, state: "processing" };
        }
        try {
          const pageAccessToken = await resolveFacebookPageAccessToken(
            input.credential,
            destination.pageId,
          );
          await finishFacebookReel({
            http,
            pageId: destination.pageId,
            pageAccessToken,
            videoId: container.resourceId,
            description: input.caption ?? undefined,
          });
          // Meta's finish response means assembly/encoding has started, not
          // that the Reel is visible. Reconciliation checks the video status.
          return { providerPostId: null, state: "processing" };
        } catch (err) {
          if (hasEnvelope(err)) throw err;
          throw asError(envelopeFrom(err));
        }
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
              makeError("provider_error", `container ${status.status_code}`, {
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
      if (provider === "facebook") {
        let container: FacebookContainerRef;
        try {
          container = decodeFacebookContainer(containerOrPostId);
        } catch (err) {
          return {
            providerPostId: null,
            state: "failed",
            error: makeError(
              "validation_failed",
              err instanceof Error ? err.message : "invalid Facebook publication container",
            ),
          };
        }
        if (container.kind === "post") {
          return { providerPostId: container.resourceId, state: "published", error: null };
        }
        try {
          const pageAccessToken = await resolveFacebookPageAccessToken(
            credential,
            container.pageId,
          );
          const status = await getFacebookVideoStatus({
            http,
            videoId: container.resourceId,
            pageAccessToken,
          });
          const phases = [
            status.status?.uploading_phase?.status,
            status.status?.processing_phase?.status,
            status.status?.publishing_phase?.status,
          ].map((value) => value?.toLowerCase());
          const videoStatus = status.status?.video_status?.toLowerCase();
          if (
            videoStatus === "error" ||
            videoStatus === "failed" ||
            phases.includes("error") ||
            phases.includes("failed")
          ) {
            return {
              providerPostId: null,
              state: "failed",
              error: makeError("provider_error", "Facebook video processing failed"),
            };
          }
          if (
            videoStatus === "ready" ||
            videoStatus === "published" ||
            status.status?.publishing_phase?.status?.toLowerCase() === "complete"
          ) {
            return {
              providerPostId: container.resourceId,
              state: "published",
              error: null,
            };
          }
          return { providerPostId: null, state: "processing", error: null };
        } catch (err) {
          return {
            providerPostId: null,
            state: "failed",
            error: hasEnvelope(err) ? err.envelope : envelopeFrom(err),
          };
        }
      }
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
      const affectedExternalIds: string[] = [];
      if (payload) {
        for (const entry of payload.entry) {
          if (entry.id) affectedExternalIds.push(entry.id);
        }
      }
      return { dedupeKey, affectedAccountIds: [], affectedExternalIds };
    },
  };

  function notImplemented(op: string): ErrorEnvelope {
    return makeError("not_implemented", `${provider}.${op} not yet implemented`, {
      userMessage: "This provider action is not available yet.",
    });
  }

  async function resolveFacebookPageAccessToken(
    credential: ProviderCredentialRef,
    pageId: string,
  ): Promise<string> {
    const userAccessToken = await cfg.vault.get(credential.vaultRef);
    const pages = await fetchPagesWithInstagram(http, userAccessToken);
    const page = pages.find((candidate) => candidate.id === pageId);
    if (!page?.access_token) {
      throw asError(
        makeError("forbidden", "Facebook Page is not managed by the connected identity", {
          userMessage: "Reconnect Facebook with access to the selected Page.",
          fields: { pageId: "Select a Page managed by this Facebook connection." },
        }),
      );
    }
    return page.access_token;
  }
}

interface FacebookContainerRef {
  kind: "reel" | "video" | "post";
  pageId: string;
  resourceId: string;
}

function facebookDestination(destination: PublicationInitInput["destination"]): {
  provider: "facebook";
  publishAs: "feed" | "reel";
  pageId: string;
} {
  if (
    destination.provider !== "facebook" ||
    (destination.publishAs !== "feed" && destination.publishAs !== "reel") ||
    typeof destination.pageId !== "string" ||
    !destination.pageId.trim()
  ) {
    throw asError(makeError("validation_failed", "invalid Facebook destination"));
  }
  return destination;
}

function validateFacebookInput(
  input: PublicationInitInput,
  destination: ReturnType<typeof facebookDestination>,
): void {
  if (destination.publishAs === "reel") {
    if (input.primaryAsset?.kind !== "video" || !input.assetUrl) {
      throw asError(
        makeError("validation_failed", "Facebook Reels require a hosted video asset"),
      );
    }
    return;
  }
  if (input.primaryAsset?.kind === "video" && !input.assetUrl) {
    throw asError(
      makeError("validation_failed", "Facebook feed videos require a hosted video asset"),
    );
  }
  if (!input.caption?.trim() && !input.assetUrl) {
    throw asError(
      makeError("validation_failed", "Facebook feed posts require text or a hosted asset"),
    );
  }
}

function requiredAssetUrl(input: PublicationInitInput, target: string): string {
  if (!input.assetUrl) {
    throw asError(makeError("validation_failed", `${target} requires a hosted media asset`));
  }
  return input.assetUrl;
}

function encodeFacebookContainer(input: FacebookContainerRef): string {
  return [
    "facebook",
    input.kind,
    encodeURIComponent(input.pageId),
    encodeURIComponent(input.resourceId),
  ].join(":");
}

function decodeFacebookContainer(value: string): FacebookContainerRef {
  const [provider, kind, encodedPageId, encodedResourceId, ...extra] = value.split(":");
  if (
    provider !== "facebook" ||
    (kind !== "reel" && kind !== "video" && kind !== "post") ||
    !encodedPageId ||
    !encodedResourceId ||
    extra.length > 0
  ) {
    throw asError(makeError("validation_failed", "invalid Facebook publication container"));
  }
  try {
    return {
      kind,
      pageId: decodeURIComponent(encodedPageId),
      resourceId: decodeURIComponent(encodedResourceId),
    };
  } catch {
    throw asError(makeError("validation_failed", "invalid Facebook publication container"));
  }
}

function hasEnvelope(err: unknown): err is Error & { envelope: ErrorEnvelope } {
  if (!err || typeof err !== "object") return false;
  const envelope = Reflect.get(err, "envelope");
  return Boolean(envelope && typeof envelope === "object");
}

function asError(envelope: ErrorEnvelope): Error & { envelope: ErrorEnvelope } {
  const err = new Error(envelope.message) as Error & { envelope: ErrorEnvelope };
  err.envelope = envelope;
  return err;
}
