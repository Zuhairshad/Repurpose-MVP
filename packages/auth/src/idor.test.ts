import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

/**
 * IDOR proof: given two workspaces A and B with disjoint memberships, the
 * user JWT for a member of A must not be able to SELECT or INSERT anything
 * scoped to B. This exercises the RLS policies from migration 0001.
 *
 * Skipped unless a live local Supabase is reachable via env. In CI (M7) the
 * job seeds Supabase + runs migrations before invoking this test.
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

test("IDOR: cross-workspace SELECT returns no rows", suite, async () => {
  const run = `idor-${Date.now().toString(36)}`;
  const svc = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const wsA = crypto.randomUUID();
  const wsB = crypto.randomUUID();

  const { error: wsErr } = await svc.from("workspaces").insert([
    { id: wsA, name: `A-${run}`, slug: `a-${run}` },
    { id: wsB, name: `B-${run}`, slug: `b-${run}` },
  ]);
  assert.equal(wsErr, null, `insert workspaces: ${wsErr?.message}`);

  const emailA = `a+${run}@example.com`;
  const emailB = `b+${run}@example.com`;
  const password = "Test-Password-1!";

  const { data: userA, error: aErr } = await svc.auth.admin.createUser({
    email: emailA,
    password,
    email_confirm: true,
    app_metadata: { workspace_id: wsA, role: "owner" },
  });
  assert.equal(aErr, null, `createUser A: ${aErr?.message}`);
  const { data: userB, error: bErr } = await svc.auth.admin.createUser({
    email: emailB,
    password,
    email_confirm: true,
    app_metadata: { workspace_id: wsB, role: "owner" },
  });
  assert.equal(bErr, null, `createUser B: ${bErr?.message}`);

  const aId = userA.user!.id;
  const bId = userB.user!.id;

  try {
    const { error: usersErr } = await svc.from("users").insert([
      { id: aId, email: emailA },
      { id: bId, email: emailB },
    ]);
    assert.equal(usersErr, null, `insert users: ${usersErr?.message}`);

    const { error: memErr } = await svc.from("workspace_members").insert([
      { workspace_id: wsA, user_id: aId, role: "owner", joined_at: new Date().toISOString() },
      { workspace_id: wsB, user_id: bId, role: "owner", joined_at: new Date().toISOString() },
    ]);
    assert.equal(memErr, null, `insert members: ${memErr?.message}`);

    const anonClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signIn, error: signInErr } = await anonClient.auth.signInWithPassword({
      email: emailA,
      password,
    });
    assert.equal(signInErr, null, `signIn A: ${signInErr?.message}`);
    const accessToken = signIn.session!.access_token;

    const userClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });

    const { data: visible } = await userClient
      .from("workspaces")
      .select("id");
    const ids = (visible ?? []).map((r) => r.id);
    assert.ok(ids.includes(wsA), "must see workspace A");
    assert.ok(!ids.includes(wsB), "MUST NOT see workspace B");

    const { data: crossWsRead } = await userClient
      .from("workspaces")
      .select("id")
      .eq("id", wsB);
    assert.equal(crossWsRead?.length ?? 0, 0, "cross-workspace SELECT must be empty");

    const { data: crossMemRead } = await userClient
      .from("workspace_members")
      .select("user_id")
      .eq("workspace_id", wsB);
    assert.equal(crossMemRead?.length ?? 0, 0, "cross-workspace membership SELECT must be empty");

    const { error: crossInsertErr } = await userClient.from("templates").insert({
      workspace_id: wsB,
      name: "malicious",
    });
    assert.notEqual(
      crossInsertErr,
      null,
      "cross-workspace INSERT must be rejected by RLS",
    );
  } finally {
    await svc.auth.admin.deleteUser(aId).catch(() => {});
    await svc.auth.admin.deleteUser(bId).catch(() => {});
    await svc.from("workspaces").delete().in("id", [wsA, wsB]);
  }
});
