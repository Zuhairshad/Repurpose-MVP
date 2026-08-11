import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { fetch as undiciFetch, type RequestInit as UndiciRequestInit } from "undici";

/**
 * SSRF-safe HTTP client for provider adapters. Callers pass an explicit
 * hostname allowlist; every request (and every redirect hop) is validated
 * against it AND against a private-IP block list. Non-http[s] protocols are
 * rejected outright.
 *
 * Not a full SSRF proof — resolved IP is TOCTOU-vulnerable between DNS
 * lookup and connect. For MVP the allowlist is the primary defense; the IP
 * check is a defense-in-depth layer.
 */

export interface HttpClientOptions {
  /** Exact-match hostnames the client is allowed to hit (e.g. "graph.facebook.com"). */
  allowHostnames: readonly string[];
  /** Per-request abort timeout in ms. */
  timeoutMs: number;
  /** Response body cap; requests exceeding it throw ResponseTooLargeError. */
  maxBodyBytes: number;
  /** Max redirect hops before failing. Default 3. */
  maxRedirects?: number;
}

export class HttpClientError extends Error {
  constructor(message: string, public readonly url?: string) {
    super(message);
    this.name = "HttpClientError";
  }
}

export class HostnameNotAllowedError extends HttpClientError {
  constructor(hostname: string, url: string) {
    super(`hostname not in allowlist: ${hostname}`, url);
    this.name = "HostnameNotAllowedError";
  }
}

export class PrivateAddressBlockedError extends HttpClientError {
  constructor(address: string, url: string) {
    super(`refusing to connect to private/loopback address: ${address}`, url);
    this.name = "PrivateAddressBlockedError";
  }
}

export class ResponseTooLargeError extends HttpClientError {
  constructor(limit: number, url: string) {
    super(`response exceeded ${limit} bytes`, url);
    this.name = "ResponseTooLargeError";
  }
}

export class TooManyRedirectsError extends HttpClientError {
  constructor(limit: number, url: string) {
    super(`redirect chain exceeded ${limit} hops`, url);
    this.name = "TooManyRedirectsError";
  }
}

// RFC 1918 / RFC 4193 / loopback / link-local / carrier-grade NAT etc.
function isPrivateIPv4(addr: string): boolean {
  const parts = addr.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
  const a = parts[0]!;
  const b = parts[1]!;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIPv6(addr: string): boolean {
  const lower = addr.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:")) return true; // link-local
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA
  if (lower.startsWith("ff")) return true; // multicast
  // IPv4-mapped
  if (lower.startsWith("::ffff:")) {
    const v4 = lower.slice(7);
    if (isIP(v4) === 4) return isPrivateIPv4(v4);
  }
  return false;
}

async function assertUrlSafe(url: URL, allow: readonly string[]): Promise<void> {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new HttpClientError(`unsupported protocol: ${url.protocol}`, url.href);
  }
  const raw = url.hostname.toLowerCase();
  const host = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  if (!allow.includes(host)) throw new HostnameNotAllowedError(host, url.href);

  // If the hostname is a literal IP, check it directly; otherwise resolve.
  const literal = isIP(host);
  if (literal) {
    if (literal === 4 ? isPrivateIPv4(host) : isPrivateIPv6(host)) {
      throw new PrivateAddressBlockedError(host, url.href);
    }
    return;
  }
  const results = await lookup(host, { all: true });
  for (const r of results) {
    if (r.family === 4 && isPrivateIPv4(r.address)) {
      throw new PrivateAddressBlockedError(r.address, url.href);
    }
    if (r.family === 6 && isPrivateIPv6(r.address)) {
      throw new PrivateAddressBlockedError(r.address, url.href);
    }
  }
}

export type HttpClient = (
  input: string | URL,
  init?: UndiciRequestInit,
) => Promise<Response>;

/**
 * Build a fetch-shaped function that enforces `opts` on every hop. Follows
 * redirects manually so each intermediate URL is re-validated against the
 * allowlist and private-IP block list.
 */
export function httpClient(opts: HttpClientOptions): HttpClient {
  const maxRedirects = opts.maxRedirects ?? 3;

  return async function safeFetch(input, init) {
    let url = typeof input === "string" ? new URL(input) : new URL(input.href);
    let redirects = 0;
    let currentInit: UndiciRequestInit = { ...(init ?? {}), redirect: "manual" };

    while (true) {
      await assertUrlSafe(url, opts.allowHostnames);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
      let res: Response;
      try {
        res = (await undiciFetch(url.href, {
          ...currentInit,
          signal: controller.signal,
        })) as unknown as Response;
      } finally {
        clearTimeout(timer);
      }

      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        if (redirects >= maxRedirects) {
          throw new TooManyRedirectsError(maxRedirects, url.href);
        }
        const next = new URL(res.headers.get("location")!, url);
        url = next;
        redirects += 1;
        // Per fetch spec: 303 always becomes GET; 301/302 also switch POST→GET
        // in most real-world usage. We follow that convention.
        if (res.status === 303 || res.status === 301 || res.status === 302) {
          currentInit = { ...currentInit, method: "GET", body: undefined };
        }
        continue;
      }

      return capBody(res, opts.maxBodyBytes, url.href);
    }
  };
}

function capBody(res: Response, limit: number, url: string): Response {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > limit) throw new ResponseTooLargeError(limit, url);
  if (!res.body) return res;

  const reader = res.body.getReader();
  const capped = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        received += value.byteLength;
        if (received > limit) {
          controller.error(new ResponseTooLargeError(limit, url));
          return;
        }
        controller.enqueue(value);
      }
    },
  });
  return new Response(capped, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}
