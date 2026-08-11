import assert from "node:assert/strict";
import test from "node:test";

import { localArgvRunner } from "./process";

test("media subprocesses receive a minimal environment without app secrets", async () => {
  const key = "REPURPOSE_MEDIA_TEST_SECRET";
  const prior = process.env[key];
  process.env[key] = "must-not-cross-process-boundary";
  try {
    const result = await localArgvRunner.run({
      executable: process.execPath,
      args: ["-e", `process.stdout.write(JSON.stringify({ secret: process.env.${key}, path: process.env.PATH }))`],
      timeoutMs: 5_000,
    });
    assert.equal(result.exitCode, 0);
    const output = JSON.parse(result.stdout) as { secret?: string; path?: string };
    assert.equal(output.secret, undefined);
    assert.equal(typeof output.path, "string");
  } finally {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  }
});
