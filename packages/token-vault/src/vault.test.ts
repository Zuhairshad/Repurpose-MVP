import { test } from "node:test";
import assert from "node:assert/strict";
import { createInMemoryVault } from "./in-memory";
import { VaultRefNotFoundError, VaultRefreshLockBusyError } from "./interface";

const KEY = "a".repeat(64);
const WS = "00000000-0000-0000-0000-000000000001";

test("put + get roundtrips", async () => {
  const v = createInMemoryVault(KEY);
  const { ref } = await v.put("hunter2", { workspaceId: WS });
  assert.equal(await v.get(ref), "hunter2");
});

test("rotate changes the secret and bumps version", async () => {
  const v = createInMemoryVault(KEY);
  const { ref, version } = await v.put("a", { workspaceId: WS });
  const rotated = await v.rotate(ref, "b");
  assert.equal(rotated.version, version + 1);
  assert.equal(await v.get(ref), "b");
});

test("revoke removes it", async () => {
  const v = createInMemoryVault(KEY);
  const { ref } = await v.put("x", { workspaceId: WS });
  await v.revoke(ref);
  await assert.rejects(v.get(ref), VaultRefNotFoundError);
});

test("rejects short keys", () => {
  assert.throws(() => createInMemoryVault("deadbeef"));
});

test("withRefreshLock serializes concurrent callers", async () => {
  const v = createInMemoryVault(KEY);
  const { ref } = await v.put("s", { workspaceId: WS });
  let released = false;
  const first = v.withRefreshLock(ref, async () => {
    await new Promise((r) => setTimeout(r, 20));
    released = true;
  });
  await assert.rejects(
    v.withRefreshLock(ref, async () => "should not run"),
    VaultRefreshLockBusyError,
  );
  await first;
  assert.equal(released, true);
  const result = await v.withRefreshLock(ref, async () => "ok");
  assert.equal(result, "ok");
});
