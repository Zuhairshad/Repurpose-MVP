import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyHmacSignature,
  webhookDedupeKey,
  assertWithinReplayWindow,
  webhookMetadataHashes,
  WebhookSignatureError,
} from "./webhook";

const secret = "shhh";

function sign(body: Uint8Array, prefix = "sha256="): string {
  const hex = createHmac("sha256", secret).update(body).digest("hex");
  return `${prefix}${hex}`;
}

test("verifyHmacSignature accepts valid signature with prefix", () => {
  const body = new TextEncoder().encode("{\"x\":1}");
  assert.doesNotThrow(() =>
    verifyHmacSignature({
      rawBody: body,
      signatureHeader: sign(body),
      signaturePrefix: "sha256=",
      secret,
    }),
  );
});

test("verifyHmacSignature throws generic error on wrong signature", () => {
  const body = new TextEncoder().encode("{\"x\":1}");
  assert.throws(
    () =>
      verifyHmacSignature({
        rawBody: body,
        signatureHeader: "sha256=deadbeef",
        signaturePrefix: "sha256=",
        secret,
      }),
    WebhookSignatureError,
  );
});

test("verifyHmacSignature throws on missing header", () => {
  const body = new Uint8Array();
  assert.throws(
    () =>
      verifyHmacSignature({
        rawBody: body,
        signatureHeader: null,
        secret,
      }),
    WebhookSignatureError,
  );
});

test("verifyHmacSignature throws on length mismatch (empty hex)", () => {
  const body = new TextEncoder().encode("payload");
  assert.throws(
    () =>
      verifyHmacSignature({
        rawBody: body,
        signatureHeader: "sha256=",
        signaturePrefix: "sha256=",
        secret,
      }),
    WebhookSignatureError,
  );
});

test("verifyHmacSignature detects a 1-byte body tamper", () => {
  const body = new TextEncoder().encode("payload");
  const sig = sign(body);
  const tampered = new TextEncoder().encode("Payload");
  assert.throws(
    () =>
      verifyHmacSignature({
        rawBody: tampered,
        signatureHeader: sig,
        signaturePrefix: "sha256=",
        secret,
      }),
    WebhookSignatureError,
  );
});

test("webhookDedupeKey prefers deliveryId over content hash", () => {
  const body = new TextEncoder().encode("hello");
  const withId = webhookDedupeKey({ provider: "instagram", deliveryId: "d1", rawBody: body });
  const withoutId = webhookDedupeKey({ provider: "instagram", deliveryId: null, rawBody: body });
  assert.equal(withId, "instagram:id:d1");
  assert.match(withoutId, /^instagram:body:[a-f0-9]{64}$/);
});

test("webhookDedupeKey without id is stable for identical bytes", () => {
  const body = new TextEncoder().encode("same");
  const a = webhookDedupeKey({ provider: "tiktok", deliveryId: null, rawBody: body });
  const b = webhookDedupeKey({ provider: "tiktok", deliveryId: null, rawBody: body });
  assert.equal(a, b);
});

test("assertWithinReplayWindow rejects skew beyond threshold", () => {
  const nowMs = new Date("2026-01-01T00:00:00Z").getTime();
  const stale = Math.floor(nowMs / 1000) - 600;
  assert.throws(
    () => assertWithinReplayWindow(stale, 300, nowMs),
    WebhookSignatureError,
  );
  assert.doesNotThrow(() =>
    assertWithinReplayWindow(Math.floor(nowMs / 1000) - 60, 300, nowMs),
  );
});

test("webhookMetadataHashes is stable across header order and never returns raw values", () => {
  const rawBody = new TextEncoder().encode('{"secret":"payload"}');
  const first = webhookMetadataHashes({
    rawBody,
    verificationHeaders: { "TikTok-Signature": "signature-value", "Content-Type": "application/json" },
  });
  const second = webhookMetadataHashes({
    rawBody,
    verificationHeaders: { "content-type": "application/json", "tiktok-signature": "signature-value" },
  });
  assert.deepEqual(first, second);
  assert.match(first.headersHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(first.payloadHash, /^sha256:[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(first), /signature-value|secret/);
});
