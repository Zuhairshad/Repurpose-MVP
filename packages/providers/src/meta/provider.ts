import { PROVIDER_CAPABILITIES, makeError } from "@repurpose/contracts";
import type {
  ConnectedAccount,
  ErrorEnvelope,
  ProviderId,
  UserId,
  WorkspaceId,
} from "@repurpose/contracts";
import type { TokenVault, VaultRef } from "@repurpose/token-vault";
import type { HttpClient } from "@repurpose/config";

import { createPkcePair } from "../core/pkce";
import { newOAuthStateId, type OAuthStore } from "../core/oauth-state";
import type {
  Provider,
  ProviderCredentialRef,
  AuthorizationStartInput,
  AuthorizationStartResult,
  AuthorizationCallbackInput,
  DiscoveredIdentity,
} from "../core/types";
import { createMetaHttp, normalizeMetaError } from "./http";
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

  function envelopeFrom(err: unknown): ErrorEnvelope {
    return normalizeMetaError(err, provider);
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

    // ---- CP2 scope: publication + source + webhook ----
    // Kept as `not_implemented` until the CP2 vertical lands.
    async listSourceContent(): Promise<never> {
      throw asError(notImplemented("listSourceContent"));
    },
    async fetchSourceAsset(): Promise<never> {
      throw asError(notImplemented("fetchSourceAsset"));
    },
    async validateDestination(): Promise<void> {
      throw asError(notImplemented("validateDestination"));
    },
    async initializePublication(): Promise<never> {
      throw asError(notImplemented("initializePublication"));
    },
    async publish(): Promise<never> {
      throw asError(notImplemented("publish"));
    },
    async getPublicationStatus(): Promise<never> {
      throw asError(notImplemented("getPublicationStatus"));
    },
    async handleWebhookEvent(): Promise<never> {
      throw asError(notImplemented("handleWebhookEvent"));
    },
  };

  function notImplemented(op: string): ErrorEnvelope {
    return makeError("not_implemented", `${provider}.${op} arrives in CP2`, {
      userMessage: "This provider action is not available yet.",
    });
  }
}

function asError(envelope: ErrorEnvelope): Error & { envelope: ErrorEnvelope } {
  const err = new Error(envelope.message) as Error & { envelope: ErrorEnvelope };
  err.envelope = envelope;
  return err;
}
