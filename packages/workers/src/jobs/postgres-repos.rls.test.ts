import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const suite = { skip: !(url && anon && service), concurrency: false };

test("migration 0005 tables enforce workspace RLS and webhook service-role isolation", suite, async () => {
  const run = `worker-rls-${Date.now().toString(36)}`;
  const svc = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const wsA = crypto.randomUUID();
  const wsB = crypto.randomUUID();
  const emailA = `a+${run}@example.com`;
  const emailB = `b+${run}@example.com`;
  const password = "Test-Password-1!";
  let userA = "";
  let userB = "";
  const deliveryId = `delivery-${run}`;
  const rpcProviderDeliveryId = `${deliveryId}-rpc`;
  const webhookHash = `sha256:${"a".repeat(64)}`;

  try {
    await insert(svc, "workspaces", [
      { id: wsA, name: `A-${run}`, slug: `a-${run}` },
      { id: wsB, name: `B-${run}`, slug: `b-${run}` },
    ]);
    const createdA = await svc.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      app_metadata: { workspace_id: wsA, role: "owner" },
    });
    const createdB = await svc.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      app_metadata: { workspace_id: wsB, role: "owner" },
    });
    assert.equal(createdA.error, null, createdA.error?.message);
    assert.equal(createdB.error, null, createdB.error?.message);
    userA = createdA.data.user!.id;
    userB = createdB.data.user!.id;

    await insert(svc, "users", [
      { id: userA, email: emailA },
      { id: userB, email: emailB },
    ]);
    await insert(svc, "workspace_members", [
      { workspace_id: wsA, user_id: userA, role: "owner", joined_at: new Date().toISOString() },
      { workspace_id: wsB, user_id: userB, role: "owner", joined_at: new Date().toISOString() },
    ]);

    const fixturesA = await seedWorkspace(svc, wsA, userA, `${run}-a`);
    const fixturesB = await seedWorkspace(svc, wsB, userB, `${run}-b`);
    await insert(svc, "webhook_deliveries", {
      provider: "instagram",
      delivery_id: deliveryId,
      signature_ok: true,
      dedupe_key: deliveryId,
      raw_meta: { headers_hash: "sha256:test", payload_hash: "sha256:test" },
    });

    const anonClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await anonClient.auth.signInWithPassword({ email: emailA, password });
    assert.equal(signedIn.error, null, signedIn.error?.message);
    const userClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${signedIn.data.session!.access_token}` } },
    });

    for (const table of [
      "oauth_transactions",
      "ingest_cursors",
      "publication_attempts",
      "outbox",
    ]) {
      const crossRead = await userClient.from(table).select("*").eq("workspace_id", wsB);
      assert.equal(crossRead.error, null, `${table} cross read query should be valid`);
      assert.equal(crossRead.data?.length ?? 0, 0, `${table} MUST hide workspace B`);

      const ownRead = await userClient.from(table).select("*").eq("workspace_id", wsA);
      assert.equal(ownRead.error, null, `${table} own read query should be valid`);
      assert.ok((ownRead.data?.length ?? 0) >= 1, `${table} should expose workspace A`);
    }

    const crossWrite = await userClient.from("outbox").insert({
      workspace_id: wsB,
      topic: "source.ingest",
      payload: { connectedAccountId: fixturesB.accountId, cursor: null },
    });
    assert.notEqual(crossWrite.error, null, "outbox MUST reject cross-workspace writes");

    const webhookRead = await userClient
      .from("webhook_deliveries")
      .select("id")
      .eq("delivery_id", deliveryId);
    assert.equal(webhookRead.data?.length ?? 0, 0, "authenticated user MUST NOT read webhooks");
    const webhookWrite = await userClient.from("webhook_deliveries").insert({
      provider: "instagram",
      delivery_id: `${deliveryId}-forged`,
      signature_ok: true,
      dedupe_key: `${deliveryId}-forged`,
      raw_meta: {},
    });
    assert.notEqual(webhookWrite.error, null, "authenticated user MUST NOT write webhooks");

    const recorded = await svc.rpc("record_verified_webhook_delivery", {
      p_provider: "instagram",
      p_delivery_id: rpcProviderDeliveryId,
      p_dedupe_key: rpcProviderDeliveryId,
      p_headers_hash: webhookHash,
      p_payload_hash: webhookHash,
      p_targets: [],
    });
    assert.equal(recorded.error, null, recorded.error?.message);
    const stored = await svc
      .from("webhook_deliveries")
      .select("raw_meta,processed_at")
      .eq("delivery_id", rpcProviderDeliveryId)
      .single();
    assert.equal(stored.error, null, stored.error?.message);
    assert.deepEqual(Object.keys(stored.data?.raw_meta ?? {}).sort(), [
      "headers_hash",
      "payload_hash",
    ]);
    assert.notEqual(stored.data?.processed_at, null, "no-target delivery should be complete");

    const unauthorizedRecord = await userClient.rpc("record_verified_webhook_delivery", {
      p_provider: "instagram",
      p_delivery_id: `${rpcProviderDeliveryId}-forged`,
      p_dedupe_key: `${rpcProviderDeliveryId}-forged`,
      p_headers_hash: webhookHash,
      p_payload_hash: webhookHash,
      p_targets: [],
    });
    assert.notEqual(unauthorizedRecord.error, null, "authenticated user MUST NOT record webhook");

    const rawWrite = await svc.from("webhook_deliveries").insert({
      provider: "instagram",
      delivery_id: `${deliveryId}-raw-forged`,
      signature_ok: true,
      dedupe_key: `${deliveryId}-raw-forged`,
      raw_meta: { raw_body: "forbidden" },
    });
    assert.notEqual(rawWrite.error, null, "raw webhook metadata MUST be rejected");

    assert.ok(fixturesA.publicationId);
  } finally {
    await svc.from("webhook_deliveries").delete().in("delivery_id", [
      deliveryId,
      rpcProviderDeliveryId,
      `${deliveryId}-raw-forged`,
    ]);
    if (userA) await svc.auth.admin.deleteUser(userA).catch(() => undefined);
    if (userB) await svc.auth.admin.deleteUser(userB).catch(() => undefined);
    await svc.from("workspaces").delete().in("id", [wsA, wsB]);
  }
});

async function seedWorkspace(
  client: SupabaseClient,
  workspaceId: string,
  userId: string,
  suffix: string,
): Promise<{ accountId: string; publicationId: string }> {
  const accountId = crypto.randomUUID();
  const sourceId = crypto.randomUUID();
  const workflowId = crypto.randomUUID();
  const publicationId = crypto.randomUUID();
  await insert(client, "connected_accounts", {
    id: accountId,
    workspace_id: workspaceId,
    provider: "instagram",
    external_id: `external-${suffix}`,
    handle: `handle-${suffix}`,
    token_vault_ref: `vault-${suffix}`,
  });
  await insert(client, "source_contents", {
    id: sourceId,
    workspace_id: workspaceId,
    origin_kind: "upload",
    media_kind: "video",
  });
  await insert(client, "workflows", {
    id: workflowId,
    workspace_id: workspaceId,
    name: `workflow-${suffix}`,
    source: { kind: "manual_upload" },
    schedule: { kind: "immediate" },
  });
  await insert(client, "publications", {
    id: publicationId,
    workspace_id: workspaceId,
    workflow_id: workflowId,
    connected_account_id: accountId,
    source_content_id: sourceId,
  });
  await insert(client, "oauth_transactions", {
    state: `state-${suffix}`,
    workspace_id: workspaceId,
    user_id: userId,
    provider: "instagram",
    code_verifier: `verifier-${suffix}`,
    redirect_uri: `https://example.com/${suffix}`,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  await insert(client, "ingest_cursors", {
    connected_account_id: accountId,
    workspace_id: workspaceId,
    cursor: `cursor-${suffix}`,
  });
  await insert(client, "publication_attempts", {
    publication_id: publicationId,
    workspace_id: workspaceId,
    attempt_no: 1,
    idempotency_key: `attempt-${suffix}`,
  });
  await insert(client, "outbox", {
    workspace_id: workspaceId,
    topic: "source.ingest",
    payload: { connectedAccountId: accountId, cursor: null },
  });
  return { accountId, publicationId };
}

async function insert(
  client: SupabaseClient,
  table: string,
  value: Readonly<Record<string, unknown>> | readonly Readonly<Record<string, unknown>>[],
): Promise<void> {
  const result = await client.from(table).insert(value);
  assert.equal(result.error, null, `${table} insert: ${result.error?.message}`);
}
