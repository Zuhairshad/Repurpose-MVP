import type { HttpClient } from "@repurpose/config";
import type { TokenVault, VaultRef } from "@repurpose/token-vault";

import type { TikTokAppConfig, TikTokScope } from "./config";
import { TIKTOK_AUTHORIZE_BASE, tiktokPostForm } from "./http";

export interface TikTokTokenEnvelope {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
  openId: string;
  scopes: readonly string[];
}

interface TikTokTokenResponse {
  access_token: string;
  expires_in: number;
  open_id: string;
  refresh_expires_in: number;
  refresh_token: string;
  scope: string;
  token_type: string;
}

export function buildTikTokAuthorizeUrl(input: {
  app: TikTokAppConfig;
  scopes: readonly TikTokScope[];
  state: string;
}): string {
  const url = new URL(TIKTOK_AUTHORIZE_BASE);
  url.searchParams.set("client_key", input.app.clientKey);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", input.scopes.join(","));
  url.searchParams.set("redirect_uri", input.app.redirectUri);
  url.searchParams.set("state", input.state);
  return url.toString();
}

export async function exchangeTikTokCode(input: {
  http: HttpClient;
  app: TikTokAppConfig;
  code: string;
  now: Date;
}): Promise<TikTokTokenEnvelope> {
  const response = await tiktokPostForm<TikTokTokenResponse>(
    input.http,
    "/v2/oauth/token/",
    {
      client_key: input.app.clientKey,
      client_secret: input.app.clientSecret,
      code: input.code,
      grant_type: "authorization_code",
      redirect_uri: input.app.redirectUri,
    },
  );
  return tokenEnvelope(response, input.now);
}

export async function refreshTikTokToken(input: {
  http: HttpClient;
  app: TikTokAppConfig;
  refreshToken: string;
  now: Date;
}): Promise<TikTokTokenEnvelope> {
  const response = await tiktokPostForm<TikTokTokenResponse>(
    input.http,
    "/v2/oauth/token/",
    {
      client_key: input.app.clientKey,
      client_secret: input.app.clientSecret,
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
    },
  );
  return tokenEnvelope(response, input.now);
}

export async function revokeTikTokToken(input: {
  http: HttpClient;
  app: TikTokAppConfig;
  accessToken: string;
}): Promise<void> {
  await tiktokPostForm<unknown>(input.http, "/v2/oauth/revoke/", {
    client_key: input.app.clientKey,
    client_secret: input.app.clientSecret,
    token: input.accessToken,
  });
}

export function serializeTikTokToken(envelope: TikTokTokenEnvelope): string {
  return JSON.stringify(envelope);
}

export function parseTikTokToken(value: string): TikTokTokenEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error("invalid TikTok token envelope");
  }
  if (!isRecord(parsed)) throw new Error("invalid TikTok token envelope");
  const scopes = parsed.scopes;
  if (
    typeof parsed.accessToken !== "string" || parsed.accessToken.length === 0 ||
    typeof parsed.refreshToken !== "string" || parsed.refreshToken.length === 0 ||
    typeof parsed.accessTokenExpiresAt !== "string" ||
    !Number.isFinite(Date.parse(parsed.accessTokenExpiresAt)) ||
    typeof parsed.refreshTokenExpiresAt !== "string" ||
    !Number.isFinite(Date.parse(parsed.refreshTokenExpiresAt)) ||
    typeof parsed.openId !== "string" || parsed.openId.length === 0 ||
    !Array.isArray(scopes) ||
    !scopes.every((scope) => typeof scope === "string")
  ) {
    throw new Error("invalid TikTok token envelope");
  }
  return {
    accessToken: parsed.accessToken,
    refreshToken: parsed.refreshToken,
    accessTokenExpiresAt: parsed.accessTokenExpiresAt,
    refreshTokenExpiresAt: parsed.refreshTokenExpiresAt,
    openId: parsed.openId,
    scopes,
  };
}

export async function freshTikTokToken(input: {
  vault: TokenVault;
  vaultRef: VaultRef;
  http: HttpClient;
  app: TikTokAppConfig;
  now: () => Date;
  refreshSkewMs?: number;
}): Promise<TikTokTokenEnvelope> {
  const current = parseTikTokToken(await input.vault.get(input.vaultRef));
  const refreshSkewMs = input.refreshSkewMs ?? 60_000;
  if (Date.parse(current.accessTokenExpiresAt) > input.now().getTime() + refreshSkewMs) {
    return current;
  }

  return input.vault.withRefreshLock(input.vaultRef, async () => {
    const locked = parseTikTokToken(await input.vault.get(input.vaultRef));
    if (Date.parse(locked.accessTokenExpiresAt) > input.now().getTime() + refreshSkewMs) {
      return locked;
    }
    if (Date.parse(locked.refreshTokenExpiresAt) <= input.now().getTime()) {
      throw new Error("TikTok refresh token expired");
    }
    const refreshed = await refreshTikTokToken({
      http: input.http,
      app: input.app,
      refreshToken: locked.refreshToken,
      now: input.now(),
    });
    await input.vault.rotate(input.vaultRef, serializeTikTokToken(refreshed));
    return refreshed;
  });
}

function tokenEnvelope(response: TikTokTokenResponse, now: Date): TikTokTokenEnvelope {
  if (
    typeof response.access_token !== "string" ||
    typeof response.refresh_token !== "string" ||
    typeof response.open_id !== "string" ||
    typeof response.scope !== "string" ||
    !Number.isFinite(response.expires_in) || response.expires_in <= 0 ||
    !Number.isFinite(response.refresh_expires_in) || response.refresh_expires_in <= 0
  ) {
    throw new Error("TikTok returned a malformed token response");
  }
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    accessTokenExpiresAt: new Date(now.getTime() + response.expires_in * 1000).toISOString(),
    refreshTokenExpiresAt: new Date(
      now.getTime() + response.refresh_expires_in * 1000,
    ).toISOString(),
    openId: response.open_id,
    scopes: response.scope.split(",").map((scope) => scope.trim()).filter(Boolean),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
