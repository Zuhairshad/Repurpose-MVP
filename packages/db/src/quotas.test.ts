import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceId } from "@repurpose/contracts";
import {
  checkQuota,
  assertQuota,
  incrementQuota,
  QuotaExceededError,
} from "./quotas";

interface Row {
  workspace_id: string;
  plan: string;
  monthly_publications_limit: number;
  monthly_publications_used: number;
  period_start: string;
}

interface Stubbed {
  client: SupabaseClient;
  ops: Array<{ kind: string; table: string; args?: unknown }>;
}

/**
 * Minimal Supabase stub that supports the chained builders quotas.ts uses:
 * from(t).select(...).eq(...).maybeSingle()
 * from(t).insert(...).select(...).single()
 * from(t).update(...).eq(...)
 */
function stub(rows: Map<string, Row>): Stubbed {
  const ops: Array<{ kind: string; table: string; args?: unknown }> = [];

  const from = (table: string) => {
    let mode: "select" | "insert" | "update" = "select";
    let insertRow: Row | null = null;
    let updatePatch: Partial<Row> = {};
    const filters: Record<string, unknown> = {};

    const builder: Record<string, unknown> = {};

    builder.select = () => builder;
    builder.insert = (row: Partial<Row>) => {
      mode = "insert";
      insertRow = {
        workspace_id: row.workspace_id!,
        plan: row.plan ?? "free",
        monthly_publications_limit: row.monthly_publications_limit ?? 30,
        monthly_publications_used: row.monthly_publications_used ?? 0,
        period_start: row.period_start ?? "2026-08-01T00:00:00.000Z",
      };
      return builder;
    };
    builder.update = (patch: Partial<Row>) => {
      mode = "update";
      updatePatch = patch;
      return builder;
    };
    builder.eq = (col: string, val: unknown) => {
      filters[col] = val;
      return builder;
    };
    builder.maybeSingle = async () => {
      ops.push({ kind: "select.maybeSingle", table, args: { ...filters } });
      const id = filters.workspace_id as string | undefined;
      return { data: (id && rows.get(id)) || null, error: null };
    };
    builder.single = async () => {
      if (mode === "insert" && insertRow) {
        ops.push({ kind: "insert.single", table, args: insertRow });
        rows.set(insertRow.workspace_id, insertRow);
        return { data: insertRow, error: null };
      }
      const id = filters.workspace_id as string | undefined;
      const row = id ? rows.get(id) ?? null : null;
      return { data: row, error: row ? null : { message: "no row" } };
    };
    builder.then = undefined; // avoid thenable pitfalls
    // update chain: quotas.ts awaits the .eq() result directly
    const origEq = builder.eq as (c: string, v: unknown) => unknown;
    builder.eq = (col: string, val: unknown) => {
      origEq(col, val);
      if (mode === "update") {
        return {
          then: (resolve: (v: unknown) => void) => {
            const id = filters.workspace_id as string;
            const row = rows.get(id);
            if (!row) {
              ops.push({ kind: "update.eq", table, args: { filters, patch: updatePatch, hit: false } });
              resolve({ data: null, error: { message: "no row" } });
              return;
            }
            Object.assign(row, updatePatch);
            ops.push({ kind: "update.eq", table, args: { filters, patch: updatePatch, hit: true } });
            resolve({ data: null, error: null });
          },
        };
      }
      return builder;
    };
    return builder;
  };

  return {
    client: { from } as unknown as SupabaseClient,
    ops,
  };
}

test("checkQuota bootstraps a default row on first call", async () => {
  const rows = new Map<string, Row>();
  const { client, ops } = stub(rows);
  const snap = await checkQuota(client, "ws-1" as WorkspaceId);
  assert.equal(snap.limit, 30);
  assert.equal(snap.used, 0);
  assert.equal(snap.remaining, 30);
  assert.equal(ops.some((o) => o.kind === "insert.single"), true);
  assert.ok(rows.has("ws-1"));
});

test("checkQuota returns snapshot when row exists (no insert)", async () => {
  const rows = new Map<string, Row>([
    [
      "ws-1",
      {
        workspace_id: "ws-1",
        plan: "pro",
        monthly_publications_limit: 100,
        monthly_publications_used: 40,
        period_start: "2026-08-01T00:00:00.000Z",
      },
    ],
  ]);
  const { client, ops } = stub(rows);
  const snap = await checkQuota(client, "ws-1" as WorkspaceId);
  assert.equal(snap.plan, "pro");
  assert.equal(snap.remaining, 60);
  assert.equal(ops.some((o) => o.kind === "insert.single"), false);
});

test("assertQuota throws QuotaExceededError when at limit", async () => {
  const rows = new Map<string, Row>([
    [
      "ws-1",
      {
        workspace_id: "ws-1",
        plan: "free",
        monthly_publications_limit: 5,
        monthly_publications_used: 5,
        period_start: "2026-08-01T00:00:00.000Z",
      },
    ],
  ]);
  const { client } = stub(rows);
  await assert.rejects(
    assertQuota(client, "ws-1" as WorkspaceId),
    (err: unknown) =>
      err instanceof QuotaExceededError &&
      err.envelope.code === "quota_exceeded",
  );
});

test("assertQuota passes when remaining > 0", async () => {
  const rows = new Map<string, Row>([
    [
      "ws-1",
      {
        workspace_id: "ws-1",
        plan: "free",
        monthly_publications_limit: 5,
        monthly_publications_used: 2,
        period_start: "2026-08-01T00:00:00.000Z",
      },
    ],
  ]);
  const { client } = stub(rows);
  const snap = await assertQuota(client, "ws-1" as WorkspaceId);
  assert.equal(snap.remaining, 3);
});

test("incrementQuota advances used", async () => {
  const rows = new Map<string, Row>([
    [
      "ws-1",
      {
        workspace_id: "ws-1",
        plan: "free",
        monthly_publications_limit: 30,
        monthly_publications_used: 4,
        period_start: "2026-08-01T00:00:00.000Z",
      },
    ],
  ]);
  const { client } = stub(rows);
  await incrementQuota(client, "ws-1" as WorkspaceId);
  assert.equal(rows.get("ws-1")?.monthly_publications_used, 5);

  await incrementQuota(client, "ws-1" as WorkspaceId, 3);
  assert.equal(rows.get("ws-1")?.monthly_publications_used, 8);
});
