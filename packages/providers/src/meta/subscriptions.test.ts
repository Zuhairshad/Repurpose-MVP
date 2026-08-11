import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createFakeMetaHttp } from "./fake-http";
import { registerMetaSubscriptions } from "./subscriptions";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../__fixtures__/meta");
const response = JSON.parse(
  readFileSync(join(FIXTURES, "subscription.json"), "utf8"),
) as unknown;

test("registerMetaSubscriptions posts reviewed fields without credentials in URL", async () => {
  const fake = createFakeMetaHttp([
    {
      method: "POST",
      pathIncludes: "/APP-ID/subscriptions",
      body: response,
    },
  ]);
  await registerMetaSubscriptions({
    http: fake.http,
    appId: "APP-ID",
    appSecret: "APP-SECRET",
    callbackUrl: "https://app.example.test/api/webhooks/meta",
    verifyToken: "VERIFY-TOKEN",
    subscriptions: [{ object: "page", fields: ["feed", "mentions", "feed"] }],
  });
  assert.equal(fake.calls.length, 1);
  assert.doesNotMatch(fake.calls[0]!.url, /APP-SECRET|VERIFY-TOKEN/);
  assert.match(fake.calls[0]!.body ?? "", /object=page/);
  assert.match(fake.calls[0]!.body ?? "", /fields=feed%2Cmentions/);
  assert.match(fake.calls[0]!.body ?? "", /access_token=APP-ID%7CAPP-SECRET/);
});

test("registerMetaSubscriptions rejects unsafe callback and field names before HTTP", async () => {
  const fake = createFakeMetaHttp([]);
  await assert.rejects(() =>
    registerMetaSubscriptions({
      http: fake.http,
      appId: "APP-ID",
      appSecret: "APP-SECRET",
      callbackUrl: "http://127.0.0.1/webhook",
      verifyToken: "VERIFY-TOKEN",
      subscriptions: [{ object: "page", fields: ["feed"] }],
    }),
  );
  await assert.rejects(() =>
    registerMetaSubscriptions({
      http: fake.http,
      appId: "APP-ID",
      appSecret: "APP-SECRET",
      callbackUrl: "https://app.example.test/webhook",
      verifyToken: "VERIFY-TOKEN",
      subscriptions: [{ object: "page", fields: ["feed,secret"] }],
    }),
  );
  assert.equal(fake.calls.length, 0);
});
