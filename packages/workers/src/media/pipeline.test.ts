import assert from "node:assert/strict";
import { copyFile, writeFile } from "node:fs/promises";
import test from "node:test";

import type { MediaAsset, MediaAssetId, SourceContentId, WorkspaceId } from "@repurpose/contracts";

import { createMediaPipeline, type MediaAssetStore } from "./pipeline";
import type { MediaProbe } from "./probe";
import type { MediaStorage } from "./storage";

const workspaceId = "11111111-1111-4111-8111-111111111111" as WorkspaceId;
const sourceContentId = "22222222-2222-4222-8222-222222222222" as SourceContentId;
const sourceBody = Buffer.from("deterministic-source");
const sourceHash = "c21a3ac3f1dd18b4b59a95c48d744a283e99327266f196f87aa5bb48d73a85df";

test("same input and recipe reuses the stored variant without re-encoding", async () => {
  const harness = makeHarness();
  const first = await harness.pipeline.process(input("media-v1"));
  const replay = await harness.pipeline.process(input("media-v1"));
  assert.equal(first.reused, false);
  assert.equal(replay.reused, true);
  assert.equal(first.asset.id, replay.asset.id);
  assert.equal(harness.transforms(), 1);
});

test("a recipe-version change creates a new variant", async () => {
  const harness = makeHarness();
  const first = await harness.pipeline.process(input("media-v1"));
  const upgraded = await harness.pipeline.process(input("media-v2"));
  const upgradedReplay = await harness.pipeline.process(input("media-v2"));
  assert.notEqual(first.recipeHash, upgraded.recipeHash);
  assert.equal(first.asset.id, upgraded.asset.id, "identical output bytes share the checksum asset");
  assert.equal(upgradedReplay.asset.id, upgraded.asset.id);
  assert.equal(harness.transforms(), 2);
});

test("checksum mismatch aborts before probe or storage", async () => {
  const harness = makeHarness();
  await assert.rejects(
    () => harness.pipeline.process({ ...input("media-v1"), expectedInputHash: "f".repeat(64) }),
    /checksum/,
  );
  assert.equal(harness.transforms(), 0);
});

function makeHarness() {
  const byKey = new Map<string, MediaAsset>();
  const byChecksum = new Map<string, MediaAsset>();
  const byRecipe = new Map<string, MediaAsset>();
  let transformCount = 0;
  let nextId = 1;
  const assets: MediaAssetStore = {
    async findByRecipeHash(_workspaceId, recipeHash) { return byRecipe.get(recipeHash) ?? null; },
    async findByStorageKey(_workspaceId, storageKey) { return byKey.get(storageKey) ?? null; },
    async findByChecksum(_workspaceId, checksum) { return byChecksum.get(checksum) ?? null; },
    async create(value) {
      const asset: MediaAsset = {
        ...value,
        id: `asset-${nextId++}` as MediaAssetId,
        createdAt: "2026-08-11T00:00:00.000Z",
      };
      byKey.set(asset.storageKey, asset);
      byChecksum.set(asset.checksum, asset);
      return asset;
    },
    async linkRecipe({ recipeHash, assetId }) {
      const asset = [...byChecksum.values()].find((candidate) => candidate.id === assetId);
      if (!asset) throw new Error("asset not found");
      byRecipe.set(recipeHash, asset);
    },
  };
  const storage: MediaStorage = {
    async uploadFile() {},
    async sign() { throw new Error("not used"); },
  };
  const pipeline = createMediaPipeline({
    assets,
    storage,
    runtime: { kind: "local", ffmpegPath: "ffmpeg", ffprobePath: "ffprobe" },
    fetch: async ({ destinationPath }) => {
      await writeFile(destinationPath, sourceBody);
      return {
        path: destinationPath,
        bytes: sourceBody.byteLength,
        checksum: sourceHash,
        declaredMimeType: "video/mp4",
        finalUrl: "https://example.com/source.mp4",
      };
    },
    probe: async ({ path }) => path.endsWith("source.bin")
      ? mediaProbeForTest()
      : mediaProbeForTest({ width: 1080, height: 1920 }),
    transform: async (recipe) => {
      transformCount += 1;
      await copyFile(recipe.inputPath, recipe.outputPath);
      return { path: recipe.outputPath, bytes: sourceBody.byteLength };
    },
  });
  return { pipeline, transforms: () => transformCount };
}

function input(recipeVersion: string) {
  return {
    workspaceId,
    sourceContentId,
    sourceUrl: "https://example.com/source.mp4",
    declaredMimeType: "video/mp4",
    expectedInputHash: sourceHash,
    recipeVersion,
    provider: "instagram" as const,
    aspectRatio: "9:16" as const,
    fit: "cover" as const,
  };
}

function mediaProbeForTest(input: Partial<MediaProbe> = {}): MediaProbe {
  return {
    kind: input.kind ?? "video",
    mimeType: input.mimeType ?? "video/mp4",
    container: input.container ?? "mp4",
    width: input.width ?? 1920,
    height: input.height ?? 1080,
    durationMs: input.durationMs ?? 10_000,
    frameRate: input.frameRate ?? 30,
    rotationDegrees: input.rotationDegrees ?? 0,
    hasAudio: input.hasAudio ?? true,
    isHdr: input.isHdr ?? false,
  };
}
