import { loadEnv } from "@repurpose/config";
import { createSupabaseVault, type TokenVault } from "@repurpose/token-vault";
import type { ProviderId } from "@repurpose/contracts";
import {
  createMetaProvider,
  createProviderRateLimiter,
  createPostgresOAuthStore,
  createTikTokProvider,
  DEFAULT_PROVIDER_RATE_LIMIT_POLICY,
  withProviderRateLimit,
  type MetaAppConfig,
  type TikTokAppConfig,
} from "@repurpose/providers";
import type { Provider } from "@repurpose/providers";

import { serviceClient } from "./supabase";

/**
 * Concrete provider factory used by OAuth route handlers. Kept in `apps/web`
 * because it wires together app-scope env vars, the service Supabase client,
 * the token vault, and the persistent `oauth_transactions` store into a
 * `Provider` port implementation.
 *
 * Provider app credentials are read from server-only `process.env` directly;
 * the config CoreSchema will absorb them once the surface stabilises (tracked
 * through Session B coordination requests).
 */
export type SupportedProvider = Extract<ProviderId, "instagram" | "facebook" | "tiktok">;

export const SUPPORTED_PROVIDERS: readonly SupportedProvider[] = [
  "instagram",
  "facebook",
  "tiktok",
];

// Shared for the lifetime of this server process so constructing a Provider
// per request cannot reset the local provider/account burst guards.
const providerRateLimiter = createProviderRateLimiter(
  DEFAULT_PROVIDER_RATE_LIMIT_POLICY,
);

export function isSupportedProvider(id: string): id is SupportedProvider {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(id);
}

function metaAppConfig(provider: Extract<SupportedProvider, "instagram" | "facebook">): MetaAppConfig {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  const redirectUri =
    provider === "instagram"
      ? process.env.META_REDIRECT_URI_INSTAGRAM
      : process.env.META_REDIRECT_URI_FACEBOOK;
  if (!appId || !appSecret || !redirectUri) {
    throw new Error(
      `Meta OAuth env missing for provider=${provider}. Require META_APP_ID, META_APP_SECRET, META_REDIRECT_URI_${provider.toUpperCase()}`,
    );
  }
  return { appId, appSecret, redirectUri };
}

function tikTokAppConfig(): TikTokAppConfig {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  const redirectUri = process.env.TIKTOK_OAUTH_REDIRECT_URL;
  if (!clientKey || !clientSecret || !redirectUri) {
    throw new Error(
      "TikTok OAuth env missing. Require TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_OAUTH_REDIRECT_URL",
    );
  }
  return { clientKey, clientSecret, redirectUri };
}

export function isProviderConfigured(provider: SupportedProvider): boolean {
  if (provider === "tiktok") {
    return Boolean(
      process.env.TIKTOK_CLIENT_KEY &&
        process.env.TIKTOK_CLIENT_SECRET &&
        process.env.TIKTOK_OAUTH_REDIRECT_URL,
    );
  }
  return Boolean(
    process.env.META_APP_ID &&
      process.env.META_APP_SECRET &&
      (provider === "instagram"
        ? process.env.META_REDIRECT_URI_INSTAGRAM
        : process.env.META_REDIRECT_URI_FACEBOOK),
  );
}

export function redirectUriFor(provider: SupportedProvider): string {
  if (provider === "tiktok") return tikTokAppConfig().redirectUri;
  return metaAppConfig(provider).redirectUri;
}

function vault(): TokenVault {
  const env = loadEnv();
  if (!env.TOKEN_VAULT_KEY) {
    throw new Error("TOKEN_VAULT_KEY required to seal provider tokens");
  }
  return createSupabaseVault({
    service: serviceClient(),
    keyHex: env.TOKEN_VAULT_KEY,
    keyVersion: env.TOKEN_VAULT_KEY_VERSION,
  });
}

export function providerFor(id: SupportedProvider): Provider {
  const service = serviceClient();
  if (id === "tiktok") {
    return withProviderRateLimit(
      createTikTokProvider({
        app: tikTokAppConfig(),
        store: createPostgresOAuthStore({ client: service }),
        vault: vault(),
        // Production remains fail-closed until A accepts the server-only audit,
        // verified-prefix, and disclosure/consent request. OAuth/source/status
        // reads work; Direct Post returns not_implemented before provider I/O.
        audited: false,
        verifiedMediaUrlPrefixes: [],
      }),
      providerRateLimiter,
    );
  }
  return withProviderRateLimit(
    createMetaProvider({
      provider: id,
      app: metaAppConfig(id),
      store: createPostgresOAuthStore({ client: service }),
      vault: vault(),
    }),
    providerRateLimiter,
  );
}

/** Queue wiring omits unconfigured adapters so one absent provider cannot break another. */
export function configuredProviderFor(id: SupportedProvider): Provider | null {
  return isProviderConfigured(id) ? providerFor(id) : null;
}
