import { httpClient, type HttpClient } from "@repurpose/config";
import type { ProviderId } from "@repurpose/contracts";

import { normalizeProviderError, retryAfterSeconds } from "../core/errors";

export const TIKTOK_API_BASE = "https://open.tiktokapis.com";
export const TIKTOK_AUTHORIZE_BASE = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_ALLOW_HOSTNAMES = ["open.tiktokapis.com"] as const;

export interface TikTokHttpConfig {
  fetch?: HttpClient;
  timeoutMs?: number;
  maxBodyBytes?: number;
}

export function createTikTokHttp(cfg: TikTokHttpConfig = {}): HttpClient {
  return (
    cfg.fetch ??
    httpClient({
      allowHostnames: TIKTOK_ALLOW_HOSTNAMES,
      timeoutMs: cfg.timeoutMs ?? 10_000,
      maxBodyBytes: cfg.maxBodyBytes ?? 2 * 1024 * 1024,
    })
  );
}

export interface TikTokApiError {
  code: string;
  message: string;
  log_id?: string;
}

export class TikTokResponseError extends Error {
  constructor(
    public readonly status: number,
    public readonly apiError: TikTokApiError | null,
    public readonly retryAfter?: number,
  ) {
    super(apiError?.message ?? `TikTok ${status}`);
    this.name = "TikTokResponseError";
  }
}

export async function tiktokGet<T>(
  client: HttpClient,
  path: string,
  accessToken: string,
): Promise<T> {
  const response = await client(new URL(path, TIKTOK_API_BASE), {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  return interpret<T>(response);
}

export async function tiktokPostJson<T>(
  client: HttpClient,
  path: string,
  accessToken: string,
  body: unknown,
): Promise<T> {
  const response = await client(new URL(path, TIKTOK_API_BASE), {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
  });
  return interpret<T>(response);
}

export async function tiktokPostForm<T>(
  client: HttpClient,
  path: string,
  body: Readonly<Record<string, string>>,
): Promise<T> {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) form.set(key, value);
  const response = await client(new URL(path, TIKTOK_API_BASE), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form,
  });
  return interpret<T>(response);
}

async function interpret<T>(response: Response): Promise<T> {
  const parsed = safeJson(await response.text());
  const apiError = readApiError(parsed);
  if (!response.ok || (apiError !== null && apiError.code !== "ok")) {
    throw new TikTokResponseError(
      response.status,
      apiError,
      retryAfterSeconds(response.headers.get("retry-after")),
    );
  }
  return parsed as T;
}

function safeJson(text: string): unknown {
  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function readApiError(value: unknown): TikTokApiError | null {
  if (!isRecord(value)) return null;
  if (typeof value.error === "string") {
    return {
      code: value.error,
      message:
        typeof value.error_description === "string" ? value.error_description : value.error,
      log_id: typeof value.log_id === "string" ? value.log_id : undefined,
    };
  }
  const candidate = isRecord(value.error) ? value.error : value;
  if (typeof candidate.code !== "string" || typeof candidate.message !== "string") {
    return null;
  }
  return {
    code: candidate.code,
    message: candidate.message,
    log_id: typeof candidate.log_id === "string" ? candidate.log_id : undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeTikTokError(
  err: unknown,
  provider: ProviderId = "tiktok",
): ReturnType<typeof normalizeProviderError> {
  if (err instanceof TikTokResponseError) {
    return normalizeProviderError({
      provider,
      status: err.status,
      retryAfterSeconds: err.retryAfter,
      providerCode: err.apiError?.code,
      message: err.apiError?.message,
      cause: err,
    });
  }
  return normalizeProviderError({ provider, cause: err });
}
