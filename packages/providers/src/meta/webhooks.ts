import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta Graph webhook signature verification.
 *
 * Meta signs the raw request body with the app secret as an HMAC-SHA256.
 * The header value is `sha256=<hex>`. We MUST compare against the raw bytes
 * captured before any JSON parsing — a `JSON.parse(...).toString()` re-encoded
 * body will not match. Route handlers are responsible for reading the raw
 * `req.text()` (or `req.arrayBuffer()`) exactly once and forwarding here.
 *
 * Meta does NOT include a timestamp header, so replay protection is entirely
 * on us: we insert into `webhook_deliveries(provider, dedupe_key)` and rely on
 * the UNIQUE constraint to reject repeat deliveries.
 */

export interface MetaWebhookVerifyInput {
  rawBody: Uint8Array | string;
  signatureHeader: string | null;
  appSecret: string;
}

export function verifyMetaSignature(input: MetaWebhookVerifyInput): boolean {
  if (!input.signatureHeader) return false;
  const [algo, provided] = input.signatureHeader.split("=");
  if (algo !== "sha256" || !provided) return false;

  const bodyBytes =
    typeof input.rawBody === "string"
      ? new TextEncoder().encode(input.rawBody)
      : input.rawBody;
  const expected = createHmac("sha256", input.appSecret)
    .update(bodyBytes)
    .digest("hex");

  const a = Buffer.from(provided, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

/**
 * Meta webhook payload shape (Graph API v22). Users → us send changes on
 * subscribed objects (`page`, `instagram`, `user`). Each entry has an object
 * id + one or more field changes.
 */
export interface MetaWebhookEntry {
  id: string;
  time: number;
  changes?: readonly {
    field: string;
    value: Readonly<Record<string, unknown>>;
  }[];
  messaging?: readonly Readonly<Record<string, unknown>>[];
}

export interface MetaWebhookPayload {
  object: "page" | "instagram" | "user" | string;
  entry: readonly MetaWebhookEntry[];
}

export function parseMetaPayload(rawBody: Uint8Array | string): MetaWebhookPayload | null {
  const text =
    typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed) || typeof parsed.object !== "string" || !Array.isArray(parsed.entry)) {
      return null;
    }
    const entries: MetaWebhookEntry[] = [];
    for (const value of parsed.entry) {
      if (!isRecord(value) || typeof value.id !== "string" || typeof value.time !== "number") {
        return null;
      }
      if (value.changes !== undefined && !isMetaChanges(value.changes)) return null;
      if (
        value.messaging !== undefined &&
        (!Array.isArray(value.messaging) || !value.messaging.every(isRecord))
      ) {
        return null;
      }
      entries.push({
        id: value.id,
        time: value.time,
        ...(value.changes === undefined ? {} : { changes: value.changes }),
        ...(value.messaging === undefined ? {} : { messaging: value.messaging }),
      });
    }
    return { object: parsed.object, entry: entries };
  } catch {
    return null;
  }
}

function isMetaChanges(value: unknown): value is MetaWebhookEntry["changes"] {
  return (
    Array.isArray(value) &&
    value.every(
      (change) =>
        isRecord(change) &&
        typeof change.field === "string" &&
        isRecord(change.value),
    )
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Build the Graph-webhook GET verify response body. Meta sends
 * `hub.mode=subscribe&hub.verify_token=...&hub.challenge=...` on subscription
 * setup; when `verify_token` matches ours we echo `hub.challenge` back.
 */
export function metaVerifyChallenge(input: {
  mode: string | null;
  token: string | null;
  challenge: string | null;
  expectedToken: string;
}): { ok: true; challenge: string } | { ok: false } {
  if (
    input.mode === "subscribe" &&
    input.token !== null &&
    input.challenge !== null &&
    input.token === input.expectedToken
  ) {
    return { ok: true, challenge: input.challenge };
  }
  return { ok: false };
}
