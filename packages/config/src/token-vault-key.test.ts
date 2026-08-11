import assert from "node:assert/strict";
import test from "node:test";
import { getTokenVaultKey, resetEnvCache } from "./env";

const HEX_KEY = "a".repeat(64);

function read(source: Record<string, string>): string {
  resetEnvCache();
  return getTokenVaultKey(source as NodeJS.ProcessEnv);
}

test("returns the configured key when set", () => {
  assert.equal(read({ TOKEN_VAULT_KEY: HEX_KEY }), HEX_KEY);
});

test("throws in production when TOKEN_VAULT_KEY is missing", () => {
  assert.throws(
    () => read({ NODE_ENV: "production" }),
    /required in production/,
  );
});

test("throws outside production when TOKEN_VAULT_KEY is missing", () => {
  assert.throws(
    () => read({ NODE_ENV: "development" }),
    /is not set/,
  );
});
