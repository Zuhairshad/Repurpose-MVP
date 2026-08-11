import assert from "node:assert/strict";
import test from "node:test";

import { resolveMediaRuntime } from "./runtime";

test("local development uses host argv binaries", () => {
  assert.deepEqual(resolveMediaRuntime({ NODE_ENV: "development" }), {
    kind: "local",
    ffmpegPath: "ffmpeg",
    ffprobePath: "ffprobe",
  });
});

test("production fails closed without an explicit supported runtime", () => {
  assert.throws(() => resolveMediaRuntime({ NODE_ENV: "production" }), /MEDIA_RUNTIME/);
  assert.throws(() => resolveMediaRuntime({ NODE_ENV: "production", MEDIA_RUNTIME: "local" }), /disabled/);
  assert.throws(() => resolveMediaRuntime({ NODE_ENV: "production", MEDIA_RUNTIME: "function" }), /unavailable/);
  assert.throws(() => resolveMediaRuntime({ NODE_ENV: "production", MEDIA_RUNTIME: "sandbox" }), /unavailable/);
});

test("function binaries must be explicit absolute paths", () => {
  assert.throws(
    () => resolveMediaRuntime(
      { NODE_ENV: "production", MEDIA_RUNTIME: "function" },
      { functionBinaries: { ffmpegPath: "ffmpeg", ffprobePath: "/opt/ffprobe" } },
    ),
    /absolute/,
  );
  assert.equal(resolveMediaRuntime(
    { NODE_ENV: "production", MEDIA_RUNTIME: "function" },
    { functionBinaries: { ffmpegPath: "/opt/ffmpeg", ffprobePath: "/opt/ffprobe" } },
  ).kind, "function");
});
