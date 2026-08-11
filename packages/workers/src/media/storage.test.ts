import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { WorkspaceId } from "@repurpose/contracts";

import { createMediaStorage, validateStorageKey } from "./storage";

const workspaceId = "11111111-1111-4111-8111-111111111111" as WorkspaceId;

test("uploads through a workspace-bound storage facade and caps signed URLs at 15 minutes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "repurpose-storage-"));
  const localPath = join(directory, "asset.mp4");
  await writeFile(localPath, "media");
  const uploads: string[] = [];
  const storage = createMediaStorage({
    bucket: "media",
    forWorkspace: (observedWorkspaceId) => {
      assert.equal(observedWorkspaceId, workspaceId);
      return {
        async upload(bucket, path, body) {
          assert.equal(bucket, "media");
          assert.equal(body instanceof Blob, true);
          uploads.push(path);
          return { path: `${workspaceId}/${path}` };
        },
        async createSignedUrl(_bucket, path) {
          return `https://storage.example/${workspaceId}/${path}?signature=redacted`;
        },
      };
    },
    now: () => new Date("2026-08-11T00:00:00.000Z"),
  });
  try {
    await storage.uploadFile({ workspaceId, storageKey: "media/hash.mp4", localPath, mimeType: "video/mp4" });
    assert.deepEqual(uploads, ["media/hash.mp4"]);
    const signed = await storage.sign({ workspaceId, storageKey: "media/hash.mp4", ttlSeconds: 900 });
    assert.equal(signed.expiresAt, "2026-08-11T00:15:00.000Z");
    await assert.rejects(() => storage.sign({ workspaceId, storageKey: "media/hash.mp4", ttlSeconds: 901 }), /900/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("storage keys reject traversal, absolute paths, and URLs", () => {
  assert.equal(validateStorageKey("media/recipe.mp4"), "media/recipe.mp4");
  for (const value of ["../media/x", "media/../x", "https://example.com/x", "other/x", "media\\x"]) {
    assert.throws(() => validateStorageKey(value), /invalid/);
  }
});
