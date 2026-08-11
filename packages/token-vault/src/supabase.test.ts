import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseVault } from "./supabase";
import { VaultRefNotFoundError, VaultRefreshLockBusyError } from "./interface";

const URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const KEY = process.env.TOKEN_VAULT_KEY ?? "a".repeat(64);
const WS = process.env.TEST_WORKSPACE_ID;

const configured = Boolean(URL && SERVICE_KEY && WS);

test("supabase vault: put + get roundtrips", { skip: !configured }, async () => {
  const service = createClient(URL!, SERVICE_KEY!, { auth: { persistSession: false } });
  const vault = createSupabaseVault({ service, keyHex: KEY, keyVersion: 1 });
  const { ref } = await vault.put("hunter2", { workspaceId: WS! });
  try {
    assert.equal(await vault.get(ref), "hunter2");
  } finally {
    await vault.revoke(ref);
  }
});

test("supabase vault: rotate appends and get returns latest", { skip: !configured }, async () => {
  const service = createClient(URL!, SERVICE_KEY!, { auth: { persistSession: false } });
  const vault = createSupabaseVault({ service, keyHex: KEY, keyVersion: 1 });
  const { ref, version } = await vault.put("v1", { workspaceId: WS! });
  try {
    const rotated = await vault.rotate(ref, "v2");
    assert.equal(rotated.version, version + 1);
    assert.equal(await vault.get(ref), "v2");
  } finally {
    await vault.revoke(ref);
  }
});

test("supabase vault: get on unknown ref throws", { skip: !configured }, async () => {
  const service = createClient(URL!, SERVICE_KEY!, { auth: { persistSession: false } });
  const vault = createSupabaseVault({ service, keyHex: KEY, keyVersion: 1 });
  await assert.rejects(
    vault.get("00000000-0000-0000-0000-000000000000" as never),
    VaultRefNotFoundError,
  );
});

test("supabase vault: withRefreshLock serializes", { skip: !configured }, async () => {
  const service = createClient(URL!, SERVICE_KEY!, { auth: { persistSession: false } });
  const vault = createSupabaseVault({ service, keyHex: KEY, keyVersion: 1 });
  const { ref } = await vault.put("s", { workspaceId: WS! });
  try {
    const first = vault.withRefreshLock(ref, async () => {
      await new Promise((r) => setTimeout(r, 200));
      return "one";
    });
    await new Promise((r) => setTimeout(r, 20));
    await assert.rejects(
      vault.withRefreshLock(ref, async () => "two"),
      VaultRefreshLockBusyError,
    );
    assert.equal(await first, "one");
  } finally {
    await vault.revoke(ref);
  }
});
