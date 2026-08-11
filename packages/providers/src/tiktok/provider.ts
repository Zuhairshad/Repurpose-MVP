import { randomBytes } from "node:crypto";
import { assertCanPublish } from "@repurpose/config";
import type { HttpClient } from "@repurpose/config";
import {
  PROVIDER_CAPABILITIES,
  makeError,
  type ConnectedAccount,
  type ErrorEnvelope,
  type ProviderId,
  type SourceContent,
  type SourceContentId,
  type TikTokDestinationSettings,
} from "@repurpose/contracts";
import type { TokenVault } from "@repurpose/token-vault";

import { newOAuthStateId, type OAuthStore } from "../core/oauth-state";
import { webhookDedupeKey } from "../core/webhook";
import type {
  AuthorizationCallbackInput,
  AuthorizationStartInput,
  AuthorizationStartResult,
  DiscoveredIdentity,
  FetchedSourceAsset,
  Provider,
  ProviderCredentialRef,
  PublicationInitInput,
  PublicationInitResult,
  PublicationPublishInput,
  PublicationPublishResult,
  PublicationStatusResult,
  SourceListPage,
  SourceListQuery,
  WebhookEventInput,
  WebhookEventResult,
} from "../core/types";
import type { TikTokAppConfig, TikTokPostSafety, TikTokScope } from "./config";
import { TIKTOK_DEFAULT_SCOPES } from "./config";
import { queryTikTokCreatorInfo } from "./creator-info";
import { createTikTokHttp, normalizeTikTokError } from "./http";
import { fetchTikTokUser } from "./identity";
import {
  buildTikTokAuthorizeUrl,
  exchangeTikTokCode,
  freshTikTokToken,
  parseTikTokToken,
  revokeTikTokToken,
  serializeTikTokToken,
} from "./oauth";
import { fetchTikTokPublishStatus, initializeTikTokDirectPost } from "./publisher";
import { listTikTokVideos } from "./source";
import { parseTikTokWebhook, verifyTikTokSignature } from "./webhooks";

export interface CreateTikTokProviderConfig {
  app: TikTokAppConfig;
  store: OAuthStore;
  vault: TokenVault;
  scopes?: readonly TikTokScope[];
  http?: HttpClient;
  now?: () => Date;
  stateTtlSeconds?: number;
  /** TikTok app audit status. Defaults false so non-private posts fail closed. */
  audited?: boolean;
  /** Ownership-verified TikTok PULL_FROM_URL prefixes. Defaults empty. */
  verifiedMediaUrlPrefixes?: readonly string[];
  /** Required user-selected Direct Post disclosures. No production default. */
  resolvePostSafety?: (input: PublicationInitInput) => Promise<TikTokPostSafety>;
  assertCanPublish?: (target: { provider: ProviderId; handle: string }) => void;
  webhookMaxSkewSeconds?: number;
}

export function createTikTokProvider(cfg: CreateTikTokProviderConfig): Provider {
  const provider = "tiktok" as const;
  const http = createTikTokHttp({ fetch: cfg.http });
  const now = cfg.now ?? (() => new Date());
  const scopes = cfg.scopes ?? TIKTOK_DEFAULT_SCOPES;
  const stateTtlSeconds = cfg.stateTtlSeconds ?? 600;
  const publishGate = cfg.assertCanPublish ?? assertCanPublish;
  const audited = cfg.audited ?? false;
  const verifiedMediaUrlPrefixes = cfg.verifiedMediaUrlPrefixes ?? [];

  async function token(credential: ProviderCredentialRef) {
    return freshTikTokToken({
      vault: cfg.vault,
      vaultRef: credential.vaultRef,
      http,
      app: cfg.app,
      now,
    });
  }

  return {
    id: provider,

    describeCapabilities() {
      return PROVIDER_CAPABILITIES.tiktok;
    },

    async startAuthorization(input: AuthorizationStartInput): Promise<AuthorizationStartResult> {
      if (input.redirectUri !== cfg.app.redirectUri) {
        throw asError(makeError("validation_failed", "TikTok redirect URI must match app config"));
      }
      const state = newOAuthStateId();
      // TikTok's current confidential web flow does not accept PKCE
      // parameters. The shared transaction schema still requires a
      // `codeVerifier`, so we store a high-entropy random string that is
      // never sent to TikTok — it exists only to keep the row shape uniform
      // across providers. Do not treat this as a security control here.
      const codeVerifier = randomBytes(32).toString("base64url");
      await cfg.store.put({
        state,
        workspaceId: input.workspaceId,
        userId: input.userId,
        provider,
        codeVerifier,
        redirectUri: input.redirectUri,
        expiresAt: new Date(now().getTime() + stateTtlSeconds * 1_000).toISOString(),
      });
      return {
        authorizeUrl: buildTikTokAuthorizeUrl({ app: cfg.app, scopes, state }),
        state,
      };
    },

    async completeAuthorization(
      input: AuthorizationCallbackInput,
    ): Promise<ProviderCredentialRef> {
      const transaction = await cfg.store.consume(input.state);
      if (
        transaction.workspaceId !== input.workspaceId ||
        transaction.userId !== input.userId ||
        transaction.provider !== provider ||
        transaction.redirectUri !== input.redirectUri ||
        input.redirectUri !== cfg.app.redirectUri
      ) {
        throw asError(
          makeError("forbidden", "TikTok OAuth state does not belong to this session", {
            userMessage: "This connection request cannot be completed. Please try again.",
          }),
        );
      }
      try {
        const envelope = await exchangeTikTokCode({
          http,
          app: cfg.app,
          code: input.code,
          now: now(),
        });
        const user = await fetchTikTokUser(http, envelope.accessToken);
        if (user.openId !== envelope.openId) {
          throw new Error("TikTok token identity did not match user info");
        }
        const stored = await cfg.vault.put(serializeTikTokToken(envelope), {
          workspaceId: transaction.workspaceId,
          hint: `tiktok:${user.openId}`,
        });
        return {
          vaultRef: stored.ref,
          externalId: user.openId,
          handle: user.displayName ?? user.openId,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          grantedScopes: envelope.scopes,
          expiresAt: envelope.accessTokenExpiresAt,
        };
      } catch (err) {
        if (hasEnvelope(err)) throw err;
        throw asError(normalizeTikTokError(err));
      }
    },

    async describeGrantedScopes(credential): Promise<readonly string[]> {
      if (credential.grantedScopes.length > 0) return credential.grantedScopes;
      try {
        return (await token(credential)).scopes;
      } catch (err) {
        throw asError(normalizeTikTokError(err));
      }
    },

    async discoverIdentities(credential): Promise<readonly DiscoveredIdentity[]> {
      try {
        const current = await token(credential);
        const user = await fetchTikTokUser(http, current.accessToken);
        return [
          {
            externalId: user.openId,
            handle: user.displayName ?? user.openId,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            role: "OWNER",
          },
        ];
      } catch (err) {
        throw asError(normalizeTikTokError(err));
      }
    },

    async verifyConnection(account: ConnectedAccount, credential: ProviderCredentialRef) {
      try {
        const current = await token(credential);
        const user = await fetchTikTokUser(http, current.accessToken);
        if (user.openId !== account.externalId || user.openId !== credential.externalId) {
          return {
            ok: false as const,
            error: makeError("conflict", "TikTok connection resolved to a different identity", {
              userMessage: "Reconnect the intended TikTok account.",
            }),
          };
        }
        return { ok: true as const };
      } catch (err) {
        return { ok: false as const, error: normalizeTikTokError(err) };
      }
    },

    async revoke(credential): Promise<void> {
      try {
        const current = parseTikTokToken(await cfg.vault.get(credential.vaultRef));
        await revokeTikTokToken({
          http,
          app: cfg.app,
          accessToken: current.accessToken,
        });
      } finally {
        await cfg.vault.revoke(credential.vaultRef);
      }
    },

    async listSourceContent(
      credential: ProviderCredentialRef,
      query: SourceListQuery,
    ): Promise<SourceListPage> {
      try {
        const current = await token(credential);
        const page = await listTikTokVideos({
          http,
          accessToken: current.accessToken,
          cursor: query.cursor,
          limit: query.limit,
        });
        const sinceMs = query.since === null ? null : Date.parse(query.since);
        if (sinceMs !== null && !Number.isFinite(sinceMs)) {
          throw asError(makeError("validation_failed", "invalid source-list since timestamp"));
        }
        const ingestedAt = now().toISOString();
        const items = page.videos
          .filter((video) => sinceMs === null || video.createTime * 1_000 >= sinceMs)
          .map((video): SourceContent => {
            const createdAt = new Date(video.createTime * 1_000).toISOString();
            return {
              id: `tiktok:${credential.externalId}:${video.id}` as SourceContentId,
              workspaceId: query.workspaceId,
              origin: {
                kind: "provider",
                provider,
                externalPostId: video.id,
                url: video.shareUrl,
              },
              title: video.title,
              caption: video.description,
              mediaKind: "video",
              primaryAssetId: null,
              ingestedAt,
              createdAt,
            };
          });
        return { items, nextCursor: page.hasMore ? page.cursor : null };
      } catch (err) {
        throw asError(normalizeTikTokError(err));
      }
    },

    async fetchSourceAsset(
      _credential: ProviderCredentialRef,
      _externalPostId: string,
    ): Promise<FetchedSourceAsset> {
      throw asError(
        makeError("not_implemented", "TikTok Display API does not expose original media bytes", {
          userMessage: "TikTok source metadata is available, but this video cannot be downloaded.",
        }),
      );
    },

    async validateDestination(destination): Promise<void> {
      tikTokDestination(destination);
    },

    async initializePublication(input: PublicationInitInput): Promise<PublicationInitResult> {
      publishGate({ provider, handle: input.credential.handle });
      const destination = tikTokDestination(input.destination);
      if (!input.primaryAsset || input.primaryAsset.kind !== "video" || !input.assetUrl) {
        throw asError(
          makeError("validation_failed", "TikTok Direct Post requires a hosted video asset"),
        );
      }
      if (!cfg.resolvePostSafety) {
        throw asError(
          makeError("not_implemented", "TikTok disclosure and consent input is unavailable", {
            userMessage: "TikTok publishing is not enabled until disclosure consent is configured.",
          }),
        );
      }
      const safety = await cfg.resolvePostSafety(input);
      try {
        const current = await token(input.credential);
        // TikTok requires creator-info to be queried immediately before every
        // post so stale privacy/control choices never reach the init endpoint.
        const creator = await queryTikTokCreatorInfo(http, current.accessToken);
        const initialized = await initializeTikTokDirectPost({
          http,
          accessToken: current.accessToken,
          assetUrl: input.assetUrl,
          asset: input.primaryAsset,
          caption: input.caption ?? input.source.caption,
          destination,
          creator,
          safety,
          audited,
          verifiedMediaUrlPrefixes,
        });
        return { containerId: initialized.publishId, requiresUpload: false };
      } catch (err) {
        if (hasEnvelope(err)) throw err;
        throw asError(normalizeTikTokError(err));
      }
    },

    async publish(input: PublicationPublishInput): Promise<PublicationPublishResult> {
      publishGate({ provider, handle: input.credential.handle });
      tikTokDestination(input.destination);
      if (!input.containerId.trim()) {
        throw asError(makeError("validation_failed", "TikTok publish id is required"));
      }
      // Direct Post starts at /video/init/. Repeating that call risks a
      // duplicate, so the worker persists publish_id then reconciles it.
      return { providerPostId: null, state: "processing" };
    },

    async getPublicationStatus(
      credential: ProviderCredentialRef,
      containerOrPostId: string,
    ): Promise<PublicationStatusResult> {
      try {
        const current = await token(credential);
        const status = await fetchTikTokPublishStatus(
          http,
          current.accessToken,
          containerOrPostId,
        );
        if (status.status === "FAILED") {
          return {
            providerPostId: null,
            state: "failed",
            error: makeError("provider_error", "TikTok publish failed", {
              retryable: false,
            }),
          };
        }
        if (status.status === "PUBLISH_COMPLETE") {
          return {
            providerPostId: status.publicPostIds[0] ?? null,
            state: "published",
            error: null,
          };
        }
        return { providerPostId: null, state: "processing", error: null };
      } catch (err) {
        return {
          providerPostId: null,
          state: "failed",
          error: hasEnvelope(err) ? err.envelope : normalizeTikTokError(err),
        };
      }
    },

    async handleWebhookEvent(input: WebhookEventInput): Promise<WebhookEventResult> {
      verifyTikTokSignature({
        rawBody: input.rawBody,
        signatureHeader: input.headers["tiktok-signature"] ?? null,
        clientSecret: cfg.app.clientSecret,
        nowMs: now().getTime(),
        maxSkewSeconds: cfg.webhookMaxSkewSeconds,
      });
      const payload = parseTikTokWebhook(input.rawBody);
      if (!payload || payload.clientKey !== cfg.app.clientKey) {
        throw asError(makeError("validation_failed", "invalid TikTok webhook payload"));
      }
      return {
        dedupeKey: webhookDedupeKey({ provider, deliveryId: null, rawBody: input.rawBody }),
        // user_openid is a provider external id, not a ConnectedAccountId.
        // CP7 resolves it through connected_accounts before enqueueing work.
        affectedAccountIds: [],
        affectedExternalIds: [payload.userOpenId],
      };
    },
  };
}

function tikTokDestination(
  destination: PublicationInitInput["destination"],
): TikTokDestinationSettings {
  if (destination.provider !== "tiktok") {
    throw asError(makeError("validation_failed", "TikTok adapter requires TikTok destination"));
  }
  if (
    destination.privacyLevel !== "public_to_everyone" &&
    destination.privacyLevel !== "mutual_follow_friends" &&
    destination.privacyLevel !== "self_only"
  ) {
    throw asError(makeError("validation_failed", "unsupported TikTok privacy level"));
  }
  return destination;
}

function hasEnvelope(err: unknown): err is Error & { envelope: ErrorEnvelope } {
  if (!err || typeof err !== "object") return false;
  const envelope = Reflect.get(err, "envelope");
  return Boolean(envelope && typeof envelope === "object");
}

function asError(envelope: ErrorEnvelope): Error & { envelope: ErrorEnvelope } {
  const error = new Error(envelope.message) as Error & { envelope: ErrorEnvelope };
  error.envelope = envelope;
  return error;
}
