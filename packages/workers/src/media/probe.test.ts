import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { ArgvRunner } from "./process";
import { probeMedia } from "./probe";

test("rejects MIME spoofing before ffprobe runs", async () => {
  const fixture = await tempFile(mp4Header());
  let ran = false;
  try {
    await assert.rejects(
      () => probeMedia({ path: fixture.path, declaredMimeType: "image/jpeg" }, {
        run: async () => {
          ran = true;
          return { exitCode: 0, stdout: "{}", stderr: "" };
        },
      }),
      /does not match/,
    );
    assert.equal(ran, false);
  } finally {
    await fixture.remove();
  }
});

test("rejects a truncated container before ffprobe runs", async () => {
  const fixture = await tempFile(Buffer.from([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70]));
  try {
    await assert.rejects(
      () => probeMedia({ path: fixture.path, declaredMimeType: "video/mp4" }, neverRunner()),
      /truncated/,
    );
  } finally {
    await fixture.remove();
  }
});

test("parses dimensions, duration, rotation, HDR and audio with argv-only ffprobe", async () => {
  const fixture = await tempFile(mp4Header());
  let observedArgs: readonly string[] = [];
  try {
    const result = await probeMedia({ path: fixture.path, declaredMimeType: "video/mp4" }, {
      run: async (command) => {
        observedArgs = command.args;
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            streams: [
              { codec_type: "video", width: 1080, height: 1920, duration: "12.5", avg_frame_rate: "30000/1001", color_transfer: "smpte2084", side_data_list: [{ rotation: -90 }] },
              { codec_type: "audio" },
            ],
            format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "12.5" },
          }),
          stderr: "",
        };
      },
    });
    assert.deepEqual(observedArgs.slice(-2), ["--", fixture.path]);
    assert.equal(result.width, 1080);
    assert.equal(result.height, 1920);
    assert.equal(result.durationMs, 12_500);
    assert.equal(result.rotationDegrees, 270);
    assert.equal(result.hasAudio, true);
    assert.equal(result.isHdr, true);
  } finally {
    await fixture.remove();
  }
});

test("rejects decompression-bomb dimensions", async () => {
  const fixture = await tempFile(mp4Header());
  try {
    await assert.rejects(
      () => probeMedia({ path: fixture.path, declaredMimeType: "video/mp4" }, jsonRunner({
        streams: [{ codec_type: "video", width: 100_000, height: 100_000 }],
        format: { format_name: "mp4" },
      })),
      /decode limits/,
    );
  } finally {
    await fixture.remove();
  }
});

test("rejects excessive decoded pixel workload even within dimension limits", async () => {
  const fixture = await tempFile(mp4Header());
  try {
    await assert.rejects(
      () => probeMedia({ path: fixture.path, declaredMimeType: "video/mp4" }, jsonRunner({
        streams: [{ codec_type: "video", width: 7680, height: 4320, duration: "600", avg_frame_rate: "60/1" }],
        format: { format_name: "mp4", duration: "600" },
      })),
      /decoded workload/,
    );
  } finally {
    await fixture.remove();
  }
});

function mp4Header(): Buffer {
  return Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
}

function jsonRunner(value: unknown): ArgvRunner {
  return { run: async () => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: "" }) };
}

function neverRunner(): ArgvRunner {
  return { run: async () => { throw new Error("runner should not be called"); } };
}

async function tempFile(body: Uint8Array): Promise<{ path: string; remove(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-probe-"));
  const path = join(dir, "fixture.bin");
  await writeFile(path, body);
  return { path, remove: () => rm(dir, { recursive: true, force: true }) };
}
