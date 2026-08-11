import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkspaceId } from "@repurpose/contracts";
import { createStorageClient } from "./storage";

const cfg = { url: "https://x.supabase.co", serviceRoleKey: "srk" };
const ws = "00000000-0000-0000-0000-000000000001" as WorkspaceId;

test("rejects paths containing '..'", async () => {
  const store = createStorageClient(cfg, ws);
  await assert.rejects(
    store.upload("assets", "../evil", new Uint8Array()),
    /must not contain/,
  );
});

test("requires serviceRoleKey", () => {
  assert.throws(() => createStorageClient({ url: "x" }, ws), /serviceRoleKey/);
});
