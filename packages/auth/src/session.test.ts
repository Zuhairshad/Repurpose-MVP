import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSessionIdentity } from "./session";

interface StubUser {
  id: string;
  email?: string;
  app_metadata?: { workspace_id?: string; role?: string };
}

function stubClient(response: {
  user?: StubUser | null;
  error?: { message: string } | null;
}): SupabaseClient {
  return {
    auth: {
      getUser: async () => ({
        data: { user: response.user ?? null },
        error: response.error ?? null,
      }),
    },
  } as unknown as SupabaseClient;
}

test("returns null when Supabase reports no user", async () => {
  const client = stubClient({ user: null });
  assert.equal(await getSessionIdentity(client), null);
});

test("returns null when workspace_id claim is missing", async () => {
  const client = stubClient({
    user: {
      id: "u1",
      email: "u@example.com",
      app_metadata: { role: "owner" },
    },
  });
  assert.equal(await getSessionIdentity(client), null);
});

test("returns null when role claim is missing", async () => {
  const client = stubClient({
    user: {
      id: "u1",
      email: "u@example.com",
      app_metadata: { workspace_id: "ws-1" },
    },
  });
  assert.equal(await getSessionIdentity(client), null);
});

test("returns identity when workspace_id and role are present", async () => {
  const client = stubClient({
    user: {
      id: "u1",
      email: "u@example.com",
      app_metadata: { workspace_id: "ws-1", role: "admin" },
    },
  });
  const identity = await getSessionIdentity(client);
  assert.deepEqual(identity, {
    userId: "u1",
    email: "u@example.com",
    workspaceId: "ws-1",
    role: "admin",
  });
});
