import { createHash } from "node:crypto";
import { promises as dns } from "node:dns";
import { promises as fs } from "node:fs";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { isAbsolute } from "node:path";

export const DEFAULT_MEDIA_BYTE_LIMIT = 500 * 1024 * 1024;
export const DEFAULT_MEDIA_TIMEOUT_MS = 10 * 60 * 1000;

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface MediaFetchResponse {
  statusCode: number;
  headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  body: AsyncIterable<Uint8Array>;
  dispose(): void;
}

export interface MediaFetchDependencies {
  resolve(hostname: string): Promise<readonly ResolvedAddress[]>;
  request(input: {
    url: URL;
    address: ResolvedAddress;
    timeoutMs: number;
  }): Promise<MediaFetchResponse>;
  now(): number;
}

export interface FetchMediaInput {
  url: string;
  destinationPath: string;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
}

export interface FetchedMediaFile {
  path: string;
  bytes: number;
  checksum: string;
  declaredMimeType: string | null;
  finalUrl: string;
}

/**
 * Download a remote media object to an exclusive local file.
 *
 * Each hop is resolved immediately before its request and the resolved IP is
 * pinned into the TLS connection. That pairing is what prevents a DNS answer
 * from changing between validation and connection establishment.
 */
export async function fetchMediaToFile(
  input: FetchMediaInput,
  overrides: Partial<MediaFetchDependencies> = {},
): Promise<FetchedMediaFile> {
  const maxBytes = positiveInteger(input.maxBytes ?? DEFAULT_MEDIA_BYTE_LIMIT, "maxBytes");
  const timeoutMs = positiveInteger(input.timeoutMs ?? DEFAULT_MEDIA_TIMEOUT_MS, "timeoutMs");
  const maxRedirects = nonNegativeInteger(input.maxRedirects ?? 3, "maxRedirects");
  if (!isAbsolute(input.destinationPath) || input.destinationPath.includes("\0")) {
    throw new Error("media destination path must be an absolute local path");
  }

  const deps: MediaFetchDependencies = {
    resolve: overrides.resolve ?? resolvePublicAddresses,
    request: overrides.request ?? requestPinnedHttps,
    now: overrides.now ?? Date.now,
  };
  let url = parseRemoteMediaUrl(input.url);
  const startedAt = deps.now();
  let redirects = 0;

  while (true) {
    const remainingMs = timeoutMs - (deps.now() - startedAt);
    if (remainingMs <= 0) throw new Error("media fetch timed out");
    const hostname = normalizedHostname(url.hostname);
    const addresses = await withTimeout(
      deps.resolve(hostname),
      remainingMs,
      "media DNS resolution timed out",
    );
    if (addresses.length === 0) throw new Error("media host did not resolve");
    if (addresses.some((entry) => isDisallowedAddress(entry.address))) {
      throw new Error("media host resolved to a disallowed address");
    }

    const response = await withTimeout(
      deps.request({ url, address: addresses[0]!, timeoutMs: remainingMs }),
      remainingMs,
      "media fetch timed out",
    );
    const location = firstHeader(response.headers.location);
    if (isRedirect(response.statusCode)) {
      response.dispose();
      if (!location) throw new Error("media redirect did not include a location");
      if (redirects >= maxRedirects) throw new Error("media redirect limit exceeded");
      redirects += 1;
      url = parseRemoteMediaUrl(new URL(location, url).href);
      continue;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      response.dispose();
      throw new Error(`media fetch returned HTTP ${response.statusCode}`);
    }

    const declaredLength = parseContentLength(firstHeader(response.headers["content-length"]));
    if (declaredLength !== null && declaredLength > maxBytes) {
      response.dispose();
      throw new Error("media response exceeds byte limit");
    }

    let file;
    try {
      file = await fs.open(input.destinationPath, "wx", 0o600);
    } catch (error) {
      response.dispose();
      throw error;
    }
    const hash = createHash("sha256");
    let bytes = 0;
    try {
      for await (const rawChunk of response.body) {
        if (deps.now() - startedAt > timeoutMs) throw new Error("media fetch timed out");
        const chunk = rawChunk instanceof Uint8Array ? rawChunk : new Uint8Array(rawChunk);
        bytes += chunk.byteLength;
        if (bytes > maxBytes) throw new Error("media response exceeds byte limit");
        hash.update(chunk);
        await file.write(chunk);
      }
    } catch (error) {
      response.dispose();
      await file.close();
      await fs.unlink(input.destinationPath).catch(() => undefined);
      throw error;
    }
    response.dispose();
    await file.close();
    return {
      path: input.destinationPath,
      bytes,
      checksum: hash.digest("hex"),
      declaredMimeType: normalizeContentType(firstHeader(response.headers["content-type"])),
      finalUrl: url.href,
    };
  }
}

export function safeMediaFileName(value: string): string {
  if (
    value.length < 1 ||
    value.length > 128 ||
    value === "." ||
    value === ".." ||
    value.includes("..") ||
    value.includes("/") ||
    value.includes("\\") ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
  ) {
    throw new Error("unsafe media filename");
  }
  return value;
}

export function isDisallowedAddress(address: string): boolean {
  const mapped = embeddedIpv4Address(address);
  if (mapped) return isDisallowedAddress(mapped);
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split(".").map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return true;
    }
    const [a, b, c] = octets as [number, number, number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    if (normalized === "::" || normalized === "::1") return true;
    const first = Number.parseInt(normalized.split(":", 1)[0] || "0", 16);
    return (
      (first & 0xfe00) === 0xfc00 ||
      (first & 0xffc0) === 0xfe80 ||
      (first & 0xffc0) === 0xfec0 ||
      (first & 0xff00) === 0xff00 ||
      normalized.startsWith("64:ff9b:") ||
      normalized.startsWith("2001:db8:")
    );
  }
  return true;
}

function embeddedIpv4Address(address: string): string | null {
  if (isIP(address) !== 6) return null;
  const dotted = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)?.[1];
  if (dotted) return dotted;
  const halves = address.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array.from({ length: missing }, () => "0"), ...tail]
    .map((part) => Number.parseInt(part || "0", 16));
  if (groups.length !== 8 || groups.some((part) => !Number.isInteger(part) || part < 0 || part > 0xffff)) {
    return null;
  }
  const isMapped = groups.slice(0, 5).every((part) => part === 0) && groups[5] === 0xffff;
  const isCompatible = groups.slice(0, 6).every((part) => part === 0);
  if (!isMapped && !isCompatible) return null;
  return `${groups[6]! >> 8}.${groups[6]! & 0xff}.${groups[7]! >> 8}.${groups[7]! & 0xff}`;
}

async function resolvePublicAddresses(hostname: string): Promise<readonly ResolvedAddress[]> {
  if (hostname.toLowerCase() === "localhost" || hostname.toLowerCase().endsWith(".localhost")) {
    return [{ address: "127.0.0.1", family: 4 }];
  }
  const literalFamily = isIP(hostname);
  if (literalFamily === 4 || literalFamily === 6) {
    return [{ address: hostname, family: literalFamily }];
  }
  const answers = await dns.lookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => ({ address: answer.address, family: answer.family as 4 | 6 }));
}

function requestPinnedHttps(input: {
  url: URL;
  address: ResolvedAddress;
  timeoutMs: number;
}): Promise<MediaFetchResponse> {
  return new Promise((resolve, reject) => {
    const options: RequestOptions = {
      protocol: "https:",
      hostname: normalizedHostname(input.url.hostname),
      port: 443,
      path: `${input.url.pathname}${input.url.search}`,
      method: "GET",
      headers: { accept: "video/*,image/*;q=0.9,*/*;q=0.1" },
      servername: isIP(normalizedHostname(input.url.hostname))
        ? undefined
        : normalizedHostname(input.url.hostname),
      lookup: (_hostname, _options, callback) => {
        callback(null, input.address.address, input.address.family);
      },
    };
    const request = httpsRequest(options, (response) => {
      resolve({
        statusCode: response.statusCode ?? 0,
        headers: response.headers,
        body: response,
        dispose: () => response.destroy(),
      });
    });
    request.setTimeout(input.timeoutMs, () => request.destroy(new Error("media fetch timed out")));
    request.once("error", reject);
    request.end();
  });
}

function parseRemoteMediaUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("media URL is invalid");
  }
  if (url.protocol !== "https:") throw new Error("media URL must use HTTPS");
  if (url.port && url.port !== "443") throw new Error("media URL must use port 443");
  if (url.username || url.password) throw new Error("media URL credentials are not allowed");
  return url;
}

function normalizedHostname(value: string): string {
  return value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
}

function normalizeContentType(value: string | null): string | null {
  if (!value) return null;
  const type = value.split(";", 1)[0]?.trim().toLowerCase();
  return type || null;
}

function parseContentLength(value: string | null): number | null {
  if (value === null) return null;
  if (!/^\d+$/.test(value)) throw new Error("invalid content-length header");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error("invalid content-length header");
  return parsed;
}

function firstHeader(value: string | readonly string[] | undefined): string | null {
  if (typeof value === "string") return value;
  return value?.[0] ?? null;
}

function isRedirect(statusCode: number): boolean {
  return statusCode === 301 || statusCode === 302 || statusCode === 303 || statusCode === 307 || statusCode === 308;
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1) throw new Error(`${label} must be a positive integer`);
  return value;
}

function nonNegativeInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer`);
  return value;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    timeout.unref();
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}
