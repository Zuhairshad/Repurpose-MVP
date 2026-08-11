import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserId, WorkspaceId } from "@repurpose/contracts";
import { getWorkspaceRole } from "./workspace";

interface Row {
  role: string;
}

function stubService(rows: Row[], error?: { message: string }): {
  client: SupabaseClient;
  calls: Array<{ table: string; filters: Record<string, unknown> }>;
} {
  const calls: Array<{ table: string; filters: Record<string, unknown> }> = [];
  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const chain = {
        select() {
          return chain;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return chain;
        },
        async maybeSingle() {
          calls.push({ table, filters });
          if (error) return { data: null, error };
          return { data: rows[0] ?? null, error: null };
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

test("returns role when membership exists", async () => {
  const { client, calls } = stubService([{ role: "admin" }]);
  const role = await getWorkspaceRole(
    client,
    "u1" as UserId,
    "ws-1" as WorkspaceId,
  );
  assert.equal(role, "admin");
  assert.equal(calls[0]?.table, "workspace_members");
  assert.equal(calls[0]?.filters.user_id, "u1");
  assert.equal(calls[0]?.filters.workspace_id, "ws-1");
});

test("returns null when no membership row", async () => {
  const { client } = stubService([]);
  const role = await getWorkspaceRole(
    client,
    "u1" as UserId,
    "ws-1" as WorkspaceId,
  );
  assert.equal(role, null);
});

test("returns null on query error", async () => {
  const { client } = stubService([], { message: "db down" });
  const role = await getWorkspaceRole(
    client,
    "u1" as UserId,
    "ws-1" as WorkspaceId,
  );
  assert.equal(role, null);
});
