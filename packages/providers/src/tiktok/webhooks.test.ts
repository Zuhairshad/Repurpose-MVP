import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { WebhookSignatureError } from "../core/webhook";
import { parseTikTokWebhook, verifyTikTokSignature } from "./webhooks";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/tiktok");
const rawBody = new Uint8Array(readFileSync(join(FIXTURES, "webhook.json")));
const timestamp = 1_786_447_800;
const secret = "CLIENT-SECRET";

function signature(body: Uint8Array, at: number): string {
  const signed = Buffer.concat([Buffer.from(`${at}.`), Buffer.from(body)]);
  return createHmac("sha256", secret).update(signed).digest("hex");
}

test("TikTok webhook signature verifies exact raw bytes within replay window", () => {
  assert.doesNotThrow(() =>
    verifyTikTokSignature({
      rawBody,
      signatureHeader: `t=${timestamp},s=${signature(rawBody, timestamp)}`,
      clientSecret: secret,
      nowMs: timestamp * 1_000,
    }),
  );
  const payload = parseTikTokWebhook(rawBody);
  assert.equal(payload?.event, "post.publish.complete");
  assert.equal(payload?.userOpenId, "open-id-fixture-001");
});

test("TikTok webhook rejects changed bytes, malformed header, and stale timestamp uniformly", () => {
  const changed = new Uint8Array([...rawBody, 0x20]);
  assert.throws(
    () =>
      verifyTikTokSignature({
        rawBody: changed,
        signatureHeader: `t=${timestamp},s=${signature(rawBody, timestamp)}`,
        clientSecret: secret,
        nowMs: timestamp * 1_000,
      }),
    WebhookSignatureError,
  );
  assert.throws(
    () =>
      verifyTikTokSignature({
        rawBody,
        signatureHeader: "bad-header",
        clientSecret: secret,
        nowMs: timestamp * 1_000,
      }),
    WebhookSignatureError,
  );
  assert.throws(
    () =>
      verifyTikTokSignature({
        rawBody,
        signatureHeader: `t=${timestamp},s=${signature(rawBody, timestamp)}`,
        clientSecret: secret,
        nowMs: (timestamp + 301) * 1_000,
      }),
    WebhookSignatureError,
  );
});
