import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resetEnvCache } from "./env";
import {
  getEffectivePublishMode,
  readPublishModeOverride,
  assertCanPublishWithDb,
} from "./db-override";
import { PublishBlockedError } from "./publish-mode";

function stub(row: { value: unknown } | null | { error: string }): SupabaseClient {
  return {
    from(_table: string) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          if (row && "error" in row) {
            return { data: null, error: { message: row.error } };
          }
          return { data: row, error: null };
        },
      };
    },
  } as unknown as SupabaseClient;
}

test("readPublishModeOverride returns null when no row", async () => {
  const mode = await readPublishModeOverride(stub(null));
  assert.equal(mode, null);
});

test("readPublishModeOverride returns null on error", async () => {
  const mode = await readPublishModeOverride(stub({ error: "denied" }));
  assert.equal(mode, null);
});

test("readPublishModeOverride returns the value when valid", async () => {
  const mode = await readPublishModeOverride(stub({ value: "sandbox" }));
  assert.equal(mode, "sandbox");
});

test("readPublishModeOverride rejects unknown values", async () => {
  const mode = await readPublishModeOverride(stub({ value: "yolo" }));
  assert.equal(mode, null);
});

test("getEffectivePublishMode prefers DB override over env", async () => {
  resetEnvCache();
  const env: NodeJS.ProcessEnv = { PUBLISH_MODE: "live" };
  const mode = await getEffectivePublishMode(stub({ value: "disabled" }), env);
  assert.equal(mode, "disabled");
  resetEnvCache();
});

test("getEffectivePublishMode falls back to env when no override", async () => {
  resetEnvCache();
  const env: NodeJS.ProcessEnv = { PUBLISH_MODE: "sandbox", SANDBOX_ALLOWLIST_HANDLES: "" };
  const mode = await getEffectivePublishMode(stub(null), env);
  assert.equal(mode, "sandbox");
  resetEnvCache();
});

test("assertCanPublishWithDb blocks when DB override is disabled even if env=live", async () => {
  resetEnvCache();
  const env: NodeJS.ProcessEnv = { PUBLISH_MODE: "live" };
  await assert.rejects(
    assertCanPublishWithDb(
      { provider: "instagram", handle: "acme" },
      stub({ value: "disabled" }),
      env,
    ),
    (err: unknown) =>
      err instanceof PublishBlockedError &&
      err.envelope.code === "publish_disabled",
  );
  resetEnvCache();
});
