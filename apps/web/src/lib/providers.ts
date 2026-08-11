import { loadEnv } from "@repurpose/config";
import { createSupabaseVault, type TokenVault } from "@repurpose/token-vault";
import type { ProviderId } from "@repurpose/contracts";
import {
  createMetaProvider,
  createPostgresOAuthStore,
  type MetaAppConfig,
} from "@repurpose/providers";
import type { Provider } from "@repurpose/providers";

import { serviceClient } from "./supabase";

/**
 * Concrete provider factory used by OAuth route handlers. Kept in `apps/web`
 * because it wires together app-scope env vars, the service Supabase client,
 * the token vault, and the persistent `oauth_transactions` store into a
 * `Provider` port implementation.
 *
 * `META_APP_ID` / `META_APP_SECRET` / `META_REDIRECT_URI_INSTAGRAM|FACEBOOK`
 * are read from `process.env` directly; the config CoreSchema will absorb
 * them once the surface stabilises (tracked in status/session-b.md).
 */
export type SupportedProvider = Extract<ProviderId, "instagram" | "facebook">;

export const SUPPORTED_PROVIDERS: readonly SupportedProvider[] = ["instagram", "facebook"];

export function isSupportedProvider(id: string): id is SupportedProvider {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(id);
}

function metaAppConfig(provider: SupportedProvider): MetaAppConfig {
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
  return createMetaProvider({
    provider: id,
    app: metaAppConfig(id),
    store: createPostgresOAuthStore({ client: service }),
    vault: vault(),
  });
}
