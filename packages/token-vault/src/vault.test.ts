import { test } from "node:test";
import assert from "node:assert/strict";
import { createInMemoryVault } from "./in-memory";
import { VaultRefNotFoundError } from "./interface";

const KEY = "a".repeat(64);

test("put + get roundtrips", async () => {
  const v = createInMemoryVault(KEY);
  const { ref } = await v.put("hunter2");
  assert.equal(await v.get(ref), "hunter2");
});

test("rotate changes the secret and bumps version", async () => {
  const v = createInMemoryVault(KEY);
  const { ref, version } = await v.put("a");
  const rotated = await v.rotate(ref, "b");
  assert.equal(rotated.version, version + 1);
  assert.equal(await v.get(ref), "b");
});

test("revoke removes it", async () => {
  const v = createInMemoryVault(KEY);
  const { ref } = await v.put("x");
  await v.revoke(ref);
  await assert.rejects(v.get(ref), VaultRefNotFoundError);
});

test("rejects short keys", () => {
  assert.throws(() => createInMemoryVault("deadbeef"));
});
