import type { HttpClient } from "@repurpose/config";
import { META_DIALOG_BASE, META_GRAPH_BASE, META_GRAPH_VERSION, graphGet } from "./http";
import type { MetaAppConfig, MetaScope } from "./config";

/**
 * Build the Facebook Login authorize URL. `state` is opaque to the provider;
 * the caller records it in `oauth_transactions` (server-side) and enforces
 * single-use consumption on callback. PKCE `code_challenge` is bound to the
 * server-stored `code_verifier`.
 */
export interface BuildAuthorizeUrlInput {
  app: MetaAppConfig;
  scopes: readonly MetaScope[];
  state: string;
  codeChallenge: string;
  /** Meta expects "S256" specifically. */
  codeChallengeMethod?: "S256";
  /** `rerequest` to force the consent screen, `reauthenticate` for step-up. */
  authType?: "rerequest" | "reauthenticate";
}

export function buildAuthorizeUrl(input: BuildAuthorizeUrlInput): string {
  const url = new URL(`${META_DIALOG_BASE}/${META_GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", input.app.appId);
  url.searchParams.set("redirect_uri", input.app.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", input.scopes.join(","));
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", input.codeChallengeMethod ?? "S256");
  if (input.authType) url.searchParams.set("auth_type", input.authType);
  return url.toString();
}

interface AccessTokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
}

/**
 * Exchange the callback `code` for a short-lived user access token.
 * Graph API v22 accepts either GET or POST for this endpoint; we POST
 * form-encoded so the code + verifier stay out of URL query strings and
 * server logs.
 */
export async function exchangeCodeForAccessToken(input: {
  http: HttpClient;
  app: MetaAppConfig;
  code: string;
  codeVerifier: string;
}): Promise<AccessTokenResponse> {
  const url = new URL(`${META_GRAPH_BASE}/${META_GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set("client_id", input.app.appId);
  url.searchParams.set("client_secret", input.app.appSecret);
  url.searchParams.set("redirect_uri", input.app.redirectUri);
  url.searchParams.set("code", input.code);
  url.searchParams.set("code_verifier", input.codeVerifier);
  return graphGet<AccessTokenResponse>(input.http, url);
}

/**
 * Convert a short-lived user token to a ~60-day long-lived token. This is the
 * only durable token we store; page-scoped access tokens are minted per-Page
 * from this user token during discovery.
 */
export async function exchangeToLongLivedToken(input: {
  http: HttpClient;
  app: MetaAppConfig;
  shortLivedToken: string;
}): Promise<AccessTokenResponse> {
  const url = new URL(`${META_GRAPH_BASE}/${META_GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", input.app.appId);
  url.searchParams.set("client_secret", input.app.appSecret);
  url.searchParams.set("fb_exchange_token", input.shortLivedToken);
  return graphGet<AccessTokenResponse>(input.http, url);
}

/**
 * Revoke ALL app permissions for a user. Meta scopes this per app+user, so
 * this fully disconnects the account. Delete our vault ref immediately after.
 */
export async function revokePermissions(input: {
  http: HttpClient;
  metaUserId: string;
  accessToken: string;
}): Promise<void> {
  const url = new URL(
    `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.metaUserId)}/permissions`,
  );
  url.searchParams.set("access_token", input.accessToken);
  const res = await input.http(url, { method: "DELETE" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`meta revoke failed: ${res.status} ${text.slice(0, 200)}`);
  }
}
