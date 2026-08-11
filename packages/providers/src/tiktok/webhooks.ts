import { createHmac, timingSafeEqual } from "node:crypto";

import { WebhookSignatureError, assertWithinReplayWindow } from "../core/webhook";

export interface TikTokWebhookPayload {
  clientKey: string;
  event: string;
  createTime: number;
  userOpenId: string;
  content: Readonly<Record<string, unknown>>;
}

export function verifyTikTokSignature(input: {
  rawBody: Uint8Array;
  signatureHeader: string | null;
  clientSecret: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): void {
  const parsed = parseSignatureHeader(input.signatureHeader);
  assertWithinReplayWindow(
    parsed.timestamp,
    input.maxSkewSeconds ?? 300,
    input.nowMs ?? Date.now(),
  );
  const signed = Buffer.concat([
    Buffer.from(`${parsed.timestamp}.`, "utf8"),
    Buffer.from(input.rawBody),
  ]);
  const expected = createHmac("sha256", input.clientSecret).update(signed).digest("hex");
  const supplied = Buffer.from(parsed.signature, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  if (supplied.length === 0 || supplied.length !== expectedBytes.length) {
    throw new WebhookSignatureError();
  }
  if (!timingSafeEqual(supplied, expectedBytes)) throw new WebhookSignatureError();
}

export function parseTikTokWebhook(rawBody: Uint8Array): TikTokWebhookPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(rawBody)) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.content)) return null;
  if (
    typeof parsed.client_key !== "string" ||
    typeof parsed.event !== "string" ||
    typeof parsed.create_time !== "number" ||
    typeof parsed.user_openid !== "string"
  ) {
    return null;
  }
  return {
    clientKey: parsed.client_key,
    event: parsed.event,
    createTime: parsed.create_time,
    userOpenId: parsed.user_openid,
    content: parsed.content,
  };
}

function parseSignatureHeader(value: string | null): {
  timestamp: number;
  signature: string;
} {
  if (!value) throw new WebhookSignatureError();
  const entries = new Map<string, string>();
  for (const component of value.split(",")) {
    const separator = component.indexOf("=");
    if (separator <= 0) throw new WebhookSignatureError();
    entries.set(component.slice(0, separator).trim(), component.slice(separator + 1).trim());
  }
  const timestampText = entries.get("t");
  const signature = entries.get("s");
  if (!timestampText || !signature || !/^\d+$/.test(timestampText) || !/^[a-fA-F0-9]{64}$/.test(signature)) {
    throw new WebhookSignatureError();
  }
  const timestamp = Number(timestampText);
  if (!Number.isSafeInteger(timestamp)) throw new WebhookSignatureError();
  return { timestamp, signature };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
