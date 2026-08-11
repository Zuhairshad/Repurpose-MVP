import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Raw-body webhook verification. Providers sign the exact bytes they sent, so
 * we must NOT parse JSON before verifying. Callers pass `Uint8Array` from
 * `req.arrayBuffer()`, never a re-serialized string.
 */
export interface WebhookVerifyInput {
  rawBody: Uint8Array;
  signatureHeader: string | null;
  signaturePrefix?: string;
  secret: string;
  algorithm?: "sha1" | "sha256";
}

export class WebhookSignatureError extends Error {
  constructor(message = "invalid webhook signature") {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

/**
 * HMAC verification with constant-time comparison. Header may include a
 * provider-specific prefix (`sha256=` for Meta, `t=…,v1=…` for Stripe-shaped
 * flows). Strips the prefix if declared, then compares.
 *
 * Never leaks *why* verification failed — always throws the same error type.
 */
export function verifyHmacSignature(input: WebhookVerifyInput): void {
  const { rawBody, signatureHeader, signaturePrefix, secret, algorithm = "sha256" } = input;
  if (!signatureHeader) throw new WebhookSignatureError();

  const provided = signaturePrefix && signatureHeader.startsWith(signaturePrefix)
    ? signatureHeader.slice(signaturePrefix.length)
    : signatureHeader;

  const expected = createHmac(algorithm, secret).update(rawBody).digest("hex");

  const a = Buffer.from(provided, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length === 0 || a.length !== b.length) throw new WebhookSignatureError();
  if (!timingSafeEqual(a, b)) throw new WebhookSignatureError();
}

/**
 * Build a deterministic dedupe key. Providers do not always supply a stable
 * delivery id — falling back to a content hash lets us catch duplicates even
 * when the id is missing.
 */
export function webhookDedupeKey(input: {
  provider: string;
  deliveryId: string | null;
  rawBody: Uint8Array;
}): string {
  if (input.deliveryId) return `${input.provider}:id:${input.deliveryId}`;
  const digest = createHash("sha256").update(input.rawBody).digest("hex");
  return `${input.provider}:body:${digest}`;
}

/**
 * Redacted webhook audit metadata. Routes pass only the provider headers used
 * for verification; values are canonicalized and hashed with the payload so
 * neither signatures nor raw bodies need to enter durable storage.
 */
export function webhookMetadataHashes(input: {
  rawBody: Uint8Array;
  verificationHeaders: Readonly<Record<string, string>>;
}): { headersHash: string; payloadHash: string } {
  const canonicalHeaders = Object.entries(input.verificationHeaders)
    .map(([name, value]) => [name.trim().toLowerCase(), value] as const)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}:${value}`)
    .join("\n");
  return {
    headersHash: `sha256:${createHash("sha256").update(canonicalHeaders).digest("hex")}`,
    payloadHash: `sha256:${createHash("sha256").update(input.rawBody).digest("hex")}`,
  };
}

/**
 * Enforce a replay window against a provider-supplied timestamp (unix seconds).
 * `nowMs` is injectable for tests / fake clocks.
 */
export function assertWithinReplayWindow(
  timestampSeconds: number,
  maxSkewSeconds: number,
  nowMs: number = Date.now(),
): void {
  const skew = Math.abs(nowMs / 1000 - timestampSeconds);
  if (skew > maxSkewSeconds) throw new WebhookSignatureError();
}
