import { httpClient, type HttpClient } from "@repurpose/config";
import type { ProviderId } from "@repurpose/contracts";
import { normalizeProviderError, retryAfterSeconds } from "../core/errors";

/**
 * Meta Graph API HTTP surface. Every request funnels through `httpClient()`
 * from `@repurpose/config` so the SSRF allowlist + private-IP block + redirect
 * hop re-validation apply uniformly. Callers never touch `fetch` directly.
 *
 * `graph.facebook.com` serves versioned API calls, `www.facebook.com` serves
 * the authorization dialog, and Meta's Reels API returns a hosted-upload URL
 * on `rupload.facebook.com`. Nothing else is reachable.
 */

export const META_ALLOW_HOSTNAMES = [
  "graph.facebook.com",
  "rupload.facebook.com",
  "www.facebook.com",
] as const;

export const META_GRAPH_BASE = "https://graph.facebook.com";
export const META_DIALOG_BASE = "https://www.facebook.com";

/** Pinned Graph API version. Bump deliberately after re-reading the changelog. */
export const META_GRAPH_VERSION = "v22.0";

export interface MetaHttpConfig {
  fetch?: HttpClient;
  timeoutMs?: number;
  maxBodyBytes?: number;
}

export function createMetaHttp(cfg: MetaHttpConfig = {}): HttpClient {
  return (
    cfg.fetch ??
    httpClient({
      allowHostnames: META_ALLOW_HOSTNAMES,
      timeoutMs: cfg.timeoutMs ?? 10_000,
      maxBodyBytes: cfg.maxBodyBytes ?? 2 * 1024 * 1024,
    })
  );
}

export interface MetaGraphError {
  message: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  fbtrace_id?: string;
}

export class MetaResponseError extends Error {
  constructor(
    public readonly status: number,
    public readonly graphError: MetaGraphError | null,
    public readonly retryAfter?: number,
  ) {
    super(graphError?.message ?? `Meta ${status}`);
    this.name = "MetaResponseError";
  }
}

/**
 * GET a Graph URL and parse a JSON response. Non-2xx surfaces a
 * `MetaResponseError` with the parsed error envelope Meta returns; callers
 * hand that to `normalizeProviderError` to funnel it into `ErrorEnvelope`.
 */
export async function graphGet<T>(
  client: HttpClient,
  url: string | URL,
): Promise<T> {
  const res = await client(url);
  return interpret<T>(res);
}

/** POST form-encoded — Meta OAuth endpoints accept both, form-encoded is safest. */
export async function graphPostForm<T>(
  client: HttpClient,
  url: string | URL,
  body: Readonly<Record<string, string>>,
): Promise<T> {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) form.set(k, v);
  const res = await client(url, {
    method: "POST",
    body: form,
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });
  return interpret<T>(res);
}

/** POST with an explicit header-only payload (used by Meta hosted uploads). */
export async function graphPostHeaders<T>(
  client: HttpClient,
  url: string | URL,
  headers: Readonly<Record<string, string>>,
): Promise<T> {
  const res = await client(url, { method: "POST", headers });
  return interpret<T>(res);
}

async function interpret<T>(res: Response): Promise<T> {
  const text = await res.text();
  const parsed = safeJson(text);
  if (res.status >= 400) {
    const graphError = (parsed as { error?: MetaGraphError } | null)?.error ?? null;
    throw new MetaResponseError(
      res.status,
      graphError,
      retryAfterSeconds(res.headers.get("retry-after")),
    );
  }
  return parsed as T;
}

function safeJson(text: string): unknown {
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Adapter helper: unwrap `MetaResponseError` into the shared `ErrorEnvelope`. */
export function normalizeMetaError(err: unknown, provider: ProviderId): ReturnType<typeof normalizeProviderError> {
  if (err instanceof MetaResponseError) {
    return normalizeProviderError({
      provider,
      status: err.status,
      retryAfterSeconds: err.retryAfter,
      providerCode:
        err.graphError?.code !== undefined
          ? `${err.graphError.code}${err.graphError.error_subcode ? `.${err.graphError.error_subcode}` : ""}`
          : undefined,
      message: err.graphError?.message,
      cause: err,
    });
  }
  return normalizeProviderError({ provider, cause: err });
}
