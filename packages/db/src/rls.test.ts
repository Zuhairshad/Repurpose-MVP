import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

/**
 * RLS assertion suite for admin-only tables introduced in 0003–0004.
 * Members and workspace RLS are covered separately by
 * `packages/auth/src/idor.test.ts`.
 *
 * These tables have zero policies for anon/authenticated and all grants
 * revoked; an authenticated user must NOT be able to read or write to them
 * even for their own workspace. Only the service-role client sees rows.
 *
 * Skipped locally when Supabase env is unset; the M7 CI integration job
 * seeds Supabase + applies migrations before invoking this suite.
 */
const url =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const anon =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.SUPABASE_ANON_KEY ??
  "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const hasEnv = Boolean(url && anon && service);

const suite = { skip: !hasEnv, concurrency: false };

test("platform_flags: authenticated SELECT returns no rows, write rejected", suite, async () => {
  const run = `rls-flags-${Date.now().toString(36)}`;
  const svc = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ws = crypto.randomUUID();
  await svc.from("workspaces").insert({ id: ws, name: `ws-${run}`, slug: `ws-${run}` });
  const email = `probe+${run}@example.com`;
  const password = "Test-Password-1!";
  const { data: created } = await svc.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { workspace_id: ws, role: "owner" },
  });
  const uid = created.user!.id;
  await svc.from("users").insert({ id: uid, email });
  await svc.from("workspace_members").insert({
    workspace_id: ws,
    user_id: uid,
    role: "owner",
    joined_at: new Date().toISOString(),
  });

  try {
    await svc
      .from("platform_flags")
      .upsert({ key: "publish_mode", value: "disabled", updated_by: uid }, { onConflict: "key" });

    const anonClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signIn } = await anonClient.auth.signInWithPassword({ email, password });
    const userClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${signIn.session!.access_token}` } },
    });

    const read = await userClient.from("platform_flags").select("key");
    assert.equal((read.data ?? []).length, 0, "authenticated MUST NOT read platform_flags");

    const write = await userClient
      .from("platform_flags")
      .upsert({ key: "publish_mode", value: "live" }, { onConflict: "key" });
    assert.notEqual(write.error, null, "authenticated MUST NOT write platform_flags");
  } finally {
    await svc.auth.admin.deleteUser(uid).catch(() => {});
    await svc.from("workspaces").delete().eq("id", ws);
  }
});

test("secret_material: authenticated SELECT returns no rows, write rejected", suite, async () => {
  const run = `rls-secret-${Date.now().toString(36)}`;
  const svc = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ws = crypto.randomUUID();
  await svc.from("workspaces").insert({ id: ws, name: `ws-${run}`, slug: `ws-${run}` });
  const email = `probe+${run}@example.com`;
  const password = "Test-Password-1!";
  const { data: created } = await svc.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { workspace_id: ws, role: "owner" },
  });
  const uid = created.user!.id;
  await svc.from("users").insert({ id: uid, email });
  await svc.from("workspace_members").insert({
    workspace_id: ws,
    user_id: uid,
    role: "owner",
    joined_at: new Date().toISOString(),
  });

  try {
    await svc.from("secret_material").insert({
      workspace_id: ws,
      ref: crypto.randomUUID(),
      key_version: 1,
      iv: "AAAAAAAAAAAAAAAA",
      tag: "AAAAAAAAAAAAAAAAAAAAAA==",
      ciphertext: "AAAA",
    });

    const anonClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signIn } = await anonClient.auth.signInWithPassword({ email, password });
    const userClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${signIn.session!.access_token}` } },
    });

    const read = await userClient.from("secret_material").select("id");
    assert.equal(
      (read.data ?? []).length,
      0,
      "authenticated MUST NOT read secret_material (their own workspace or not)",
    );

    const write = await userClient.from("secret_material").insert({
      workspace_id: ws,
      ref: crypto.randomUUID(),
      key_version: 1,
      iv: "AAAAAAAAAAAAAAAA",
      tag: "AAAAAAAAAAAAAAAAAAAAAA==",
      ciphertext: "AAAA",
    });
    assert.notEqual(write.error, null, "authenticated MUST NOT write secret_material");
  } finally {
    await svc.auth.admin.deleteUser(uid).catch(() => {});
    await svc.from("workspaces").delete().eq("id", ws);
  }
});
