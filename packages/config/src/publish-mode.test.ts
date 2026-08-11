import { test } from "node:test";
import assert from "node:assert/strict";
import { assertCanPublish, getPublishMode, PublishBlockedError } from "./publish-mode";
import { resetEnvCache } from "./env";

function withEnv(env: Record<string, string>): NodeJS.ProcessEnv {
  resetEnvCache();
  return env as unknown as NodeJS.ProcessEnv;
}

test("defaults to disabled when nothing is set", () => {
  assert.equal(getPublishMode(withEnv({})), "disabled");
});

test("CI forces disabled even when PUBLISH_MODE=live", () => {
  assert.equal(getPublishMode(withEnv({ PUBLISH_MODE: "live", CI: "1" })), "disabled");
});

test("preview downgrades live to sandbox", () => {
  assert.equal(
    getPublishMode(withEnv({ PUBLISH_MODE: "live", VERCEL_ENV: "preview" })),
    "sandbox",
  );
});

test("assertCanPublish throws when disabled", () => {
  assert.throws(
    () => assertCanPublish({ provider: "instagram", handle: "@x" }, withEnv({})),
    PublishBlockedError,
  );
});

test("sandbox requires allowlist match", () => {
  const env = withEnv({
    PUBLISH_MODE: "sandbox",
    SANDBOX_ALLOWLIST_HANDLES: "instagram:@test_ig,tiktok:@test_tt",
  });
  assert.doesNotThrow(() =>
    assertCanPublish({ provider: "instagram", handle: "@test_ig" }, env),
  );
  assert.throws(
    () => assertCanPublish({ provider: "instagram", handle: "@other" }, env),
    PublishBlockedError,
  );
});

test("live permits without allowlist (when not CI/preview)", () => {
  const env = withEnv({ PUBLISH_MODE: "live" });
  assert.doesNotThrow(() =>
    assertCanPublish({ provider: "instagram", handle: "@anything" }, env),
  );
});
