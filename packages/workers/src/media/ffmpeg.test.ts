import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildFfmpegArgs, runFfmpeg, type FfmpegRecipe } from "./ffmpeg";

test("builds an argv-only command with no shell fragments", () => {
  const recipe = sampleRecipe("/tmp/input.mp4", "/tmp/output.mp4");
  const args = buildFfmpegArgs(recipe);
  assert.deepEqual(args.slice(0, 7), ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", "/tmp/input.mp4"]);
  assert.deepEqual(args.slice(-2), ["--", "/tmp/output.mp4"]);
  assert.equal(args.includes("sh"), false);
  assert.equal(args.includes("-c"), false);
});

test("rejects filters that can read URLs or local files", () => {
  for (const filterGraph of ["movie=https:file", "subtitles=secret", "scale=1:1/file"]) {
    assert.throws(
      () => buildFfmpegArgs({ ...sampleRecipe("/tmp/input.mp4", "/tmp/output.mp4"), filterGraph }),
      /unsafe source/,
    );
  }
});

test("rejects filters outside the generated allowlist", () => {
  assert.throws(
    () => buildFfmpegArgs({
      ...sampleRecipe("/tmp/input.mp4", "/tmp/output.mp4"),
      filterGraph: "drawtext=text=untrusted",
    }),
    /unsupported filter/,
  );
});

test("deletes an output that exceeds the byte cap", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-ffmpeg-"));
  const inputPath = join(dir, "input.mp4");
  const outputPath = join(dir, "output.mp4");
  await writeFile(inputPath, "input");
  try {
    await assert.rejects(
      () => runFfmpeg({ ...sampleRecipe(inputPath, outputPath), maxOutputBytes: 3 }, {
        runner: {
          run: async () => {
            await writeFile(outputPath, "oversized");
            return { exitCode: 0, stdout: "", stderr: "" };
          },
        },
      }),
      /byte limit/,
    );
    await assert.rejects(() => import("node:fs/promises").then(({ stat }) => stat(outputPath)), /ENOENT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function sampleRecipe(inputPath: string, outputPath: string): FfmpegRecipe {
  return {
    inputPath,
    outputPath,
    format: "mp4",
    videoCodec: "libx264",
    audioCodec: "aac",
    videoBitrateKbps: 5_000,
    audioBitrateKbps: 128,
    frameRate: 30,
    filterGraph: "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:-1:-1:color=black",
    maxOutputBytes: 100,
    timeoutMs: 1_000,
  };
}
