import assert from "node:assert/strict";
import test from "node:test";

import { createVariantRecipe, MediaTransformNotImplementedError, type AspectFitMode } from "./recipes";
import type { MediaProbe } from "./probe";

const inputHash = "a".repeat(64);

test("same input and recipe produce the same hash; a version change produces a new hash", () => {
  const first = variant({ recipeVersion: "media-v1" });
  const replay = variant({ recipeVersion: "media-v1" });
  const upgraded = variant({ recipeVersion: "media-v2" });
  assert.equal(first.hash, replay.hash);
  assert.equal(first.paramsJson, replay.paramsJson);
  assert.notEqual(first.hash, upgraded.hash);
});

test("builds cover, contain, blur background, and solid background modes", () => {
  const graphs = new Map<AspectFitMode, string>();
  for (const fit of ["cover", "contain", "blur-bg", "solid-bg"] as const) {
    const output = variant({ fit });
    graphs.set(fit, output.recipe.filterGraph ?? "");
  }
  assert.match(graphs.get("cover")!, /crop=1080:1920/);
  assert.match(graphs.get("contain")!, /pad=1080:1920/);
  assert.match(graphs.get("blur-bg")!, /boxblur/);
  assert.match(graphs.get("solid-bg")!, /color=0xb54722/);
});

test("applies EXIF rotation, frame-rate cap, and HDR-to-SDR fallback", () => {
  const output = variant({
    probe: { ...probe(), rotationDegrees: 90, frameRate: 60, isHdr: true },
  });
  assert.match(output.recipe.filterGraph!, /transpose=clock/);
  assert.match(output.recipe.filterGraph!, /tonemap=hable/);
  assert.equal(output.recipe.frameRate, 30);
});

test("rejects a provider-incompatible aspect ratio", () => {
  assert.throws(
    () => variant({ provider: "tiktok", aspectRatio: "16:9" }),
    /not supported/,
  );
});

test("rejects video outside provider duration limits", () => {
  assert.throws(
    () => variant({ probe: { ...probe(), durationMs: 91_000 } }),
    /duration/,
  );
});

test("passes through an already conforming MP4", () => {
  const output = variant({ probe: { ...probe(), width: 1080, height: 1920, frameRate: 30 } });
  assert.equal(output.passThrough, true);
  assert.equal(output.recipe.filterGraph, null);
});

test("does not attempt third-party watermark removal", () => {
  assert.throws(
    () => variant({ embeddedThirdPartyWatermark: true }),
    (error) => error instanceof MediaTransformNotImplementedError && error.code === "not_implemented",
  );
});

function variant(overrides: Partial<Parameters<typeof createVariantRecipe>[0]> = {}) {
  return createVariantRecipe({
    recipeVersion: "media-v1",
    inputHash,
    inputPath: "/tmp/input.mp4",
    outputPath: "/tmp/output.mp4",
    probe: probe(),
    provider: "instagram",
    aspectRatio: "9:16",
    fit: "solid-bg",
    solidBackground: "#B54722",
    ...overrides,
  });
}

function probe(): MediaProbe {
  return {
    kind: "video",
    mimeType: "video/mp4",
    container: "mp4",
    width: 1920,
    height: 1080,
    durationMs: 10_000,
    frameRate: 30,
    rotationDegrees: 0,
    hasAudio: true,
    isHdr: false,
  };
}
